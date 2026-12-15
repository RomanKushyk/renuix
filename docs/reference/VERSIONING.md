# Versioning

The user-facing version lives in `apps/mobile/app.json` → `expo.version`; `apps/mobile/package.json`'s `version` matches it. Build numbers (`ios.buildNumber`, `android.versionCode`) are EAS's to increment, not ours.

## Cutting a version

1. Bump both version fields on `dev`, through a branch like any change.
2. Cut an annotated tag `vX.Y.Z` on the squash commit that holds the bump, with a subject and a body: the subject is the release title, the body its notes. `git tag -a vX.Y.Z <commit>`; check `git for-each-ref refs/tags/vX.Y.Z --format='%(objecttype)'` prints `tag`, and that the commit is reachable from `origin/dev` — a tag cut on a feature branch hangs off a commit no branch holds.
3. Fast-forward `main` to that commit and push it, then push the tag: a branch push carries no tags.
4. `GH_CONFIG_DIR="$HOME/.quirenote/gh-config" gh release create vX.Y.Z --verify-tag --title "<subject>" --notes "<body>"`.
5. Close the milestone and run the `order-milestone` skill: the next open milestone is now the one picked from.
