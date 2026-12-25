#!/usr/bin/env bash
# Sign macOS builds and have Apple notarize them. Needs a Mac whose keychain
# holds a Developer ID Application certificate.
# Usage: release/sign.sh <binary>...
# Notarizes when APPLE_API_KEY_FILE, APPLE_API_KEY_ID and APPLE_API_ISSUER_ID are set.
set -euo pipefail
entitlements=$(cd "$(dirname "$0")" && pwd)/entitlements.plist
for binary in "$@"; do
  codesign --force --options runtime --timestamp --identifier com.votermodels.cli \
    --entitlements "$entitlements" --sign "${APPLE_IDENTITY:-Developer ID Application}" "$binary"
  codesign --verify --strict "$binary"
done
if [ -z "${APPLE_API_KEY_FILE:-}" ]; then
  echo "Signed, not notarized."
  exit 0
fi

work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
i=0
for binary in "$@"; do mkdir -p "$work/files/$i"; cp "$binary" "$work/files/$i/"; i=$((i + 1)); done
ditto -c -k "$work/files" "$work/models.zip"
key=(--key "$APPLE_API_KEY_FILE" --key-id "$APPLE_API_KEY_ID" --issuer "$APPLE_API_ISSUER_ID")
# A rejected upload doesn't reliably fail the command. Read the status instead.
xcrun notarytool submit "$work/models.zip" "${key[@]}" --wait --timeout 30m --output-format json > "$work/result.json" || true
cat "$work/result.json"; echo
if [ "$(plutil -extract status raw -o - "$work/result.json" 2>/dev/null)" != Accepted ]; then
  id=$(plutil -extract id raw -o - "$work/result.json" 2>/dev/null) && xcrun notarytool log "$id" "${key[@]}" || true
  echo "Apple did not accept this build." >&2
  exit 1
fi
# A lone executable can't carry the ticket, so macOS looks it up online.
for binary in "$@"; do codesign --verify --check-notarization -R="notarized" "$binary"; done
echo "Signed and notarized."
