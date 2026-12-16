# Decisions

Current state only, one topic per section: what is decided, why, and what stays rejected. Rewritten in place when a decision changes — the history is `git log -p` on this file. Code cites a topic by its heading.

## Mobile stack
**Decision.** The phone apps are one Expo (React Native) codebase with Expo Router and EAS Build, in `apps/mobile`. One pnpm workspace holds every app and `packages/core`; `node-linker=hoisted`, so Metro resolves from one flat `node_modules`. Routes are files in `apps/mobile/src/app/`, and only routes live there. Native packages are added with `expo install` so their versions match the SDK.
**Why.** One TypeScript codebase for iOS and Android, sharing the domain layer and the habits of the owner's other project, Quirenote (React 19, TypeScript, pnpm). Expo is React Native's recommended framework, and its SDK pins compatible native versions as a set.
**Rejected.** Swift and Kotlin apps: three codebases with the web, for one person. · Capacitor around a web app: native scanning, notifications and lists feel second-hand. · A fork of Quirenote: its domain is bonds and funds; patterns are ported one at a time, not inherited.

## Core is pure
**Decision.** `packages/core` holds the domain — the item tree, wear, reminders, history — as plain TypeScript: no React, React Native, Expo or network import, and it returns data and keys, never user-facing prose. Apps translate keys and render. Entities are Zod schemas (regular `zod`, not `zod/mini`) and their types are inferred from them, so the client, the API and the tests share one definition. A failed domain rule carries its key as the issue message (`interval.unitNotSupported`); any other failure is identified by Zod's issue `code` and `path`, and Zod's English message is never shown.
**Why.** The same rules must hold on the phone, on the web and on the server; a pure package is tested in Node with Vitest, in milliseconds, with no simulator. Zod's own guidance keeps `zod/mini` for uncommonly strict bundle budgets, and the app ships as a binary.
**Rejected.** Domain logic in screens or hooks: it cannot be shared or tested without rendering. · A global Zod error map (`z.config`): it writes a `globalThis` setting that every Zod user in the app would inherit.

## Derived, not stored
**Decision.** Wear, due dates and reminders are computed from stored facts — when a part was installed, its expected life, its coefficients, its replacement history — and never stored as figures of their own. A reminder is the derived due date crossing a threshold; local notifications are scheduled from it and rescheduled when the facts change.
**Why.** A stored figure goes stale the moment a fact under it changes; a derived one cannot. This is Quirenote's "derive, don't schedule" rule for reminders.
**Rejected.** A reminders table: two sources of truth for one due date.

## Language
**Decision.** Ukrainian and English from the first screen; Ukrainian is the default when the device asks for it. No user-facing string is written inline in a component. Dates read `dd.MM.yyyy`.
**Why.** The first users are in Ukraine and the app is sold beyond it; retrofitting translations means touching every screen.

## Interaction rules
**Decision.** Every interaction has fluid, soft motion (Reanimated), and the OS reduced-motion setting is respected.

## Git model
**Decision.** `dev` integrates; `main` is production and moves only by fast-forward, when a version is cut or on demand. Every change reaches `dev` on a `<type>/<kebab-title>` branch and arrives by squash-merge, no diff too small — `dependabot/…` is the one naming exception. No merge commits; rulesets hold both branches to linear history with no bypass actors. Every `gh` call runs under the pinned `GH_CONFIG_DIR` and `gh auth switch` is forbidden. No git artifact carries AI attribution.
**Why.** "Small enough to skip the branch" drifts one commit at a time, and only in one direction. Two accounts share the machine's keyring, so switching the global default yanks another repository's session.
**Rejected.** Promotion on a calendar: a fence around the judgement a version bump already makes.

## Work tracking and documentation
**Decision.** GitHub Issues and the `Renuix` Project's `Status` field (`Triage`, `Ready`, `In progress`, `Done`, and `On hold`, where the owner parks an issue that is not to be triaged or worked yet; no skill picks from it or moves a card in or out) are the only task list; nothing in the repository says what to do next. An issue is worked only from `Ready` — criteria a test or a UI check can verify, or for a `[BRIEF]` a signed section in `docs/specs/` — one issue, one branch, closed by `Closes #N`. Milestones are releases, and every open issue, once triaged, sits in the version milestone it is planned for, none below the next release; work is picked from the lowest open one, except that an `observation` is picked once the date in its title has come, and never before. Inside that milestone the order of its cards on the board is the pick order; the `order-milestone` skill rewrites it, every `bug` with no open blocker on top, after a triage, a planned epic and a version cut. An issue is planned in plan mode, every plan item tied to a criterion and naming its check, and the plan is approved before the first write for it. Labels: one type (`bug`, `enhancement`, `question`, `observation`), one `area:*` (`ui`, `core`, `infra`, `process`), and `epic` on a parent. Delete, never archive; a figure lives in a test or not at all; `CLAUDE.md` is rules.
**Why.** A task list in two places disagrees with itself. An issue with no milestone has no place in the order. A triaged issue is criteria, not a diff, and the gap between the two is cheaper to close in a ten-line plan than in a finished change.
**Rejected.** Jira or ticket keys: one person, no board beyond GitHub's. · A `Backlog` milestone: it holds exactly the issues nobody has ordered. · A pick-order file in the repository. · Skipping the plan for a diff that fits one sentence.

## Review, gates, tests
**Decision.** `/code-review` runs on the whole branch diff before every squash-merge, documentation included; findings are fixed, or declined in the squash commit body with the reason. One round is the norm and three is the cap. The gates are `lint` (ESLint with `eslint-config-expo`), `typecheck`, `test` (Vitest in `packages/core` and the root's `scripts/`) and `format:check` (Prettier, which skips Markdown on purpose). CI (`.github/workflows/ci.yml`) runs the four on every push to `dev` and `main`, never on a pull request. UI is checked on the running app: Expo web at 360 and 768, and a simulator when the change is native.
**Why.** A gate whose verdict moves with whether an agent happens to be running is not a gate. Prettier re-pads every Markdown table cell, so a one-word edit would rewrite a whole block of prose.
**Rejected.** Exempting a one-line docs branch: "too small to review" drifts to the size of whatever the author is holding.

## Dependabot
**Decision.** Security only: alerts and automated security fixes are on as repository settings, and there is deliberately no `.github/dependabot.yml`. Its pull requests are merged locally, never with GitHub's button (`reference/DEPENDABOT.md`). The advisory in the lockfile is the unit, not the PR and not the alert. `.github/workflows/advisories.yml` runs `pnpm audit` on `dev` daily, audits every SHA-pinned action against the Advisory Database, and opens one issue for what it finds; while that issue is open it opens no other. Every third-party action is pinned to a full commit SHA with its release in a trailing `# vX.Y.Z` comment.
**Why.** Every merge costs a review, so version churn taxes the gate and buys no security. GitHub's squash keeps the PR's author, so the button would land a bot-authored commit on a branch that forbids the force-push it would take to undo. Dependabot opens no PR for a transitive advisory whose fix its parent's range admits, and no alert for a SHA-pinned action, so neither reaches the task list without the daily job.
**Rejected.** Routine version-update PRs. · `pnpm audit --fix`: it writes overrides that outlive the advisory. · A pull request from the workflow: it needs Actions allowed to create pull requests, for a fix that is one local command.
