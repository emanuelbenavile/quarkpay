import assert from "node:assert/strict";
import { test } from "node:test";
import { fromHex, toHex } from "../protocol/hex.ts";
import { hashTimes } from "../protocol/keychain.ts";
import { contractAccepts } from "../protocol/signature.ts";
import { voucherMessage } from "../protocol/voucher.ts";
import { rawChannel } from "./raw-channel.ts";
import { contractId, PASSPHRASE, World } from "./simulated.ts";

const DAY = 24 * 60 * 60 * 1_000;

async function paymentOf(world: World, channel: Uint8Array) {
  const response = await world.fetch(`/payments/${toHex(channel)}`);
  return { status: response.status, origin: response.headers.get("access-control-allow-origin"), text: await response.text() };
}

test("a block that is written and not paid gives no key", async () => {
  const world = new World();
  const { anchor, channel, order, send, pay } = await rawChannel(world);
  const answer = await send(order(1, 1, "3 blocks about cats"));
  await answer.next();
  await world.settle();

  const before = JSON.parse((await paymentOf(world, channel)).text);
  assert.ok(world.storedIn(anchor).includes("block:0001"));
  assert.deepEqual(before.blocks, []);

  const first = await pay(1);
  await answer.next();
  await world.settle();
  assert.ok(world.storedIn(anchor).includes("block:0002"));
  const { text } = await paymentOf(world, channel);
  assert.deepEqual(JSON.parse(text).blocks.map(({ block, key }: { block: number; key: string }) => [block, key]), [[1, first.key]]);

  const second = (await pay(2)).key!;
  assert.ok(!text.includes(second), "the key of block 2 was public before it was paid");
});

test("anybody can check every block that was paid, from another domain", async () => {
  const world = new World();
  const { session, anchor, channel, order, send, pay } = await rawChannel(world);
  const answer = await send(order(1, 1, "3 blocks about cats"));
  for (const block of [1, 2, 3]) {
    await answer.next();
    assert.equal((await pay(block)).status, 200);
  }
  const { status, origin, text } = await paymentOf(world, channel);
  const payment = JSON.parse(text);
  assert.deepEqual([status, origin, payment.anchor, payment.blocks.length], [200, "*", anchor, 3]);
  assert.equal(BigInt(payment.deposit), BigInt(payment.price_per_block) * 40n);
  for (const { block, signature, key } of payment.blocks) {
    assert.equal(toHex(hashTimes(fromHex(key, 32)!, block)), anchor);
    const message = voucherMessage(PASSPHRASE, contractId, channel, block);
    assert.ok(await contractAccepts(message, fromHex(signature, 64)!, session.rawPublicKey()));
  }
  assert.ok(!/cats|sealed|messages|content/.test(text), "the question or the answer is public");
});

test("reading a payment changes nothing", async () => {
  const world = new World();
  const { channel, order, send, pay } = await rawChannel(world);
  const answer = await send(order(1, 1, "2 blocks about cats"));
  await answer.next();
  assert.equal((await pay(1)).status, 200);
  await answer.next();
  await world.settle();
  const before = world.stored();
  for (let reads = 0; reads < 5; reads++) await paymentOf(world, channel);
  assert.equal(world.stored(), before);
  await world.advance(16 * 60_000);
  assert.equal(world.sent.filter(({ name }) => name === "claim").length, 1);
});

test("the record stays 30 days after the deadline and then nothing is left", async () => {
  const world = new World();
  const { anchor, channel, order, send, pay } = await rawChannel(world);
  const answer = await send(order(1, 1, "2 blocks about cats"));
  await answer.next();
  assert.equal((await pay(1)).status, 200);
  const { text } = await paymentOf(world, channel);

  await world.advance(16 * 60_000);
  assert.deepEqual(world.storedIn(anchor), ["kept", "signature:0001"]);
  assert.equal((await paymentOf(world, channel)).text, text);
  assert.equal((await pay(1)).status, 409);
  assert.equal((await send(order(2, 3, "2 blocks about dogs"))).status, 422);

  world.restart();
  await world.advance(29 * DAY);
  assert.equal((await paymentOf(world, channel)).text, text);
  await world.advance(2 * DAY);
  assert.deepEqual(world.storedIn(anchor), []);
  assert.equal((await paymentOf(world, channel)).status, 404);
});

test("a channel that paid nothing leaves no record", async () => {
  const world = new World();
  const { anchor, order, send } = await rawChannel(world);
  await send(order(1, 1, "2 blocks about cats"));
  await world.advance(16 * 60_000);
  assert.deepEqual(world.storedIn(anchor), []);
});

test("a channel that nobody opened has no record", async () => {
  assert.equal((await paymentOf(new World(), new Uint8Array(32).fill(9))).status, 404);
});

test("the page notices any key, signature or price that was changed", async () => {
  const { checkPayment } = await import("../web/src/check.ts");
  const world = new World();
  const { session, channel, order, send, pay } = await rawChannel(world);
  const answer = await send(order(1, 1, "2 blocks about cats"));
  for (const block of [1, 2]) {
    await answer.next();
    assert.equal((await pay(block)).status, 200);
  }
  const record = JSON.parse((await paymentOf(world, channel)).text);
  const terms = {
    buyer: "", token: "", provider: record.provider, session_key: session.rawPublicKey(), anchor: fromHex(record.anchor, 32)!,
    price_per_block: BigInt(record.price_per_block), max_blocks: record.max_blocks, deadline: BigInt(record.deadline),
  };
  const check = (changes: object) => checkPayment({ ...record, ...changes }, terms, toHex(channel));
  const [first, second] = record.blocks;
  assert.deepEqual(await check({}), { keys: [true, true], signatures: [true, true], terms: true });
  assert.deepEqual((await check({ blocks: [first, { ...second, key: first.key }] })).keys, [true, false]);
  assert.deepEqual((await check({ blocks: [first, { ...second, signature: first.signature }] })).signatures, [true, false]);
  assert.equal((await check({ price_per_block: "1" })).terms, false);
  assert.equal((await check({ anchor: first.key })).terms, false);
});
