# Renuix

Track the consumables in your home: what sits where, how worn it is, and when to replace it.

- Rooms, and a nested path to every part (closet › nightstand › filter › cartridge)
- Exact part names with replacement history
- Wear level with coefficients, and reminders derived from it
- Adding items by scanning the barcode on the pack

## Layout

pnpm workspace:

| Path | What |
| --- | --- |
| `apps/mobile` | iOS and Android app, Expo (React Native) with Expo Router |
| `apps/web` | Web dashboard, React with Vite and Tailwind; on the dev server `/specimen` shows the shared parts in every state |
| `packages/core` | Pure domain layer shared by every app; no platform imports |
| `packages/theme` | The signed colours, type, sizes and motion as plain values; a test holds them to `docs/specs/` |
| `packages/lint` | The lint rules both apps share: no colour or text written in a component |
| `e2e` | The web app's main flow in a browser, against the repo's own handlers |
| `infra` | AWS backend: SAM template, Lambda handlers, deploy roles; setup in `docs/reference/DEPLOYMENT.md` |

The backend and the web app deploy from GitHub Actions; a repair may be deployed by hand (`docs/reference/DEPLOYMENT.md`, §5 and §9).

## Run

Requires Node 22+ and pnpm 10.

```sh
pnpm install
pnpm mobile        # Expo dev server; open in Expo Go or a dev build
pnpm web           # the web app, http://localhost:3482; its API calls go to dev.renuix.com
pnpm --filter @renuix/web build   # what dev.renuix.com serves, into apps/web/dist
pnpm lint
pnpm typecheck
pnpm test
pnpm format:check
pnpm e2e           # builds the web app and runs its main flow in Chromium, all on this machine
```

Before the first `pnpm e2e`, and after an update of Playwright: `pnpm --filter @renuix/e2e exec playwright install --only-shell chromium`.

Add native packages with `pnpm --filter @renuix/mobile exec expo install <pkg>` so versions match the Expo SDK.

The app's icons and launch images are drawn from the SVG files in `docs/specs/brand/`. After a change there, run `node scripts/app-icons.ts` and commit the PNGs; a test compares the two.

## How work is done

Issues and the `Renuix` project board are the task list; `CLAUDE.md` holds the rules; the issue skills (`triage-issue`, `plan-epic`, `order-milestone`, `work-issue`, `work-issues`) are personal ones, and read the board from the `ISSUES_*` env in `.claude/settings.json`. What the product must do: `docs/PRD.md`. Why things are the way they are: `docs/DECISIONS.md`.
