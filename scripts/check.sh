#!/usr/bin/env bash
# Builds the contract and runs every test twice: on the Rust code and on the
# compiled file that gets deployed. Set STELLAR to use another CLI binary.
set -euo pipefail
cd "$(dirname "$0")/.."
stellar="${STELLAR:-stellar}"
wasm="$PWD/target/wasm32v1-none/release/channel.wasm"

"$stellar" contract build
cargo test --quiet --no-run

echo "== Rust code"
cargo test --quiet
echo "== Compiled file"
CHANNEL_WASM="$wasm" cargo test --quiet -- --nocapture

echo "== Hash of the compiled file"
if command -v sha256sum >/dev/null; then sha256sum "$wasm"; else shasum -a 256 "$wasm"; fi | cut -d' ' -f1
