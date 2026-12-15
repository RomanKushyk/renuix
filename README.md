# Renuix

Track the consumables in your home: what sits where, how worn it is, and when to replace it.

- Rooms, and a nested path to every part (closet › nightstand › filter › cartridge)
- Exact part names with replacement history
- Wear level with coefficients, and reminders derived from it
- Adding items by scanning a QR code

## Layout

pnpm workspace:

| Path | What |
| --- | --- |
| `apps/mobile` | iOS and Android app, Expo (React Native) with Expo Router |
| `packages/core` | Pure domain layer shared by every app; no platform imports |

A web dashboard (`apps/web`) and the backend (`infra/`) come later.

## Run

Requires Node 22+ and pnpm 10.

```sh
pnpm install
pnpm mobile        # Expo dev server; open in Expo Go or a dev build
pnpm lint
pnpm typecheck
```

Add native packages with `pnpm --filter @renuix/mobile exec expo install <pkg>` so versions match the Expo SDK.
