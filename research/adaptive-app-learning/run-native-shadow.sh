#!/usr/bin/env bash
# Standalone research test; temporarily copy the upstream synthetic fixture into the test target.
set -euo pipefail
root="$(cd "$(dirname "$0")/../.." && pwd)"
dest="$root/research/adaptive-app-learning/native-shadow/Tests/AdaptiveShadowResearchTests/UpstreamFakes.generated.swift"
source="$root/native/ios/PokiCore/Tests/PokiCoreTests/Fakes.swift"
if [[ -e "$dest" ]]; then
  echo "Refusing to overwrite existing $dest" >&2
  exit 1
fi
trap 'rm -f "$dest"' EXIT
cp "$source" "$dest"
swift test --package-path "$root/research/adaptive-app-learning/native-shadow" --jobs 2 "$@"
