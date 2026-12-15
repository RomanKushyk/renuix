# Dependabot — security only, and how its fix reaches `dev`

Alerts and automated security fixes are on as repository settings; there is no `.github/dependabot.yml`. The ruling is under "Dependabot" in [`../DECISIONS.md`](../DECISIONS.md). `pnpm audit` reads the lockfile itself, and the advisory in the lockfile is the unit, not the PR and not the alert: re-run it after any fix.

- A transitive advisory whose fix its parent's range admits gets no PR: Dependabot's security job ends `security_update_not_possible` ([dependabot-core#15766](https://github.com/dependabot/dependabot-core/issues/15766)). Fix it with the in-range update, `pnpm update <pkg> -r`, never an override.
- Overrides, where one is unavoidable, live in `pnpm-workspace.yaml`, never in `package.json`'s `pnpm` field.
- An Expo SDK package is never bumped alone: its version comes from the SDK (`expo install --fix`).

## With a PR

Merge locally, never with GitHub's button: it would land a `dependabot[bot]`-authored squash on `dev`.

```sh
export GH_CONFIG_DIR="$HOME/.quirenote/gh-config"
gh pr checkout <n>
git fetch origin && git rebase origin/dev
pnpm install --frozen-lockfile
pnpm lint && pnpm typecheck && pnpm test && pnpm format:check
# /code-review <n>
git checkout dev && git pull --ff-only
git merge --squash - && git commit   # authored by the owner; body names the advisory, ends "Closes #<pr>"
git push origin dev
```
