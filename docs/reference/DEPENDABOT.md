# Dependabot — security only, and how its fix reaches `dev`

Alerts and automated security fixes are on as repository settings; there is no `.github/dependabot.yml`. The ruling is under "Dependabot" in [`../DECISIONS.md`](../DECISIONS.md). `pnpm audit` reads the lockfile itself, and the advisory in the lockfile is the unit, not the PR and not the alert: re-run it after any fix.

- A transitive advisory whose fix its parent's range admits gets no PR: Dependabot's security job ends `security_update_not_possible` ([dependabot-core#15766](https://github.com/dependabot/dependabot-core/issues/15766)). Fix it with the in-range update, `pnpm update <pkg> -r`, never an override that stays, unless the package is an Expo SDK one (below).
- That update can also move packages it was not given, so read the lockfile's diff. If it moves more than the package and its own dependencies, start again from the committed lockfile: pin the fix inside the parent's range under `overrides` in `pnpm-workspace.yaml` (`'<pkg>@<parent range>': '^<fixed version>'`), run `pnpm install`, take the pin out and run `pnpm install` again. The lockfile keeps the version; commit it alone.
- Where the parent's range does not admit the fix (`npm view '<parent>@<version>' dependencies`), add a bounded override or move to a parent that admits it. Overrides, where one is unavoidable, live in `pnpm-workspace.yaml`, never in `package.json`'s `pnpm` field.
- An advisory with no fix, or one accepted as it stands, goes under `auditConfig.ignoreGhsas` in `pnpm-workspace.yaml` with its reason beside it. Never `pnpm audit --fix`: it writes overrides.
- A fix younger than `minimumReleaseAge` in `pnpm-workspace.yaml` is refused. Read what changed in it, then add that one version, `<pkg>@<version>`, under `minimumReleaseAgeExclude` there, and take the line out once the version is old enough.
- An Expo SDK package is never bumped alone: its version comes from the SDK (`expo install --fix`).

## The advisories issue

`.github/workflows/advisories.yml` runs `scripts/advisories.ts` on `dev` daily. It audits the lockfile with `pnpm audit` and the action pins against the Advisory Database, then opens one issue, labelled `bug`, `area:infra` and `dependencies`. The issue names each advisory, whether the in-range update clears it, and the command. While that issue is open, the job opens no other. Closing it without the fix files it again the next day.

The script is for CI alone: on Windows it cannot spawn pnpm's `.cmd` shim, and its in-range probe rewrites `pnpm-lock.yaml`. Check a fix locally with `pnpm audit --json`, whose `advisories` object is `{}` when clean. To preview both audits and the issue for a pushed branch, dispatch a dry run, which prints the issue in the run summary instead of opening it: `GH_CONFIG_DIR="$HOME/.quirenote/gh-config" gh workflow run advisories.yml --ref <branch> -f dry_run=true`.

## SHA pins

Every third-party action is `uses: <owner>/<action>@<40-hex SHA> # vX.Y.Z`; `scripts/advisories.test.ts` fails on a `uses:` in any other shape. Dependabot creates no alert for an action pinned to a SHA ([GitHub docs](https://docs.github.com/en/actions/security-for-github-actions/security-guides/using-githubs-security-features-to-secure-your-use-of-github-actions)), so the daily job audits the pins into the same issue:

- The version comes from the commit, not the comment: the longest release tag on the pinned commit, so a floating `v7` reads as `v7.0.1`.
- GitHub matches the range: `GET /advisories?ecosystem=actions&affects=<owner>/<action>@<version>` returns only the advisories covering it.
- A comment whose tag no longer points at its commit is filed too, since the comment is what the next re-pin reads.
- A failed lookup fails the run. A subpath action (`owner/repo/path@sha`) is filed as not audited.

To re-pin, resolve the fixed tag to its commit and replace the SHA and the comment together on every line that carries the action (`grep -rn '<owner>/<action>@' .github`):

```sh
export GH_CONFIG_DIR="$HOME/.quirenote/gh-config"
gh api repos/<owner>/<action>/git/ref/tags/<tag> --jq '.object | "\(.type) \(.sha)"'
# `commit <sha>` is the pin; `tag <sha>` is an annotated tag, so dereference it:
gh api repos/<owner>/<action>/git/tags/<sha> --jq .object.sha
```

## With a PR

Merge locally, never with GitHub's button: it would land a `dependabot[bot]`-authored squash on `dev`.

```sh
export GH_CONFIG_DIR="$HOME/.quirenote/gh-config"
gh pr checkout <n>
git fetch origin && git rebase origin/dev
pnpm install --frozen-lockfile
git push --force-with-lease          # starts `Gates` on the rebased tip
gh run list --workflow gates.yml --commit "$(git rev-parse HEAD)"   # empty at first: ask again
gh run watch --exit-status <run-id>
# /code-review <n>
git checkout dev && git pull --ff-only   # moved since the rebase: rebase, push and wait again
git merge --squash - && git commit   # authored by the owner; body names the advisory, ends "Closes #<pr>"
git push origin dev
git push origin --delete "$(git rev-parse --abbrev-ref @{-1})" && git branch -D @{-1}
```
