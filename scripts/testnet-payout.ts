// Sells somebody else's service on testnet: the provider creates a payout
// contract, a buyer opens a channel that pays it, and QuarkPay collects. It
// creates new accounts on each run and stops with an error if any number is off.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { hash, Keypair, Operation } from "@stellar/stellar-sdk";
import { type Claim, calls, type Terms } from "../protocol/channel.ts";
import { toHex } from "../protocol/hex.ts";
import { anchorOf, keyOf, newLastKey } from "../protocol/keychain.ts";
import { createPayout, FEE_BPS, type PayoutTerms, payoutTerms, sameTerms } from "../protocol/payout.ts";
import { signVoucher } from "../protocol/voucher.ts";
import {
  balance, buyUsdc, contractId, errorOf, invoke, link, newParty, type Party, passphrase, prepare, read, simulate, submit, trustUsdc, USDC, usdc,
} from "./testnet.ts";

const PRICE = 200_000n;
const BLOCKS = 5;
const token = USDC.contractId(passphrase);

console.log(`Channel contract ${contractId}`);
const [buyer, owner, quarkpay] = await Promise.all(["buyer", "owner", "quarkpay"].map(newParty)) as [Party, Party, Party];
await Promise.all([buyUsdc(buyer), trustUsdc(owner), trustUsdc(quarkpay)]);

const wasm = await readFile(new URL("../target/wasm32v1-none/release/payout.wasm", import.meta.url));
const wasmHash = new Uint8Array(hash(wasm));
const uploaded = await invoke(quarkpay, Operation.uploadContractWasm({ wasm }));
console.log(`Payout code ${toHex(wasmHash)}\n  ${link(uploaded.hash)}`);

const payout: PayoutTerms = {
  owner: owner.keys.publicKey(), channel: contractId, token, fee_to: quarkpay.keys.publicKey(), fee_bps: FEE_BPS,
};
const created = await invoke(owner, createPayout(wasmHash, payout));
const address = String(created.value);
console.log(`The provider created its payout ${address}\n  ${link(created.hash)}`);
assert.ok(sameTerms(await read(buyer, payoutTerms(address)) as PayoutTerms, payout), "the payout has other terms");

const session = Keypair.random();
const lastKey = newLastKey();
const terms: Terms = {
  buyer: buyer.keys.publicKey(), provider: address, token, session_key: session.rawPublicKey(),
  anchor: anchorOf(lastKey, BLOCKS), price_per_block: PRICE, max_blocks: BLOCKS,
  deadline: BigInt(Math.floor(Date.now() / 1_000) + 300),
};
const opened = await invoke(buyer, calls.open(contractId, terms));
const id = new Uint8Array(opened.value as Uint8Array);
console.log(`A buyer opened a channel of ${BLOCKS} calls at ${usdc(PRICE)}\n  ${link(opened.hash)}`);

const claimOf = (blocks: number): Claim => ({
  id, blocks, key: keyOf(lastKey, BLOCKS, blocks), signature: signVoucher(session, passphrase, contractId, id, blocks),
});

// A simulation only says whose signature is missing, so this one is sent: the channel wants
// the payout itself to ask, and not even its owner can sign for it.
const around = await submit(owner, await prepare(owner, calls.claim(contractId, claimOf(1))));
assert.equal(around.ok, false, "the channel paid without the payout");
console.log(`The provider tried to collect without the payout and the network refused\n  ${link(around.hash)}`);
assert.equal(errorOf(await simulate(quarkpay, calls.claim(address, { ...claimOf(2), key: keyOf(lastKey, BLOCKS, 1) }))), "#10");

let total = 0n;
for (const blocks of [1, 4]) {
  const before = await Promise.all([balance(owner), balance(quarkpay), balance(buyer)]);
  const due = PRICE * BigInt(blocks) - total;
  total += due;
  const fee = due * BigInt(FEE_BPS) / 10_000n;
  const sent = await invoke(quarkpay, calls.claim(address, claimOf(blocks)));
  const after = await Promise.all([balance(owner), balance(quarkpay), balance(buyer)]);
  assert.deepEqual(after.map((now, index) => now - before[index]!), [due - fee, fee, 0n]);
  console.log(`Collected up to call ${blocks}: the provider got ${usdc(due - fee)} and QuarkPay ${usdc(fee)}\n  ${link(sent.hash)}`);
}
console.log("\nEvery number matches.");
