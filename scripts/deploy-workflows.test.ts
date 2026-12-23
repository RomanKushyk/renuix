import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';

type Step = { uses?: string; run?: string; with?: Record<string, unknown> };
type Job = {
  needs?: string;
  if?: string;
  environment?: string;
  permissions?: Record<string, string> | 'write-all';
  steps: Step[];
};
type Workflow = {
  on: { push: { branches: string[]; paths: string[] } };
  permissions: Record<string, string>;
  jobs: Record<string, Job>;
};

const REPO = join(dirname(fileURLToPath(import.meta.url)), '..');
const workflow = (name: string) =>
  parse(readFileSync(join(REPO, '.github/workflows', name), 'utf8')) as Workflow;

const GATES = ['pnpm lint', 'pnpm typecheck', 'pnpm test', 'pnpm format:check'];
// Actions of GitHub and AWS. None installs or runs what the lockfile names.
const TRUSTED = [
  'actions/checkout',
  'actions/download-artifact',
  'aws-actions/configure-aws-credentials',
  'aws-actions/setup-sam',
];

// docs/DECISIONS.md, Backend shape.
describe.each(['deploy-backend.yml', 'deploy-web.yml'])('%s', (name) => {
  const holders = () =>
    Object.values(workflow(name).jobs).filter(
      ({ permissions }) =>
        permissions === 'write-all' ||
        (typeof permissions === 'object' && permissions['id-token'] === 'write'),
    );

  it('gives the AWS token to one job, on the dev environment', () => {
    expect(workflow(name).permissions).toEqual({ contents: 'read' });
    expect(holders().map((job) => job.environment)).toEqual(['dev']);
  });

  it('runs no dependency code beside the token', () => {
    for (const { uses, run } of holders()[0].steps) {
      if (uses) expect(TRUSTED).toContain(uses.split('@')[0]);
      expect(run ?? '').not.toMatch(/\b(pnpm|npm|npx|node|corepack|yarn|bun)\b/);
    }
  });

  it('deploys only what has passed the gates', () => {
    const [deploy] = holders();
    // A job that needs a failed one is skipped, unless its own `if` says otherwise.
    expect(deploy.if).toBeUndefined();
    const { steps } = workflow(name).jobs[deploy.needs!];
    const handOver = steps.findIndex(({ uses }) => uses?.startsWith('actions/upload-artifact@'));
    const before = steps.slice(0, handOver).map(({ run }) => run);
    expect(before).toEqual(expect.arrayContaining(GATES));
  });
});

describe('the web deploy', () => {
  it('runs for what the page is built from, and for nothing else', () => {
    expect(workflow('deploy-web.yml').on.push).toEqual({
      branches: ['dev'],
      paths: [
        'apps/web/**',
        'packages/theme/**',
        'packages/core/**',
        'pnpm-lock.yaml',
        '.github/workflows/deploy-web.yml',
      ],
    });
  });

  // A page already open asks for the files it was built with, and a new one for its own.
  it('uploads the files before the page that names them, and deletes none', () => {
    const script = workflow('deploy-web.yml')
      .jobs.deploy.steps.map(({ run }) => run ?? '')
      .join('\n');
    const uploads = script.replaceAll('\\\n', ' ').match(/aws s3 .*/g) ?? [];
    expect(uploads).toHaveLength(2);
    expect(uploads[0]).toMatch(/^aws s3 cp \S+\/assets .*--cache-control '[^']*immutable'/);
    expect(uploads[1]).toMatch(/^aws s3 cp .*--exclude 'assets\/\*' .*--cache-control no-cache/);
    expect(script).not.toMatch(/--delete|s3 (rm|mv|sync)|delete-object/);
  });

  it('signs in as a role that can write the files of its bucket and do nothing more', () => {
    const policy = JSON.parse(
      readFileSync(join(REPO, 'infra/iam/renuix-web-deploy-dev.json'), 'utf8'),
    ) as { Statement: { Effect: string; Action: string; Resource: string }[] };
    expect(policy.Statement).toMatchObject([
      {
        Effect: 'Allow',
        Action: 's3:PutObject',
        Resource: 'arn:aws:s3:::renuix-web-dev-${aws:PrincipalAccount}/*',
      },
    ]);
  });
});
