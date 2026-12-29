import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';
import { parseDocument } from 'yaml';

// The gates run once, on a branch push; what runs on `dev` takes that run as its proof or calls the
// gates itself, and no job that assumes a role starts without one or the other [Review, gates,
// tests]. What the YAML says is checked as text, what GitHub does with it in a model of its jobs.

type Step = {
  id?: string;
  uses?: string;
  run?: string;
  env?: Record<string, string>;
  with?: Record<string, unknown>;
  if?: unknown;
};
type Concurrency = string | { group?: string; 'cancel-in-progress'?: boolean };
type Job = {
  needs?: string | string[];
  if?: string | boolean;
  uses?: string;
  secrets?: unknown;
  permissions?: Record<string, string>;
  environment?: unknown;
  concurrency?: Concurrency;
  outputs?: Record<string, string>;
  steps?: Step[];
};
type Workflow = {
  name?: string;
  on: Record<string, unknown>;
  concurrency?: Concurrency;
  permissions?: Record<string, string>;
  jobs: Record<string, Job>;
};

const REPO = join(dirname(fileURLToPath(import.meta.url)), '..');
const DIR = '.github/workflows';
const GATE_COMMANDS = ['pnpm lint', 'pnpm typecheck', 'pnpm test', 'pnpm format:check'];
const CALLERS = [
  { file: 'ci.yml', jobs: ['e2e', 'gates', 'proof'] },
  { file: 'deploy-backend.yml', jobs: ['build', 'deploy', 'gates', 'proof'] },
  { file: 'deploy-web.yml', jobs: ['build', 'deploy', 'gates', 'proof'] },
];
const DEPLOYS = CALLERS.filter(({ file }) => file.startsWith('deploy-'));

// Read inside each `it`, so a missing file or job fails its own cases and not the collection.
const workflow = (file: string) => {
  const doc = parseDocument(readFileSync(join(REPO, DIR, file), 'utf8'));
  // A warning is a misread: an unquoted `if: !cancelled() && …` is a tag to YAML, not a condition.
  const [first] = [...doc.errors, ...doc.warnings];
  if (first) throw new Error(`${file} does not parse cleanly: ${first.message}`);
  return doc.toJS() as Workflow;
};
const workflowFiles = () =>
  readdirSync(join(REPO, DIR))
    .filter((f) => /\.ya?ml$/.test(f))
    .sort();
const jobOf = (wf: Workflow, file: string, id: string): Job => {
  const job = wf.jobs[id];
  if (!job) throw new Error(`${file} has no job \`${id}\``);
  return job;
};
/** A job's own block replaces the workflow's. `write-all` grants every scope without naming one, so
 *  the one-word form is refused: read as a map, it would hold nothing. */
const permissionsOf = (wf: Workflow, job: Job): Record<string, string> => {
  const own: unknown = job.permissions ?? wf.permissions ?? {};
  if (typeof own !== 'object') throw new Error(`permissions must name each scope, not ${own}`);
  return own as Record<string, string>;
};
const holdersOf = (wf: Workflow) =>
  Object.keys(wf.jobs).filter((id) => permissionsOf(wf, wf.jobs[id])['id-token'] === 'write');
const installs = (job: Job) => (job.steps ?? []).some((s) => /pnpm install/.test(s.run ?? ''));
const concurrencyOf = (wf: Workflow) => [
  wf.concurrency,
  ...Object.values(wf.jobs).map((j) => j.concurrency),
];

describe('gates.yml', () => {
  it('is the Gates workflow, run on a push to every branch but dev and main, and when called', () => {
    const wf = workflow('gates.yml');
    expect(wf.name).toBe('Gates');
    expect(Object.keys(wf.on).sort()).toEqual(['push', 'workflow_call']);
    // Whole, so a `paths` filter, a `branches` list or a `tags` one is red: no push goes ungated,
    // one of Markdown alone included.
    expect(wf.on.push).toEqual({ 'branches-ignore': ['dev', 'main'] });
  });

  it('is read-only and runs the four gates as steps of their own, after the install', () => {
    const wf = workflow('gates.yml');
    expect(wf.permissions).toEqual({ contents: 'read' });
    expect(Object.keys(wf.jobs)).toEqual(['gates']);
    const runs = (jobOf(wf, 'gates.yml', 'gates').steps ?? []).flatMap((s) => s.run ?? []);
    const install = runs.indexOf('pnpm install --frozen-lockfile');
    expect(install).toBeGreaterThanOrEqual(0);
    expect(runs.slice(install + 1)).toEqual(GATE_COMMANDS);
  });

  it('lets no gate be skipped, on the job or a step', () => {
    const job = jobOf(workflow('gates.yml'), 'gates.yml', 'gates');
    const conditions = [job.if, ...(job.steps ?? []).map((s) => s.if)];
    expect(conditions.filter((c) => c !== undefined)).toEqual([]);
  });
});

// The group, evaluated. In a called workflow `github.workflow` is the caller's name and `github.ref`
// the caller's ref, and GitHub reads names and group names without regard to case.
type Github = Record<string, string>;
type Value = string | boolean;

/** `==`, `&&`, `||` and quoted strings over `github.*`. `&&` and `||` hand back an operand, as in
 *  GitHub's expressions; a field with no value here is an error, never an empty string. */
function evaluate(source: string, github: Github): Value {
  const tokens = source.match(/'(?:[^']|'')*'|[\w.]+|==|&&|\|\||\S/g) ?? [];
  let at = 0;
  const truthy = (v: Value) => v !== '' && v !== false;
  const operand = (): Value => {
    const token = tokens[at++];
    if (token === undefined) throw new Error(`the expression ends early: ${source}`);
    if (token.startsWith("'")) return token.slice(1, -1).replaceAll("''", "'");
    const field = /^github\.(\w+)$/.exec(token)?.[1];
    if (field === undefined) throw new Error(`cannot evaluate \`${token}\` in ${source}`);
    const value = github[field];
    if (value === undefined) throw new Error(`github.${field} is not modelled`);
    return value;
  };
  const level =
    (operator: string, below: () => Value, fold: (left: Value, right: Value) => Value) => () => {
      let left = below();
      while (tokens[at] === operator) {
        at++;
        left = fold(left, below());
      }
      return left;
    };
  const equal = level('==', operand, (l, r) =>
    typeof l === 'string' && typeof r === 'string' ? l.toLowerCase() === r.toLowerCase() : l === r,
  );
  const and = level('&&', equal, (l, r) => (truthy(l) ? r : l));
  const or = level('||', and, (l, r) => (truthy(l) ? l : r));
  const value = or();
  if (at < tokens.length) throw new Error(`unexpected \`${tokens[at]}\` in ${source}`);
  return value;
}

const render = (template: string, github: Github) => {
  const out = template.replace(/\$\{\{([\s\S]*?)\}\}/g, (_m, source: string) =>
    String(evaluate(source, github)),
  );
  if (out.includes('${{')) throw new Error(`an expression was left unevaluated: ${template}`);
  return out.toLowerCase();
};
const groupOf = (concurrency: Concurrency | undefined, github: Github) => {
  const group = typeof concurrency === 'string' ? concurrency : concurrency?.group;
  if (!group) throw new Error('there is no concurrency group');
  return render(group, github);
};

let runs = 0;
/** A run of the workflow `name` on `branch`. Run ids are never reused, as on GitHub. */
const runOf = (name: string, branch: string): Github => ({
  workflow: name,
  ref: `refs/heads/${branch}`,
  ref_name: branch,
  event_name: 'push',
  run_id: String(++runs),
});
const nameOf = (wf: Workflow, file: string) => wf.name ?? `${DIR}/${file}`;

describe('the evaluator of a concurrency group', () => {
  it('reads ==, && and || as GitHub does, case aside, and refuses a field it does not model', () => {
    const github = { workflow: 'GATES', ref: 'refs/heads/Dev', run_id: '7' };
    const group = "gates-${{ github.workflow == 'Gates' && github.ref || github.run_id }}";
    expect(render(group, github)).toBe('gates-refs/heads/dev');
    expect(render(group, { ...github, workflow: 'CI' })).toBe('gates-7');
    expect(render("${{ 'A' == 'a' }}", github)).toBe('true');
    expect(() => render('${{ github.head_ref }}', github)).toThrow(/not modelled/);
  });
});

describe('the gates run concurrency', () => {
  it('cancels the older run of a branch when a newer push comes, and no other branch', () => {
    const wf = workflow('gates.yml');
    const group = (branch: string) =>
      groupOf(wf.concurrency, runOf(nameOf(wf, 'gates.yml'), branch));
    expect(wf.concurrency).toMatchObject({ 'cancel-in-progress': true });
    expect(group('feat/a')).toBe(group('feat/a'));
    expect(group('feat/b')).not.toBe(group('feat/a'));
  });

  it('is a group of its own for every called run, so on dev nothing cancels or replaces another', () => {
    const gates = workflow('gates.yml');
    // Two runs of each caller, and the three callers: all on dev, all with a ref and name of their own.
    const groups = CALLERS.flatMap(({ file }) =>
      [1, 2].map(() => groupOf(gates.concurrency, runOf(nameOf(workflow(file), file), 'dev'))),
    );
    expect(new Set(groups).size).toBe(groups.length);
  });

  it("is never a caller's own group, which would cancel or deadlock the run that called it", () => {
    const gates = workflow('gates.yml');
    for (const { file } of CALLERS) {
      const wf = workflow(file);
      const github = runOf(nameOf(wf, file), 'dev');
      const own = concurrencyOf(wf)
        .filter((c) => c !== undefined)
        .map((c) => groupOf(c, github));
      expect(own).not.toContain(groupOf(gates.concurrency, github));
    }
  });

  // By default a newer run replaces one still waiting in its group, and that push would have no gates.
  it.each(CALLERS)(
    '$file holds its gates job in no group, and cancels no run in flight',
    ({ file }) => {
      const wf = workflow(file);
      expect(jobOf(wf, file, 'gates').concurrency).toBeUndefined();
      const cancels = typeof wf.concurrency === 'object' && wf.concurrency['cancel-in-progress'];
      expect(cancels).not.toBe(true);
    },
  );
});

// The model: how GitHub starts the jobs of one run. A job with no status function in its `if` gets
// an implicit `success() &&`, true only when every job in its chain of `needs` succeeded, because "a
// failure or skip applies to all jobs in the dependency chain". The `if` expressions used here are
// JavaScript once an optional `${{ }}` is taken off.
type Outcome = 'success' | 'failure' | 'cancelled';
type Result = Outcome | 'skipped';
type Outputs = Record<string, string>;
type ModelJob = { needs?: string | string[]; if?: string | boolean };
type Scenario = {
  results: Record<string, Result>;
  outputs: Record<string, Outputs>;
  cancelled: boolean;
};
type Needed = { result: Result | undefined; outputs: Outputs };
type Condition = (
  needs: Record<string, Needed>,
  success: () => boolean,
  failure: () => boolean,
  always: () => boolean,
  cancelled: () => boolean,
) => unknown;

const OUTCOMES: readonly Outcome[] = ['success', 'failure', 'cancelled'];
const STATUS_FUNCTION = /\b(success|failure|always|cancelled)\s*\(/;
const URL = 'https://github.com/owner/repo/actions/runs/1';
// A job that failed or was cancelled may or may not have set its output, so both are walked.
const PROOF_OUTPUTS = [{ run: '' }, { run: URL }];
const needsOf = (job: ModelJob): string[] => [job.needs ?? []].flat();

function orderOf(jobs: Record<string, ModelJob>): string[] {
  const out: string[] = [];
  const open = new Set<string>();
  const visit = (id: string) => {
    if (out.includes(id)) return;
    if (open.has(id)) throw new Error(`\`${id}\` needs itself`);
    open.add(id);
    for (const need of needsOf(jobs[id])) {
      if (!jobs[need]) throw new Error(`\`${id}\` needs \`${need}\`, which is no job`);
      visit(need);
    }
    open.delete(id);
    out.push(id);
  };
  Object.keys(jobs).forEach(visit);
  return out;
}

function ancestorsOf(jobs: Record<string, ModelJob>, id: string, seen = new Set<string>()) {
  for (const need of needsOf(jobs[id])) {
    if (seen.has(need)) continue;
    seen.add(need);
    ancestorsOf(jobs, need, seen);
  }
  return [...seen];
}

type Starts = (
  needs: Record<string, Needed>,
  success: () => boolean,
  failure: () => boolean,
  cancelled: () => boolean,
) => boolean;

function compile(id: string, job: ModelJob): Starts {
  if (job.if === undefined) return (_needs, success) => success();
  const text = String(job.if);
  const body = text.replace(/^\s*\$\{\{([\s\S]*)\}\}\s*$/, '$1');
  const explicit = STATUS_FUNCTION.test(body);
  const fn = new Function(
    'needs',
    'success',
    'failure',
    'always',
    'cancelled',
    `return (${body});`,
  ) as Condition;
  return (needs, success, failure, cancelled) => {
    let value: unknown;
    try {
      value = fn(needs, success, failure, () => true, cancelled);
    } catch (error) {
      throw new Error(
        `the \`if\` of \`${id}\` cannot be evaluated (${(error as Error).message}): ${text.trim()}`,
      );
    }
    return explicit ? Boolean(value) : success() && Boolean(value);
  };
}

/** An output a job did not set reads as the empty string. */
const lenient = (outputs: Outputs): Outputs =>
  new Proxy(outputs, { get: (t, k) => (typeof k === 'string' ? (t[k] ?? '') : undefined) });

/** Every way a run can go: each job that starts takes any outcome, with each set of outputs it may
 *  carry; one that does not start is skipped. The run's own cancellation is a flag apart from the
 *  outcomes, as `cancelled()` reads it. */
function simulate(jobs: Record<string, ModelJob>): Scenario[] {
  const order = orderOf(jobs);
  const ancestors = Object.fromEntries(order.map((id) => [id, ancestorsOf(jobs, id)]));
  const starts = Object.fromEntries(order.map((id) => [id, compile(id, jobs[id])]));
  const scenarios: Scenario[] = [];
  for (const cancelled of [false, true]) {
    const walk = (
      i: number,
      results: Record<string, Result>,
      outputs: Record<string, Outputs>,
    ): void => {
      if (i === order.length) {
        scenarios.push({ results, outputs, cancelled });
        return;
      }
      const id = order[i];
      const needs = Object.fromEntries(
        needsOf(jobs[id]).map((n) => [n, { result: results[n], outputs: lenient(outputs[n]) }]),
      );
      const go = starts[id](
        needs,
        () => ancestors[id].every((a) => results[a] === 'success'),
        () => ancestors[id].some((a) => results[a] === 'failure'),
        () => cancelled,
      );
      if (!go) return walk(i + 1, { ...results, [id]: 'skipped' }, { ...outputs, [id]: {} });
      for (const outcome of OUTCOMES) {
        for (const set of id === 'proof' ? PROOF_OUTPUTS : [{}]) {
          walk(i + 1, { ...results, [id]: outcome }, { ...outputs, [id]: set });
        }
      }
    };
    walk(0, {}, {});
  }
  return scenarios;
}

const ran = (s: Scenario, id: string) => s.results[id] !== undefined && s.results[id] !== 'skipped';
const done = (s: Scenario, id: string) => s.results[id] === 'success';
const found = (s: Scenario) => (s.outputs.proof?.run ?? '') !== '';
const show = (s: Scenario) =>
  Object.entries(s.results)
    .map(([id, r]) => `${id}=${r}`)
    .join(' ') +
  ` | proof ${found(s) ? 'found one' : 'found none'}` +
  (s.cancelled ? ' | the run was cancelled' : '');
/** Distinct, and capped: a broken `if` is wrong in many runs, each worth saying once. */
const report = (list: string[]) => {
  const unique = [...new Set(list)];
  return unique.length > 10
    ? [...unique.slice(0, 10), `... and ${unique.length - 10} more`]
    : unique;
};

/** A job holding the token starts only with a proof or green gates, and a green build, after a
 *  lookup that succeeded, in a run not cancelled. */
const unsafe = (holders: readonly string[], s: Scenario) =>
  done(s, 'proof') && (found(s) || done(s, 'gates')) && done(s, 'build') && !s.cancelled
    ? []
    : holders.filter((id) => ran(s, id)).map((id) => `${id} started: ${show(s)}`);

/** The deploy starts when everything it waits for is green and the gates are proven or were run. */
const deployRule = (s: Scenario) => {
  const wanted =
    !s.cancelled && done(s, 'proof') && (found(s) || done(s, 'gates')) && done(s, 'build');
  return ran(s, 'deploy') === wanted
    ? []
    : [`deploy ${ran(s, 'deploy') ? 'started' : 'did not start'}: ${show(s)}`];
};

/** The gates are called when the lookup left no proof, whether it failed or found nothing, and not
 *  beside a proof from a lookup that succeeded, nor in a run that was cancelled. A lookup that
 *  failed after it set its output leaves both open: the deploy refuses it either way. */
const gatesRule = (s: Scenario) => {
  const must = !s.cancelled && !found(s);
  const mustNot = s.cancelled || (done(s, 'proof') && found(s));
  return (must && !ran(s, 'gates')) || (mustNot && ran(s, 'gates'))
    ? [`gates ${ran(s, 'gates') ? 'ran' : 'did not run'}: ${show(s)}`]
    : [];
};

/** A run not cancelled ends with a proof or with gates that ran, and ends green only with a proof
 *  from a lookup that succeeded or with green gates. */
const endsRule = (s: Scenario) => {
  if (s.cancelled) return [];
  const red = Object.values(s.results).some((r) => r === 'failure' || r === 'cancelled');
  return [
    ...(found(s) || ran(s, 'gates') ? [] : [`no proof and no gates: ${show(s)}`]),
    ...(red || (done(s, 'proof') && found(s)) || done(s, 'gates')
      ? []
      : [`green with neither a proof nor green gates: ${show(s)}`]),
  ];
};

describe('the model of GitHub scheduling', () => {
  const TRAP = { a: { if: 'false' }, b: { needs: 'a', if: 'always()' }, c: { needs: 'b' } };

  it('skips every job below a skipped one, past an always() job, as the documentation says', () => {
    const scenarios = simulate(TRAP);
    expect(scenarios.every((s) => s.results.a === 'skipped' && ran(s, 'b'))).toBe(true);
    expect(scenarios.some((s) => done(s, 'b'))).toBe(true);
    expect(scenarios.filter((s) => ran(s, 'c'))).toEqual([]);
  });

  it('keeps that skip under a condition that names no status function, and lifts it under one that does', () => {
    const named = { ...TRAP, c: { needs: 'b', if: "needs.b.result == 'success'" } };
    expect(simulate(named).filter((s) => ran(s, 'c'))).toEqual([]);
    const lifted = {
      ...TRAP,
      c: { needs: 'b', if: "${{ !cancelled() && needs.b.result == 'success' }}" },
    };
    for (const s of simulate(lifted)) expect(ran(s, 'c')).toBe(done(s, 'b') && !s.cancelled);
  });

  it('walks a lookup that failed or was cancelled both with an output and without one', () => {
    const lookups = simulate({ proof: {} }).filter((s) => !s.cancelled);
    for (const outcome of ['failure', 'cancelled']) {
      const mine = lookups.filter((s) => s.results.proof === outcome);
      expect(mine.map(found).sort()).toEqual([false, true]);
    }
  });

  // A deploy's pipeline in four jobs; each defect below must be found, or a green test proves
  // nothing.
  const GOOD =
    "!cancelled() && needs.proof.result == 'success' && needs.build.result == 'success' && (needs.proof.outputs.run != '' || needs.gates.result == 'success')";
  const GATES_IF = "!cancelled() && needs.proof.outputs.run == ''";
  const pipeline = (deployIf: string, gatesIf = GATES_IF): Record<string, ModelJob> => ({
    proof: {},
    gates: { needs: 'proof', if: gatesIf },
    build: {},
    deploy: { needs: ['proof', 'gates', 'build'], if: deployIf },
  });
  const problems = (jobs: Record<string, ModelJob>) =>
    report(
      simulate(jobs).flatMap((s) => [
        ...unsafe(['deploy'], s),
        ...deployRule(s),
        ...gatesRule(s),
        ...endsRule(s),
      ]),
    );

  it('finds nothing in a pipeline that is right', () => {
    expect(problems(pipeline(GOOD))).toEqual([]);
  });

  it.each([
    ['a deploy that ignores a cancelled run', GOOD.replace('!cancelled()', 'always()')],
    [
      'a deploy that takes a cancelled gate for a green one',
      "!cancelled() && needs.proof.result == 'success' && needs.build.result == 'success' && needs.gates.result != 'failure'",
    ],
    [
      'a deploy that follows a failed lookup',
      GOOD.replace("needs.proof.result == 'success' && ", ''),
    ],
    [
      'a deploy that does not wait for the build',
      GOOD.replace(" && needs.build.result == 'success'", ''),
    ],
    ['a deploy left under the implicit success()', GOOD.replace('!cancelled() && ', '')],
  ])('finds %s', (_what, deployIf) => {
    expect(problems(pipeline(deployIf)).length).toBeGreaterThan(0);
  });

  it.each([
    ['gates that run beside a proof', '!cancelled()'],
    ['gates left skipped by a failed lookup', "needs.proof.outputs.run == ''"],
    ['gates that start in a cancelled run', "always() && needs.proof.outputs.run == ''"],
  ])('finds %s', (_what, gatesIf) => {
    expect(problems(pipeline(GOOD, gatesIf)).length).toBeGreaterThan(0);
  });

  it('finds a run that ends green with no gates and no proof', () => {
    const scenarios = simulate(pipeline(GOOD, 'false'));
    expect(report(scenarios.flatMap(endsRule)).length).toBeGreaterThan(0);
  });
});

describe.each(CALLERS)('$file', ({ file, jobs }) => {
  const scenarios = () => simulate(workflow(file).jobs);

  it('holds these jobs and no other', () => {
    expect(Object.keys(workflow(file).jobs).sort()).toEqual(jobs);
  });

  it('looks for a proof with actions: read and contents: read alone, no environment, no secret', () => {
    const wf = workflow(file);
    const job = jobOf(wf, file, 'proof');
    expect(permissionsOf(wf, job)).toEqual({ actions: 'read', contents: 'read' });
    expect(job.environment).toBeUndefined();
    const text = JSON.stringify(job);
    expect(text.match(/\b(secrets|vars)\.[\w.]+/g) ?? []).toEqual([]);
    expect(text.match(/\$\{\{\s*github\.token\s*\}\}/g)).toHaveLength(1);
  });

  it('runs the lookup script and nothing else, and hands its answer on as the output `run`', () => {
    const job = jobOf(workflow(file), file, 'proof');
    const steps = job.steps ?? [];
    expect(steps.map((s) => s.uses?.split('@')[0] ?? s.run)).toEqual([
      'actions/checkout',
      'actions/setup-node',
      'node scripts/gates-proof.ts',
    ]);
    expect(steps[0].with?.['persist-credentials']).toBe(false);
    const lookup = steps[2];
    expect(lookup.env).toEqual({
      GH_TOKEN: '${{ github.token }}',
      GH_REPO: '${{ github.repository }}',
    });
    expect(lookup.id).toEqual(expect.any(String));
    expect(job.outputs).toEqual({ run: `\${{ steps.${lookup.id}.outputs.run }}` });
  });

  it('calls gates.yml after the lookup, with contents: read alone and no secret', () => {
    const job = jobOf(workflow(file), file, 'gates');
    expect(job.uses).toBe('./.github/workflows/gates.yml');
    expect([job.needs].flat()).toEqual(['proof']);
    expect(job.permissions).toEqual({ contents: 'read' });
    expect([job.secrets, job.environment, job.steps]).toEqual([undefined, undefined, undefined]);
  });

  it('runs no gate command in a job of its own', () => {
    const commands = Object.values(workflow(file).jobs).flatMap((j) =>
      (j.steps ?? []).flatMap((s) => s.run ?? []),
    );
    expect(commands.filter((c) => /\bpnpm\s+(lint|typecheck|test|format:check)\b/.test(c))).toEqual(
      [],
    );
  });

  it('runs the gates when the lookup left no proof, and only then', () => {
    expect(report(scenarios().flatMap(gatesRule))).toEqual([]);
  });

  it('ends every run that was not cancelled with a proof or with gates of its own', () => {
    expect(report(scenarios().flatMap(endsRule))).toEqual([]);
  });
});

describe('ci.yml', () => {
  it('starts on a push to dev and main, whatever its paths filter says', () => {
    const { on } = workflow('ci.yml');
    expect((on.push as { branches?: string[] }).branches).toEqual(['dev', 'main']);
  });

  it('lets the end-to-end run wait for nothing, and nothing wait for it', () => {
    const wf = workflow('ci.yml');
    expect(jobOf(wf, 'ci.yml', 'e2e').needs).toBeUndefined();
    expect(Object.values(wf.jobs).flatMap(needsOf)).not.toContain('e2e');
  });
});

// A red gate keeps its run red as long as no job or step carries `continue-on-error`.
describe.each(['ci.yml', 'gates.yml'])('%s', (file) => {
  it('carries no continue-on-error, on a job or a step', () => {
    expect(JSON.stringify(workflow(file))).not.toContain('continue-on-error');
  });
});

describe.each(DEPLOYS)('$file deploy', ({ file }) => {
  const model = () => {
    const wf = workflow(file);
    return { wf, jobs: simulate(wf.jobs), holders: holdersOf(wf) };
  };

  it('waits for the lookup, the gates and the build', () => {
    const job = jobOf(workflow(file), file, 'deploy');
    expect([job.needs].flat().sort()).toEqual(['build', 'gates', 'proof']);
  });

  it('starts no job that assumes a role without a proof or green gates, a green build, or in a cancelled run', () => {
    const { jobs, holders } = model();
    expect(holders).toEqual(['deploy']);
    expect(report(jobs.flatMap((s) => unsafe(holders, s)))).toEqual([]);
  });

  it('still starts when a proof or green gates allow it, and not after a failed lookup', () => {
    expect(report(model().jobs.flatMap(deployRule))).toEqual([]);
  });
});

// Every job that runs dependency code holds `contents: read` alone: the install, the suite, the lint
// plugins and the build all run code from the dependency tree, which can read what the job holds.
describe('the jobs that run dependency code', () => {
  const installers = () =>
    workflowFiles().flatMap((file) => {
      const wf = workflow(file);
      return Object.entries(wf.jobs)
        .filter(([, job]) => installs(job))
        .map(([id, job]) => ({ key: `${file} ${id}`, wf, job }));
    });

  it('are these four, and no job outside the list installs a dependency', () => {
    expect(installers().map((i) => i.key)).toEqual([
      'ci.yml e2e',
      'deploy-backend.yml build',
      'deploy-web.yml build',
      'gates.yml gates',
    ]);
  });

  it('hold contents: read alone, with no environment and no secret', () => {
    const SAFE = { permissions: { contents: 'read' }, environment: null, secrets: false };
    const facts = installers().map(({ key, wf, job }) => [
      key,
      {
        permissions: permissionsOf(wf, job),
        environment: job.environment ?? null,
        secrets: /\bsecrets\./.test(JSON.stringify(job)),
      },
    ]);
    expect(Object.fromEntries(facts)).toEqual(Object.fromEntries(facts.map(([k]) => [k, SAFE])));
  });
});

// The jobs holding the grant run no dependency code: a new one is named here.
describe('the OIDC token', () => {
  it('cannot be held unseen under `write-all`', () => {
    const job = { permissions: 'write-all' } as unknown as Job;
    expect(() => permissionsOf({ on: {}, jobs: {} }, job)).toThrow(/write-all/);
  });

  it('is held by the two deploy jobs and by no other', () => {
    const holders = workflowFiles().flatMap((file) =>
      holdersOf(workflow(file)).map((id) => `${file} ${id}`),
    );
    expect(holders).toEqual(['deploy-backend.yml deploy', 'deploy-web.yml deploy']);
  });
});

// The lookup job installs nothing and runs node on a script of this repository, so that script must
// pull in nothing the install would have fetched: `node:` modules alone, by a static import, an
// `import()` or a `require`.
const modulesOf = (source: ts.SourceFile): string[] => {
  const modules: string[] = [];
  const visit = (node: ts.Node) => {
    if (
      (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) &&
      node.moduleSpecifier &&
      ts.isStringLiteral(node.moduleSpecifier)
    ) {
      modules.push(node.moduleSpecifier.text);
    } else if (
      ts.isCallExpression(node) &&
      (node.expression.kind === ts.SyntaxKind.ImportKeyword ||
        (ts.isIdentifier(node.expression) && node.expression.text === 'require'))
    ) {
      const [arg] = node.arguments;
      modules.push(arg && ts.isStringLiteral(arg) ? arg.text : '<computed>');
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return modules;
};

describe('scripts/gates-proof.ts', () => {
  it('reads every import form, and tells a package from node:', () => {
    const text = [
      "import a from 'node:fs';",
      "import { b } from 'yaml';",
      "export { c } from './c.ts';",
      "const d = await import('typescript');",
      "const e = require('zod');",
      'const f = await import(name);',
    ].join('\n');
    expect(modulesOf(ts.createSourceFile('x.ts', text, ts.ScriptTarget.Latest))).toEqual([
      'node:fs',
      'yaml',
      './c.ts',
      'typescript',
      'zod',
      '<computed>',
    ]);
  });

  it('imports node: modules alone', () => {
    const text = readFileSync(join(REPO, 'scripts/gates-proof.ts'), 'utf8');
    const source = ts.createSourceFile('gates-proof.ts', text, ts.ScriptTarget.Latest);
    expect(modulesOf(source).filter((m) => !m.startsWith('node:'))).toEqual([]);
  });
});
