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

## One-time setup

The public repository holds the downloads and `Formula/models.rb`. Name it
`homebrew-<something>` so that `brew install <owner>/<something>/models` works.
It needs one commit, such as a README, before the first release. The binaries
contain our bundled source.

| Where | Name | Value |
| --- | --- | --- |
| Repository secret | `APPLE_CERTIFICATE_P12` | The Developer ID Application certificate and its key, exported as `.p12`, in base64 |
| Repository secret | `APPLE_CERTIFICATE_PASSWORD` | The password chosen for that export |
| Repository secret | `APPLE_API_KEY` | Contents of the App Store Connect `.p8` key |
| Repository secret | `APPLE_API_KEY_ID`, `APPLE_API_ISSUER_ID` | Shown beside the key in App Store Connect |
| `cli-release` environment secret | `RELEASE_TOKEN` | A fine-grained token with Contents write on the public repository only |
| `cli-release` environment variable | `CLI_RELEASE_REPO` | `<owner>/homebrew-<something>` |

Limit the `cli-release` environment to `cli-v*` tags. The certificate expires
on January 24, 2028. Builds signed before then keep working.

## By hand

Each step is a script that also runs on a Mac.

```sh
packages/cli/release/build.sh /tmp/build
packages/cli/release/sign.sh /tmp/build/darwin-*/models   # certificate in the keychain
packages/cli/test/smoke.sh /tmp/build/darwin-arm64/models
packages/cli/release/package.sh /tmp/build /tmp/dist https://example.com/v0.1.0
```
