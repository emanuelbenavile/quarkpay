// What a buyer accepts from a provider that lies or goes silent. The buyer here is the real one.
import assert from "node:assert/strict";
import { mock, test } from "node:test";
import { Keypair } from "@stellar/stellar-sdk";
import type { OpenChannel, Purchase } from "../web/src/buyer.ts";
import { buy, walletOf, World } from "./simulated.ts";

const SECONDS = 900;
const wallet = walletOf(Keypair.random());
const never = new Promise<never>(() => {});

/** Starts to buy an answer. `last` is what the page would show. */
async function start(world: World, question: string, channels: OpenChannel[] = [], stop = new AbortController()) {
  const seen: { last?: Purchase; over: boolean } = { over: false };
  const provider = await world.provider();
  const done = buy({
    wallet, provider, model: "llama-3.1-8b", maxBlocks: 8, channelBlocks: 40, seconds: SECONDS,
    messages: [{ role: "user", content: question }],
  }, stop.signal, (purchase) => { seen.last = purchase; }, channels).then(() => { seen.over = true; });
  return { seen, done };
}

/** The timers of the buyer only move when the test says so. */
function holdTimers(world: World): void {
  mock.timers.reset();
  mock.timers.enable({ apis: ["Date", "setTimeout"], now: world.now });
}

/** Waits for something to happen before the clock moves, however slow the machine is. */
async function until(world: World, happened: () => boolean): Promise<void> {
  for (let turn = 0; !happened(); turn++) {
    assert.ok(turn < 1_000, "it never happened");
    await world.settle();
  }
  await world.settle();
}

const withQuote = (world: World, change: (quote: { deadline: unknown; price_per_block: string }) => void) => {
  world.onResponse = async (path, response) => {
    if (path !== "/quotes") return response;
    const body = await response.json() as { quote: { deadline: unknown; price_per_block: string } };
    change(body.quote);
    return Response.json(body);
  };
};

test("a deadline that was not asked for stops the purchase before the deposit", async () => {
  const now = 1_800_000_000;
  for (const deadline of [now + 7 * 86_400, now + SECONDS + 61, now + SECONDS - 61, now - 1, now + SECONDS + 0.5, String(now + SECONDS), null]) {
    const world = new World();
    withQuote(world, (quote) => { quote.deadline = deadline; });
    const { seen, done } = await start(world, "2 cats");
    await done;
    assert.equal(seen.last!.stage, "failed", String(deadline));
    assert.match(String(seen.last!.error), /deadline asked for/);
    assert.deepEqual(world.sent, [], "nothing was deposited");
  }
});

test("clocks that differ a little are fine", async () => {
  for (const drift of [-55, 55]) {
    const world = new World();
    // The server signs its quote, so its own clock is the one that moves.
    let first = true;
    world.onRequest = (path) => {
      if (path === "/quotes" && first) mock.timers.setTime(world.now + drift * 1_000);
      first &&= path !== "/quotes";
    };
    world.onResponse = (_, response) => { mock.timers.setTime(world.now); return response; };
    const { seen, done } = await start(world, "2 cats");
    await done;
    assert.equal(seen.last!.stage, "finished", String(seen.last!.error));
  }
});

test("a price that goes up after it was shown stops the purchase before the deposit", async () => {
  const world = new World();
  withQuote(world, (quote) => { quote.price_per_block = String(BigInt(quote.price_per_block) * 2n); });
  const { seen, done } = await start(world, "2 cats");
  await done;
  assert.match(String(seen.last!.error), /price shown/);
  assert.deepEqual(world.sent, []);
});

test("a provider that never gives a price is left after 30 seconds", async () => {
  const world = new World();
  let asked = false;
  world.onResponse = (path, response) => {
    asked ||= path === "/quotes";
    return path === "/quotes" ? never : response;
  };
  holdTimers(world);
  const { seen, done } = await start(world, "2 cats");
  await until(world, () => asked);
  mock.timers.tick(29_999);
  await world.settle();
  assert.equal(seen.over, false);
  mock.timers.tick(1);
  await done;
  assert.match(String(seen.last!.error), /did not answer in time/);
  assert.deepEqual(world.sent, []);
});

test("a provider that takes the question and says nothing is left too", async () => {
  const world = new World();
  let asked = false;
  world.onResponse = (path, response) => {
    if (!/^\/answers\/\w+$/.test(path)) return response;
    asked = true;
    return never;
  };
  holdTimers(world);
  const channels: OpenChannel[] = [];
  const { seen, done } = await start(world, "2 cats", channels);
  await until(world, () => asked);
  mock.timers.tick(30_000);
  await done;
  assert.match(String(seen.last!.error), /did not answer in time/);
  assert.equal(seen.last!.signed, 0);
  assert.equal(channels[0]!.busy, false);
});

test("an answer that goes quiet between blocks ends, and what was paid stays", async () => {
  const world = new World();
  // The server writes one block ahead, so the buyer gets two.
  world.writing = (block) => (block === 4 ? never : undefined);
  holdTimers(world);
  const { seen, done } = await start(world, "4 cats");
  await until(world, () => seen.last?.opened === 2);
  assert.equal(seen.last!.opened, 2);
  mock.timers.tick(60_000);
  await done;
  assert.equal(seen.last!.stage, "failed");
  assert.match(String(seen.last!.error), /did not answer in time/);
  assert.equal(seen.last!.opened, 2);
  assert.equal(seen.last!.signed, 2);
});

test("a key request that hangs becomes a search, and the answer goes on when the key comes", async () => {
  const world = new World();
  let hung = 0;
  world.onResponse = (path, response) => (path.endsWith("/vouchers") && hung++ === 0 ? never : response);
  holdTimers(world);
  const { seen, done } = await start(world, "2 cats");
  await until(world, () => hung === 1);
  assert.equal(seen.last!.searching, undefined);
  mock.timers.tick(10_000);
  await done;
  assert.equal(seen.last!.stage, "finished", String(seen.last!.error));
  assert.equal(seen.last!.opened, 2);
  assert.equal(seen.last!.searching, false);
});

test("while a key is missing, another question can go on in its own channel", async () => {
  const world = new World();
  const channels: OpenChannel[] = [];
  let kept = "";
  let free = () => {};
  const waiting = new Promise<void>((done) => { free = done; });
  world.onResponse = async (path, response) => {
    if (!path.endsWith("/vouchers")) return response;
    kept ||= path;
    if (path === kept) await waiting;
    return response;
  };
  holdTimers(world);
  const stop = new AbortController();
  const first = await start(world, "4 cats", channels, stop);
  await until(world, () => kept !== "");
  stop.abort();
  const second = await start(world, "2 dogs", channels);
  await second.done;
  assert.equal(second.seen.last!.stage, "finished", String(second.seen.last!.error));
  assert.equal(second.seen.last!.reused, false);
  assert.equal(first.seen.over, false);
  free();
  await first.done;
  assert.equal(first.seen.last!.signed, 1, "nothing after the block at risk was paid");
});
