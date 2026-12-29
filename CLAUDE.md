# Renuix — household supplies tracker

Tracks the consumables in a home: rooms, a nested path to every part (closet › nightstand › filter › cartridge), exact part names with replacement history, wear with coefficients, reminders derived from it, adding by scanning a barcode. One pnpm workspace: `apps/mobile` the iOS and Android app (Expo, React Native, Expo Router), `apps/web` the web dashboard (React, Vite, Tailwind, TanStack Router), with a specimen of the shared parts at `/specimen` on the dev server, `packages/core` the pure domain layer every app imports, `packages/theme` the signed colours, type, sizes and motion, `packages/lint` the lint rules the apps share, `infra/` the AWS backend (deployed from GitHub Actions, never from a machine, except a first deploy, a repair or a policy edit by hand on a short-lived `aws login` session: `docs/reference/DEPLOYMENT.md`). The product spec is the Renuix PRD, `docs/PRD.md`; its requirement IDs (`R-TREE-3`, `R-REM-2`…) are stable and issues cite them.

## Commands
- `pnpm mobile` — the Expo dev server, port 3481. The owner usually has one running: check the port and attach before starting another.
- `pnpm web` — the web app's dev server, port 3482; a taken port is an error, so attach to the one running.
- Gates, all four before any merge: `pnpm lint && pnpm typecheck && pnpm test && pnpm format:check`. The `Gates` workflow runs them on every branch push, and its green run on the pushed tip is what a merge needs; what runs on `dev` takes that run as its proof when the tree and the UTC day are the same. Locally they are for your own use.
- Native packages go in with `pnpm --filter @renuix/mobile exec expo install <pkg>`, never a bare `pnpm add`, so versions match the Expo SDK. `apps/mobile/AGENTS.md` holds Expo's own rules: read it before touching an Expo or React Native API.

## Workflow
1. Triage is its own run, the `triage-issue` skill, when the owner asks for it. Cards waiting in `Triage` block no work; nothing is coded against an untriaged issue, because only a `Ready` one is picked.
2. Pick a `Ready` issue with no open blocker — from the lowest open version milestone, or an `observation` once the date in its title has come, whatever its milestone, and never before; the topmost such card on the board is the pick. Read it, explore and plan in plan mode; the plan's approval is the gate, and the move to `In progress` — that column must be empty before, or hold that issue as a resume — is the first write after it. One issue at a time. A multi-part ask that will not fit one issue goes through the `plan-epic` skill first and lands as an epic with `Ready` sub-issues to pick from.
3. Branch `<type>/<kebab-title>` from `dev`. Always a branch, however small the diff; `dependabot/…` is the one naming exception.
4. Failing test first, then the change, then the push, which runs the gates.
5. `/code-review` on the branch diff. One round is the norm. A second or third only when a fix changed behaviour in `packages/core/**`, `infra/**` or `.github/workflows/**`, or the review found a defect class. Three is the cap; a fourth wanted means the branch is wrong — write a root-cause comment on the issue, then split or redesign.
6. Rebase on `origin/dev`, push, and wait for green `Gates` on that tip; squash-merge into `dev` with `Closes #N` in the body; push `dev`; delete the branch, on `origin` too. The `work-issue` skill is this list as a procedure; `work-issues` runs a batch of up to five.

## Definition of Done
Every acceptance criterion ticked · a behaviour change has a test, a bug fix started from a failing one · `Gates` green on the merged tip · UI verified on the running app: the web app at 360, 768 and 1440, Expo web at 360 and 768, and an iOS or Android simulator when the change is native · a changed decision rewritten in `docs/DECISIONS.md` in the same branch · reviewed within the cap · squash-merged with `Closes #N`, `dev` pushed.

## Git
- `dev` integrates; `main` is production and moves only by fast-forward from `dev` when a version is cut. Never branch from `main`; never push to it directly.
- Squash-merge only; no merge commits. Rulesets enforce linear history on both branches and bind the owner too. Rebase is allowed.
- Every `gh` command runs with `GH_CONFIG_DIR="$HOME/.quirenote/gh-config"` — the same personal account as Quirenote. `gh auth switch` is forbidden: two accounts share the keyring and the other repo's session would lose its account.
- Author identity is repo-local: `RomanKushyk <romankushyk0@gmail.com>`. No AI attribution in any git artifact. Personal project: no Jira, never ask for a ticket key.
- Dependabot is security-only. Never add `.github/dependabot.yml`; merge its PRs locally (`docs/reference/DEPENDABOT.md`).
- The project board is the GitHub Project titled `Renuix` on the owner's account; the skills read it from the `ISSUES_*` env in `.claude/settings.json`, which the `setup-issue-workflow` skill writes.

## Invariants — the why is in `docs/DECISIONS.md`, under the topic in brackets
- `packages/core/` is pure: no React, React Native, Expo or network imports; it returns data and keys, never prose. [Core is pure]
- Every figure the app shows — wear, due dates, counts — is derived from stored data; nothing is hard-coded. Reminders are derived from the data, not scheduled as their own records. [Derived, not stored]
- Routes live in `apps/mobile/src/app/` and nothing else does; components, hooks and logic sit beside it in `src/`. [Mobile stack]
- Ukrainian and English from the first screen: no user-facing string is written inline; dates `dd.MM.yyyy`. [Language]
- Every interaction has fluid, soft motion; the OS reduced-motion setting is respected. [Interaction rules]

## Documentation
- This file stays under 100 lines: rules, not memory. Details live behind the pointers below.
- `README.md` what and how to run · `docs/PRD.md` what the product does and in which release · `docs/DECISIONS.md` why, current state only · `docs/reference/` external facts code cannot carry · `docs/specs/` live design specs.
- Decisions are rewritten in place; the history is `git log`. Delete dead documentation, never archive it. A figure lives in a test or not at all; documentation carries no dates and no measurements.
- A comment says why in one or two lines. Cite decisions by topic heading.
- New UI gets a brief (`[BRIEF]` in the issue title), a design session, a spec section in `docs/specs/`, then code.
