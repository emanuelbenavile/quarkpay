// Buys two real answers from a running Worker on testnet, one from each model. In one the
// buyer pays every block. In the other it pays one block and leaves. Start the Worker first, `npm run server`.
import assert from "node:assert/strict";
import { setTimeout as sleep } from "node:timers/promises";
import { Keypair } from "@stellar/stellar-sdk";
import { openBlock } from "../protocol/block.ts";
import { calls, type Channel } from "../protocol/channel.ts";
import { fromHex, toHex } from "../protocol/hex.ts";
import { hashTimes } from "../protocol/keychain.ts";
import { signVoucher } from "../protocol/voucher.ts";
import { balanceOf, buyUsdc, contractId, invoke, link, newParty, passphrase, read, usdc, USDC } from "./testnet.ts";

const worker = process.env.WORKER_URL ?? "http://localhost:8787";

async function ask(path: string, body?: object): Promise<{ status: number; answer: any }> {
  const response = await fetch(worker + path, body && { method: "POST", body: JSON.stringify(body) });
  const text = await response.text();
  assert.match(response.headers.get("content-type") ?? "", /json/, `${path} answered ${response.status}: ${text.slice(0, 200)}`);
  return { status: response.status, answer: JSON.parse(text) };
}
const refuses = async (reason: RegExp, status: number, path: string, body: object) => {
  const { status: got, answer } = await ask(path, body);
  assert.equal(got, status, JSON.stringify(answer));
  assert.match(answer.error, reason);
  console.log(`Refused: ${answer.error}`);
};

const { answer: { provider, contract, token, models } } = await ask("/provider");
assert.deepEqual([contract, token], [contractId, USDC.contractId(passphrase)]);
const buyer = await newParty("buyer");
await buyUsdc(buyer);
const before = await balanceOf(provider);

async function buy(model: { id: string }, question: string, maxBlocks: number) {
  const { status, answer } = await ask("/quotes", { model: model.id, max_blocks: maxBlocks });
  assert.equal(status, 201);
  return openFor(answer, question);
}
async function openFor({ quote, anchor }: { quote: any; anchor: string }, question: string) {
  const session = Keypair.random();
  const terms = {
    buyer: buyer.keys.publicKey(), provider, token, session_key: session.rawPublicKey(), anchor: fromHex(anchor, 32)!,
    price_per_block: BigInt(quote.price_per_block), max_blocks: quote.max_blocks, deadline: BigInt(quote.deadline),
  };
  const { value, hash } = await invoke(buyer, calls.open(contractId, terms));
  const id = value as Uint8Array;
  console.log(`Opened a channel for up to ${quote.max_blocks} blocks of ${quote.model}\n  ${link(hash)}`);
  const order = { quote, channel: toHex(id), messages: [{ role: "user", content: question }] };
  const voucher = (blocks: number, channel = id) =>
    ({ blocks, signature: toHex(signVoucher(session, passphrase, contractId, channel, blocks)) });
  return { id, anchor, terms, order, voucher, path: `/answers/${anchor}` };
}
type Purchase = Awaited<ReturnType<typeof buy>>;

/** Yields each locked block when it arrives, and returns how many there were. */
async function* answerOf({ path, order }: Purchase): AsyncGenerator<{ block: number; sealed: string }, number> {
  const response = await fetch(worker + path, { method: "POST", body: JSON.stringify(order) });
  if (response.status !== 200) assert.fail(`${response.status}: ${await response.text()}`);
  let pending = "";
  for await (const text of response.body!.pipeThrough(new TextDecoderStream())) {
    const lines = (pending + text).split("\n");
    pending = lines.pop()!;
    for (const line of lines) {
      const value = JSON.parse(line);
      if (!value.end) yield value;
      else {
        assert.equal(value.end.error, undefined);
        return value.end.blocks;
      }
    }
  }
  return assert.fail("the answer was cut");
}

/** Pays for a block, checks its key against the previous one and opens it. */
async function unlock({ path, terms, voucher }: Purchase, previous: Uint8Array, block: number, sealed: string) {
  const start = performance.now();
  const { status, answer } = await ask(`${path}/vouchers`, voucher(block));
  assert.equal(status, 200, JSON.stringify(answer));
  const ms = Math.round(performance.now() - start);
  const key = fromHex(answer.key, 32)!;
  assert.equal(toHex(hashTimes(key, 1)), toHex(previous));
  const text = await openBlock(key, terms.anchor, block, fromHex(sealed, sealed.length / 2)!);
  return { key, text, ms };
}

const claimedOf = async (id: Uint8Array) => ((await read(buyer, calls.get(contractId, id))) as Channel).claimed_blocks;
async function waitForClaim(id: Uint8Array, blocks: number, seconds: number) {
  const start = performance.now();
  while ((await claimedOf(id)) !== blocks) {
    assert.ok(performance.now() - start < seconds * 1_000, `the provider never claimed ${blocks} blocks`);
    await sleep(1_000);
  }
  return ((performance.now() - start) / 1_000).toFixed(1);
}

console.log("\n1. The buyer pays one block and leaves");
const quiet = await buy(models[1], "Write a 300 word story about a lighthouse.", 5);
let blocks = 0;
for await (const { block, sealed: locked } of answerOf(quiet)) {
  if (block === 1) await unlock(quiet, quiet.terms.anchor, block, locked);
  blocks = block;
}
assert.ok(blocks > 1, "the story was too short for this check");
console.log(`It got ${blocks} locked blocks and opened 1`);

console.log("\n2. The buyer pays every block");
const full = await buy(models[0], "Explain in 150 words how a vending machine decides to release a snack.", 4);
await refuses(/not started/, 409, `${full.path}/vouchers`, full.voucher(1));
await refuses(/quote was changed/, 422, full.path, { ...full.order, quote: { ...full.order.quote, price_per_block: "1" } });
await refuses(/ChannelNotFound/, 422, full.path, { ...full.order, channel: "00".repeat(32) });

let key = full.terms.anchor;
const sealed: string[] = [];
const started = performance.now();
for await (const { block, sealed: locked } of answerOf(full)) {
  const seen = Math.round(performance.now() - started);
  const paid = await unlock(full, key, block, locked);
  key = paid.key;
  sealed.push(locked);
  console.log(`Block ${block} arrived at ${seen} ms, its key ${paid.ms} ms after the voucher: ${JSON.stringify(paid.text.slice(0, 60))}`);
}
await refuses(/not written/, 409, `${full.path}/vouchers`, full.voucher(sealed.length + 1));
await refuses(/not valid/, 422, `${full.path}/vouchers`, full.voucher(1, new Uint8Array(32)));
console.log(`One claim for ${sealed.length} blocks, on chain ${await waitForClaim(full.id, sealed.length, 60)} s later`);

const again: string[] = [];
for await (const { sealed: locked } of answerOf(full)) again.push(locked);
assert.deepEqual(again, sealed);
console.log("Asking again returns the same blocks, without running the model");
const second = await openFor({ quote: full.order.quote, anchor: full.anchor }, "Hello");
await refuses(/already has a channel/, 409, second.path, second.order);

await waitForClaim(quiet.id, 1, 60);
console.log("\nThe provider also collected the first answer, with nobody calling it again");

const earned = (await balanceOf(provider)) - before;
assert.equal(earned, quiet.terms.price_per_block + full.terms.price_per_block * BigInt(sealed.length));
console.log(`\nThe provider earned exactly ${usdc(earned)} USDC for ${sealed.length + 1} opened blocks`);
