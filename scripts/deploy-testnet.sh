#!/usr/bin/env bash
# Deploys the contract to Stellar testnet and checks that the code on chain is
# the file built here. Run check.sh first. Every run creates a new contract.
set -euo pipefail
cd "$(dirname "$0")/.."
stellar="${STELLAR:-stellar}"
identity="${IDENTITY:-quarkpay-deployer}"
wasm="$PWD/target/wasm32v1-none/release/channel.wasm"
record="$PWD/deployments/testnet.json"
net=(--rpc-url https://soroban-testnet.stellar.org
     --network-passphrase "Test SDF Network ; September 2015")
# About 57 days. Anyone can extend it again.
ledgers=1000000

hash_of() { if command -v sha256sum >/dev/null; then sha256sum "$1"; else shasum -a 256 "$1"; fi | cut -d' ' -f1; }

[ -f "$wasm" ] || { echo "Build it first: ./scripts/check.sh" >&2; exit 1; }
"$stellar" keys address "$identity" >/dev/null 2>&1 || "$stellar" keys generate "$identity"
address="$("$stellar" keys address "$identity" 2>/dev/null)"
# Fails harmlessly when the account already has funds; a real problem stops the deploy.
curl -s -m 30 -o /dev/null "https://friendbot.stellar.org/?addr=$address" || true

id="$("$stellar" contract deploy --wasm "$wasm" --optimize=false --source-account "$identity" "${net[@]}")"

chain="$(mktemp)"
trap 'rm -f "$chain"' EXIT
"$stellar" contract fetch --id "$id" --out-file "$chain" "${net[@]}"
hash="$(hash_of "$wasm")"
if [ "$(hash_of "$chain")" != "$hash" ]; then
  echo "The code on chain is NOT the file built here" >&2
  exit 1
fi

"$stellar" contract extend --wasm-hash "$hash" --ledgers-to-extend "$ledgers" --source-account "$identity" "${net[@]}"
"$stellar" contract extend --id "$id" --ledgers-to-extend "$ledgers" --source-account "$identity" "${net[@]}"

mkdir -p "$(dirname "$record")"
printf '{\n  "network": "testnet",\n  "contract": "%s",\n  "wasm_sha256": "%s"\n}\n' "$id" "$hash" >"$record"
echo "Contract: $id"
echo "Hash on chain and here: $hash"
echo "https://stellar.expert/explorer/testnet/contract/$id"
