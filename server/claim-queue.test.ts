// Many channels that end at the same time. The server and the buyer here are the real ones.
import assert from "node:assert/strict";
import { test } from "node:test";
import { Keypair } from "@stellar/stellar-sdk";
import { toHex } from "../protocol/hex.ts";
import type { Purchase } from "../web/src/buyer.ts";
import { explain } from "../web/src/errors.ts";
import { rawChannel } from "./raw-channel.ts";
import { buy, walletOf, World } from "./simulated.ts";

const NO_ROOM = "no time left to collect this payment before the deadline";
type Raw = Awaited<ReturnType<typeof rawChannel>>;

/** Channels with one block written and not paid. */
async function openMany(world: World, count: number, seconds = 900): Promise<Raw[]> {
  const channels: Raw[] = [];
  for (let index = 0; index < count; index++) {
    const channel = await rawChannel(world, 40, seconds);
    await (await channel.send(channel.order(1, 1, "3 blocks"))).next();
    channels.push(channel);
  }
  return channels;
}
/** Notes each claim that reaches the contract, and makes it last `ms`. */
function watchClaims(world: World, ms: number): string[] {
  const order: string[] = [];
  world.claiming = ({ id, blocks }) => {
    world.pass(ms);
    order.push(`${toHex(id)} ${blocks}`);
  };
  return order;
}
const claims = (world: World) => world.sent.filter(({ name }) => name === "claim").length;
const lost = (world: World) => world.printed.filter((line) => line.includes('"lost"')).length;

test("only the payments that fit get a key, and all of them are collected even if one has to be sent again", async () => {
  const world = new World();
  const channels = await openMany(world, 8);
  await world.advance(900_000 - 66_000);
  const paid = await Promise.all(channels.map(({ pay }) => pay(1)));
  // They come at once, so which ones are first can change. How many fit cannot.
  assert.deepEqual(paid.map(({ status }) => status).sort(), [200, 200, 200, 200, 409, 409, 409, 409]);
  for (const [index, { status, key, error }] of paid.entries()) {
    const fits = status === 200;
    assert.equal(key !== undefined, fits);
    assert.equal(error, fits ? undefined : NO_ROOM);
    assert.equal(world.storedIn(channels[index]!.anchor).includes("voucher"), fits);
  }
  let first = true;
  world.claiming = () => {
    world.pass(9_900);
    if (first) {
      first = false;
      throw new Error("Stellar did not answer");
    }
  };
  await world.advance(66_000);
  assert.deepEqual([claims(world), lost(world)], [4, 0]);
});

test("a new turn never takes the time of another, and claims go in order of deadline", async () => {
  const world = new World();
  const late = await openMany(world, 4, 900);
  const [soon, sooner] = [...await openMany(world, 1, 890), ...await openMany(world, 1, 880)] as [Raw, Raw];
  await world.advance(900_000 - 77_000);
  for (const { pay } of late) assert.equal((await pay(1)).status, 200);
  assert.equal((await soon.pay(1)).status, 200);
  const order = watchClaims(world, 5_000);
  assert.equal((await sooner.pay(1)).status, 409, "it would be on time, but the last of the others would not");
  await world.advance(77_000);
  assert.equal(order[0], `${toHex(soon.channel)} 1`);
  assert.deepEqual(order.slice(1).sort(), late.map(({ channel }) => `${toHex(channel)} 1`).sort());
  assert.equal(lost(world), 0);
});

test("a claim that keeps failing does not take the time of the others", async () => {
  const world = new World();
  const channels = await openMany(world, 12);
  await world.advance(900_000 - 200_000);
  for (const { pay } of channels) assert.equal((await pay(1)).status, 200);
  let bad: string | undefined;
  world.claiming = ({ id }) => {
    world.pass(5_000);
    bad ??= toHex(id);
    if (toHex(id) === bad) throw new Error("the network did not take the claim");
  };
  await world.advance(200_000);
  assert.deepEqual([claims(world), lost(world)], [11, 1]);
});

test("a restart keeps the turns", async () => {
  const world = new World();
  const channels = await openMany(world, 5);
  await world.advance(900_000 - 66_000);
  for (const { pay } of channels.slice(0, 4)) assert.equal((await pay(1)).status, 200);
  world.restart();
  assert.equal((await channels[4]!.pay(1)).status, 409);
  watchClaims(world, 9_900);
  await world.advance(66_000);
  assert.deepEqual([claims(world), lost(world)], [4, 0]);
});

test("the same voucher again gives the same key, without another turn and also at the end", async () => {
  const world = new World();
  const [channel] = (await openMany(world, 1)) as [Raw];
  const [one, two] = await Promise.all([channel.pay(1), channel.pay(1)]);
  assert.equal(one.status, 200);
  assert.deepEqual(two, one);
  await world.advance(130_000);
  assert.equal(claims(world), 1);
  assert.deepEqual(await channel.pay(1), one);
  await world.advance(900_000 - 130_000 - 1_000);
  assert.deepEqual(await channel.pay(1), one);
  await world.advance(1_000);
  assert.deepEqual([claims(world), lost(world)], [1, 0]);
});

test("a voucher that comes during a claim gets its own turn, or no key", async () => {
  for (const [left, status] of [[600_000, 200], [30_000, 409]] as const) {
    const world = new World();
    const [channel] = (await openMany(world, 1)) as [Raw];
    // Paid 120 seconds before the claim, which leaves `left` until the deadline.
    await world.advance(900_000 - left - 120_000);
    assert.equal((await channel.pay(1)).status, 200);
    await world.settle();
    let during: { status: number } | undefined;
    world.claiming = async () => {
      world.pass(5_000);
      during ??= await channel.pay(2);
    };
    await world.advance(120_000 + left);
    assert.equal(during?.status, status);
    assert.deepEqual(world.sent.filter(({ name }) => name === "claim").map(({ blocks }) => blocks), status === 200 ? [1, 2] : [1]);
    assert.equal(lost(world), 0);
  }
});

test("a claim that the contract rejects does not stop the others", async () => {
  const world = new World();
  const channels = await openMany(world, 3);
  for (const { pay } of channels) assert.equal((await pay(1)).status, 200);
  const bad = toHex(channels[0]!.channel);
  world.claiming = ({ id }) => {
    if (toHex(id) === bad) throw Object.assign(new Error("contract error"), { code: 2 });
  };
  await world.advance(900_000);
  assert.deepEqual([claims(world), lost(world)], [2, 1]);
  assert.equal(world.printed.filter((line) => line.includes("claim rejected")).length, 1);
});

test("without room there are no new quotes for that deadline", async () => {
  const world = new World();
  const quote = async (seconds: number) =>
    (await world.fetch("/quotes", { method: "POST", body: JSON.stringify({ model: "llama-3.1-8b", max_blocks: 4, seconds }) })).status;
  for (const { pay } of await openMany(world, 10, 120)) assert.equal((await pay(1)).status, 200);
  assert.deepEqual([await quote(120), await quote(900)], [503, 201]);
});

test("the buyer keeps what it read, stops, and says that the last block was not paid", async () => {
  const world = new World();
  const channels: any[] = [];
  let last!: Purchase;
  world.onRequest = (path, body) => {
    if (path.endsWith("/vouchers") && body.blocks === 3) world.pass(880_000);
  };
  await buy({
    wallet: walletOf(Keypair.random()), provider: await world.provider(), model: "llama-3.1-8b", maxBlocks: 8, seconds: 900,
    messages: [{ role: "user", content: "8 blocks" }],
  }, new AbortController().signal, (purchase) => { last = purchase; }, channels);
  assert.deepEqual([last.stage, last.opened, channels.length], ["failed", 2, 0]);
  assert.match(String(last.error), /That block was not read or paid, and what was not spent of the deposit comes back at its deadline/);
  assert.match(explain(last.error, "es"), /Ese bloque no se leyó ni se pagó/);
  assert.equal(world.sent.filter(({ name }) => name === "open").length, 1, "no other deposit is made");
});
