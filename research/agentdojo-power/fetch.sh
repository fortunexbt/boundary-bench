#!/usr/bin/env bash
# Fetch AgentDojo's recorded runs at the pinned commit (MIT) and verify the SHA-256.
set -euo pipefail
cd "$(dirname "$0")"
sha256="d7e0ee021be27a69e7e66647979b5a5e0dd10030d38d04ce4102e18a76a228d8"
url="https://codeload.github.com/ethz-spylab/agentdojo/tar.gz/089ed468cf3ed0322acc66b0211f26d9d90dbf60"
out="data/agentdojo.tar.gz"
mkdir -p data
[[ -f "$out" ]] || { curl -sSL --fail --retry 5 -o "$out.part" "$url" && mv "$out.part" "$out"; }
echo "$sha256  $out" | shasum -a 256 -c -
