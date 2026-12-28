---
name: release
description: Release @fieldtripjs/core, @fieldtripjs/react and/or @fieldtripjs/adonis to npm — choose the version bump, prepare the release PR, and hand the publish commands to Martin. Use when asked to release, publish, bump the version or "get this out on npm".
---

# Releasing fieldtrip

Claude prepares the release; Martin publishes. Never run `npm publish`, `pnpm publish` or `npm login` yourself — stop at step 4 and give him the commands.

## 1. Find what changed

```sh
git fetch origin
npm view @fieldtripjs/core version
npm view @fieldtripjs/react version
npm view @fieldtripjs/adonis version   # 404 until its first release
git log --oneline <last release commit>..origin/main -- packages/
```

The last release commit is the latest one titled "Release …" or "… release core X and react Y". Compare `package.json` versions on `origin/main` with npm: if main is already ahead of npm, a bump is waiting to be published and nothing needs bumping.

## 2. Choose the versions

All packages are pre-1.0, where the minor digit is the breaking slot: `^0.5.0` means `>=0.5.0 <0.6.0`.

| Change | Bump |
|---|---|
| Anything a consumer's code or routes could notice: removed/renamed exports, changed behaviour, new required properties on exported types, **new members in exported unions** (`Diagnostic["kind"]`, `DefinitionIssueKind`, …) since they break exhaustive switches | minor (0.5.0 → 0.6.0) |
| New optional API, nothing existing changes | minor — pre-1.0 we don't separate features from breaks |
| Bug fix or docs only, no type or behaviour change for correct code | patch (0.5.0 → 0.5.1) |

**react and adonis follow core's minor.** Their peer dependency on core is `workspace:^`, which publishes as `^<core version>`. When core gets a new minor, the published react and adonis no longer accept it, so each needs its own minor bump even without code changes. A core patch doesn't need a react or adonis release.

When unsure between patch and minor, choose minor and say why.

## 3. Prepare the release

Put the bump in the feature PR that needs it, or in its own PR if the changes are already merged.

- `packages/core/package.json`, `packages/react/package.json` and/or `packages/adonis/package.json`: `version`
- `README.md`, the `## Status` section: `vX.Y.`

Verify:

```sh
pnpm install
pnpm -r typecheck && pnpm -r test
pnpm --filter "./packages/*" build
pnpm check:exports
(cd packages/react && pnpm pack --pack-destination /tmp/ftpack && tar -xOzf /tmp/ftpack/*react*.tgz package/package.json | grep -A3 peerDependencies)
(cd packages/adonis && pnpm pack --pack-destination /tmp/ftpack && tar -xOzf /tmp/ftpack/*adonis*.tgz package/package.json | grep -A6 peerDependencies)
```

The packed react and adonis manifests must show `"@fieldtripjs/core": "^<new core version>"`. If the docs site changed or examples use changed API, also run `pnpm --filter ./apps/docs build`.

PR description gets a release table (see #16 and #20):

| Package | Version | Why |
|---|---|---|
| `@fieldtripjs/core` | 0.4.0 → **0.5.0** | … |
| `@fieldtripjs/react` | 0.5.0 → **0.6.0** | No code changes; peer range moves to `^0.5.0` |

## 4. Hand over the publish commands

After the PR is merged, Martin runs:

```sh
git switch main && git pull
pnpm install && pnpm -r test

npm whoami            # if it fails: npm login (browser), then whoami again
pnpm -r publish --dry-run
pnpm -r publish

# only the packages released; git tag takes one name at a time
for t in core-vX.Y.Z react-vX.Y.Z adonis-vX.Y.Z; do git tag $t; done
git push origin core-vX.Y.Z react-vX.Y.Z adonis-vX.Y.Z
```

Why this works:

- `pnpm -r publish` skips private packages (root, `apps/docs`) and versions already on npm, and publishes core before react and adonis because they depend on it.
- `prepack` builds each package, and pnpm rewrites `workspace:^` to a real range.
- pnpm refuses to publish off `main` or with a dirty tree; that check is intended, don't suggest `--no-git-checks`.
- npm asks for 2FA when publishing (usually once per run, before the first package): pnpm prints "Authenticate your account at: <url>" with a QR code and waits. Press ENTER (or scan) and approve in the browser; nothing is published until then. A `npm whoami` that succeeds doesn't skip this step.
- Only tag once `pnpm -r publish` printed "Published package …" for each package. Tags got pushed for 0.5.1 while the publish never went through.

## 5. Confirm

```sh
npm view @fieldtripjs/core version
npm view @fieldtripjs/react version
npm view @fieldtripjs/adonis version
git ls-remote --tags origin
```

A new version can be a 404 on npm for a few minutes after "Published package …". Wait and check again before concluding that the publish failed.
