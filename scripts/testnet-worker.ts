// Checks a running Worker against testnet: it reads a channel, refuses a fake
// key and collects a real payment. Start the Worker first, `npm run server`.
import assert from "node:assert/strict";
import { setTimeout as sleep } from "node:timers/promises";
import { Keypair } from "@stellar/stellar-sdk";
import { calls, ContractError } from "../protocol/channel.ts";
import { anchorOf, keyOf, newLastKey } from "../protocol/keychain.ts";
import { signVoucher } from "../protocol/voucher.ts";
import { balanceOf, buyUsdc, contractId, invoke, link, newParty, passphrase, USDC } from "./testnet.ts";

const worker = process.env.WORKER_URL ?? "http://localhost:8787";
const hex = (value: Uint8Array) => Buffer.from(value).toString("hex");

async function ask(path: string, body?: object): Promise<{ status: number; answer: any; ms: number }> {
  const start = performance.now();
  const response = await fetch(worker + path, body && { method: "POST", body: JSON.stringify(body) });
  return { status: response.status, answer: await response.json(), ms: Math.round(performance.now() - start) };
}

const { answer: { provider, contract } } = await ask("/provider");
assert.equal(contract, contractId);
const buyer = await newParty("buyer");
await buyUsdc(buyer);
const before = await balanceOf(provider);

const session = Keypair.random();
const lastKey = newLastKey();
const opened = await invoke(buyer, calls.open(contractId, {
  buyer: buyer.keys.publicKey(), provider, token: USDC.contractId(passphrase), session_key: session.rawPublicKey(),
  anchor: anchorOf(lastKey, 2), price_per_block: 100_000n, max_blocks: 2, deadline: BigInt(Math.floor(Date.now() / 1000) + 300),
}));
const id = opened.value as Uint8Array;
console.log(`Buyer opened channel ${hex(id)}\n  ${link(opened.hash)}`);

const channel = await ask(`/channels/${hex(id)}`);
assert.equal(channel.status, 200);
assert.equal(channel.answer.terms.buyer, buyer.keys.publicKey());
assert.equal(channel.answer.terms.anchor, hex(anchorOf(lastKey, 2)));
console.log(`Worker read it in ${channel.ms} ms`);

const claim = {
  id: hex(id), blocks: 1, key: hex(keyOf(lastKey, 2, 1)),
  signature: hex(signVoucher(session, passphrase, contractId, id, 1)),
};
const fake = await ask("/claims", { ...claim, key: hex(newLastKey()) });
assert.deepEqual([fake.status, fake.answer.code], [422, ContractError.WrongKey]);
console.log("Worker refused a fake key without sending it");

const paid = await ask("/claims", claim);
assert.equal(paid.status, 202, JSON.stringify(paid.answer));
console.log(`Worker signed and sent the claim in ${paid.ms} ms\n  ${link(paid.answer.hash)}`);

for (let i = 0; (await balanceOf(provider)) !== before + 100_000n; i++) {
  assert.ok(i < 30, "the payment never arrived");
  await sleep(1_000);
}
console.log("The provider's balance went up by exactly 0.01 USDC");
