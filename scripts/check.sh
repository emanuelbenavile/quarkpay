#!/usr/bin/env bash
# Builds the contracts and runs every test twice: on the Rust code and on the
# compiled files that get deployed. Set STELLAR to use another CLI binary.
set -euo pipefail
cd "$(dirname "$0")/.."
stellar="${STELLAR:-stellar}"
release="$PWD/target/wasm32v1-none/release"

"$stellar" contract build
cargo test --quiet --no-run

echo "== Rust code"
cargo test --quiet
echo "== Compiled files"
CHANNEL_WASM="$release/channel.wasm" PAYOUT_WASM="$release/payout.wasm" cargo test --quiet -- --nocapture

echo "== Hashes of the compiled files"
cd "$release"
if command -v sha256sum >/dev/null; then sha256sum channel.wasm payout.wasm; else shasum -a 256 channel.wasm payout.wasm; fi
