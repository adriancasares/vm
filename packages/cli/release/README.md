# Releasing the CLI

Set `version` in [package.json](../package.json), merge it, then tag that commit on main.

```sh
git tag cli-v0.1.0 && git push origin cli-v0.1.0
```

The [workflow](../../../.github/workflows/release-cli.yml) tests the CLI, builds
macOS and Linux for arm64 and x64, signs and notarizes the Mac builds, runs a
notebook with each one, then publishes the files and updates the Homebrew
formula. A failed check stops it before anything is public. Merging to main
never releases the CLI.

**Practice first.** Run the workflow by hand from the Actions tab. It does
everything except publish. Without the Apple secrets it also skips signing.
Pull requests that change the release files only build and run the Linux ones,
because Mac minutes cost about ten times more.

## Asking people to update

Installed CLIs read [cli.json](../../../apps/web/public/cli.json) from the site
before `open`, `run`, `publish` and `screenshot`. Edit it after a release is published, then push to main.

- `suggested`: older versions offer to update to this one.
- `eol`: this version and all older ones stop working until updated. `null`
  blocks nothing. Undo a mistake by lowering it and deploying again.

Versions 0.0.1 and 0.0.2 predate the check, so neither setting reaches them.

## One-time setup

Downloads go on this repository's Releases page, so it must be public first.
[votermodels/homebrew-tap](https://github.com/votermodels/homebrew-tap) holds
only `Formula/votermodels.rb`, which each release rewrites. People install with:

```sh
brew install votermodels/tap/votermodels
```

| Where | Name | Value |
| --- | --- | --- |
| Repository secret | `APPLE_CERTIFICATE_P12` | The Developer ID Application certificate and its key, exported as `.p12`, in base64 |
| Repository secret | `APPLE_CERTIFICATE_PASSWORD` | The password chosen for that export |
| Repository secret | `APPLE_API_KEY` | Contents of the App Store Connect `.p8` key |
| Repository secret | `APPLE_API_KEY_ID`, `APPLE_API_ISSUER_ID` | Shown beside the key in App Store Connect |
| `cli-release` environment secret | `HOMEBREW_TAP_TOKEN` | A fine-grained token with Contents read and write on `votermodels/homebrew-tap` only |

Limit the `cli-release` environment to `cli-v*` tags. The certificate expires
on January 24, 2028. Builds signed before then keep working.

## Moving from the old name

Version 0.0.1 was called `models`. Once a release has written
`Formula/votermodels.rb`, delete `Formula/models.rb` from the Homebrew
repository and add `formula_renames.json` containing
`{ "models": "votermodels" }`. Homebrew then moves existing installs on upgrade.

## By hand

Each step is a script that also runs on a Mac.

```sh
packages/cli/release/build.sh /tmp/build
packages/cli/release/sign.sh /tmp/build/darwin-*/votermodels   # certificate in the keychain
packages/cli/test/smoke.sh /tmp/build/darwin-arm64/votermodels
packages/cli/release/package.sh /tmp/build /tmp/dist https://example.com/v0.1.0
```
