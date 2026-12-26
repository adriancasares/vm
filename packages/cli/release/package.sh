#!/usr/bin/env bash
# Archive the builds with checksums and write the Homebrew formula that installs them.
# Usage: release/package.sh <build folder> <output folder> <download URL of the release>
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
mkdir -p "$2"
out=$(cd "$2" && pwd)
version=$(jq -r .version "$here/../package.json")
cd "$1"
for platform in darwin-arm64 darwin-x64 linux-arm64 linux-x64; do
  chmod 755 "$platform/votermodels" # artifact downloads drop the executable bit
  tar -czf "$out/votermodels-$platform.tar.gz" -C "$platform" votermodels
done
cd "$out"
if command -v sha256sum >/dev/null; then sha256sum votermodels-*.tar.gz; else shasum -a 256 votermodels-*.tar.gz; fi > SHA256SUMS
sum() { awk -v file="votermodels-$1.tar.gz" '$2 == file { print $1 }' SHA256SUMS; }
link() { printf '      url "%s/votermodels-%s.tar.gz"\n      sha256 "%s"\n' "$url" "$1" "$(sum "$1")"; }
url=$3
cat > votermodels.rb <<EOF
class Votermodels < Formula
  desc "Run, preview and publish Voter Models notebooks"
  homepage "https://votermodels.com"
  version "$version"

  depends_on "uv"

  on_macos do
    on_arm do
$(link darwin-arm64)
    end
    on_intel do
$(link darwin-x64)
    end
  end
  on_linux do
    on_arm do
$(link linux-arm64)
    end
    on_intel do
$(link linux-x64)
    end
  end

  def install
    bin.install "votermodels"
  end

  test do
    assert_equal version.to_s, shell_output("#{bin}/votermodels --version").strip
  end
end
EOF
