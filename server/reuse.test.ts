// One channel for several questions. The server and the buyer here are the real ones.
import assert from "node:assert/strict";
import { test } from "node:test";
import { Keypair } from "@stellar/stellar-sdk";
import { toHex } from "../protocol/hex.ts";
import { contentHash, type Question, signQuestion } from "../protocol/question.ts";
import { signVoucher } from "../protocol/voucher.ts";
import type { OpenChannel, Purchase, Request } from "../web/src/buyer.ts";
import { buy, contractId, findChannel, models, PASSPHRASE, recover, walletOf, World } from "./simulated.ts";

const MODEL = "llama-3.1-8b";
const SECONDS = 900;
const keys = Keypair.random();
const wallet = walletOf(keys);

type Options = Partial<Request> & { stopAt?: number };

/** Buys an answer to `question`, whose number says how many blocks it has. */
async function ask(world: World, channels: OpenChannel[], question: string, { stopAt, ...part }: Options = {}): Promise<Purchase> {
  const stop = new AbortController();
  let last!: Purchase;
  await buy({
    wallet, provider: await world.provider(), model: MODEL, maxBlocks: 8, channelBlocks: 40, seconds: SECONDS,
    messages: [{ role: "user", content: question }], ...part,
  }, stop.signal, (purchase) => {
    last = purchase;
    if (purchase.opened === stopAt) stop.abort();
  }, channels);
  await world.settle();
  return last;
}

const textOf = ({ blocks }: Purchase) => blocks.map(({ text }) => text ?? "").join("");
const answerTo = (question: string, blocks: number) =>
  Array.from({ length: blocks }, (_, index) => `[${question}: ${index + 1}]`).join("");
const transactions = (world: World) => world.sent.map(({ name }) => name);

/** Talks to the server without the buyer's code, as an attacker would. */
async function rawChannel(world: World, blocks = 40) {
  const session = Keypair.random();
  const provider = await world.provider();
  const post = async (path: string, body: object) => {
    const response = await world.fetch(path, { method: "POST", body: JSON.stringify(body) });
    return { status: response.status, response };
  };
  const { response } = await post("/quotes", { model: MODEL, max_blocks: blocks, seconds: SECONDS });
  const { quote, anchor } = (await response.json()) as { quote: OpenChannel["quote"]; anchor: string };
  const channel = world.open({
    buyer: wallet.address, provider: provider.provider, token: provider.token, session_key: session.rawPublicKey(),
    anchor: Buffer.from(anchor, "hex"), price_per_block: BigInt(quote.price_per_block), max_blocks: blocks, deadline: BigInt(quote.deadline),
  });
  const sign = (question: Omit<Question, "content">, text: string, by = session, id = channel) =>
    signQuestion(by, PASSPHRASE, contractId, id, { ...question, content: contentHash(MODEL, [{ role: "user", content: text }], 0.6) });
  const order = (number: number, first: number, text: string, change: object = {}) => ({
    quote, channel: toHex(channel), number, first_block: first, max_blocks: 8, messages: [{ role: "user", content: text }],
    signature: toHex(sign({ number, first, blocks: 8 }, text)), ...change,
  });
  const send = async (body: object) => {
    const { status, response } = await post(`/answers/${anchor}`, body);
    const refusal = status === 200 ? undefined : ((await response.json()) as { error: string; unpaid?: { block: number; sealed: string } });
    const reader = status === 200 ? response.body!.getReader() : undefined;
    const next = async () => JSON.parse(new TextDecoder().decode((await reader!.read()).value));
    return { status, ...refusal, next };
  };
  const pay = async (block: number, last = false) => {
    const signature = toHex(signVoucher(session, PASSPHRASE, contractId, channel, block));
    const { status, response } = await post(`/answers/${anchor}/vouchers`, { blocks: block, signature, last });
    return { status, ...((await response.json()) as { key?: string; error?: string }) };
  };
  return { session, anchor, channel, sign, order, send, pay };
}

test("five questions use one deposit, one claim and one recovery", async () => {
  const world = new World();
  const channels: OpenChannel[] = [];
  const answers: Purchase[] = [];
  for (const [index, question] of ["8 one", "3 two", "8 three", "1 four", "2 five"].entries()) {
    const answer = await ask(world, channels, question, index === 2 ? { stopAt: 3 } : {});
    assert.equal(answer.stage, "finished", String(answer.error));
    assert.equal(answer.reused, index > 0);
    answers.push(answer);
  }
  assert.deepEqual(answers.map(textOf).filter((_, index) => index !== 2), [
    answerTo("8 one", 8), answerTo("3 two", 3), answerTo("1 four", 1), answerTo("2 five", 2),
  ]);
  assert.deepEqual(transactions(world), ["open"], "nothing is collected while the buyer is still asking");
  const { quote, id, opened } = channels[0]!;
  await world.advance(SECONDS * 1_000);
  await recover(wallet, contractId, toHex(id));
  // 8 + 3 + 3 of the stopped one + the one that was already on its way + 1 + 2.
  assert.equal(opened, 18);
  assert.deepEqual(world.sent, [
    { name: "open", blocks: 40 }, { name: "claim", blocks: 18 }, { name: "recover", back: 22n * BigInt(quote.price_per_block) },
  ]);
});

// 1. Blocks written and not paid.

test("a block is sent only when the one before it is paid", async () => {
  const world = new World();
  const { anchor, order, send, pay } = await rawChannel(world);
  const { next } = await send(order(1, 1, "8 blocks"));
  assert.equal((await next()).block, 1);
  await world.settle();
  assert.deepEqual(world.storedIn(anchor).filter((name) => name.startsWith("block:")), ["block:0001"]);
  assert.equal((await pay(3)).error, "that block is not written yet");
  assert.equal((await pay(1)).status, 200);
  assert.equal((await next()).block, 2);
});

test("after a stopped answer the buyer pays for one block more and never for eight", async () => {
  const world = new World();
  const channels: OpenChannel[] = [];
  const stopped = await ask(world, channels, "8 cats", { stopAt: 3 });
  assert.equal(stopped.stopped, true);
  assert.equal(stopped.signed, 3);
  const next = await ask(world, channels, "2 dogs");
  assert.equal(textOf(next), answerTo("2 dogs", 2));
  assert.equal(next.carried, "[8 cats: 4]", "the block that was paid for is also opened");
  assert.equal(next.signed, 3);
  assert.equal(channels[0]!.opened, 6);
});

test("no block number ever has two texts, so no key opens two", async () => {
  const world = new World();
  const channels: OpenChannel[] = [];
  for (const [index, question] of ["8 a", "5 b", "8 c", "1 d", "4 e"].entries()) {
    await ask(world, channels, question, index % 2 ? {} : { stopAt: 2 });
  }
  assert.equal(world.sealed.size, channels[0]!.opened + (channels[0]!.unpaid ? 1 : 0));
  for (const [block, texts] of world.sealed) assert.equal(texts.size, 1, `block ${block}`);
});

test("a block that got lost comes again before the next question", async () => {
  const world = new World();
  const channels: OpenChannel[] = [];
  await ask(world, channels, "8 cats", { stopAt: 2 });
  delete channels[0]!.unpaid;
  const next = await ask(world, channels, "2 dogs");
  assert.equal(textOf(next), answerTo("2 dogs", 2));
  assert.equal(next.carried, "[8 cats: 3]");
});

test("the buyer does not pay for a gap larger than one block", async () => {
  const world = new World();
  const channels: OpenChannel[] = [];
  await ask(world, channels, "2 cats");
  world.onResponse = (path, response) => /\/answers\/[0-9a-f]+$/.test(path) && channels[0]?.opened === 2
    ? Response.json({ error: "the last block is not paid", unpaid: { block: 9, sealed: "00" } }, { status: 409 }) : response;
  const next = await ask(world, channels, "2 dogs");
  assert.equal(next.reused, false, "it leaves that channel");
  assert.equal(next.signed, 2);
  assert.equal(textOf(next), answerTo("2 dogs", 2));
});

// 2. Every question comes from whoever holds the session key.

test("only the session key can ask, and each signature is good for one question", async () => {
  const world = new World();
  const { order, sign, send, pay, session, channel } = await rawChannel(world);
  const text = "1 block";
  const question = { number: 1, first: 1, blocks: 8 };
  const notSigned = { status: 422, error: "the question is not signed by the buyer" };
  const refused = async (body: object) => {
    const { status, error } = await send(body);
    assert.deepEqual({ status, error }, notSigned);
  };
  await refused(order(1, 1, text, { signature: toHex(sign(question, text, Keypair.random())) }));
  await refused(order(1, 1, text, { signature: toHex(sign(question, text, session, new Uint8Array(32).fill(9))) }));
  await refused(order(1, 1, text, { signature: toHex(signVoucher(session, PASSPHRASE, contractId, channel, 1)) }));
  await refused(order(1, 1, text, { messages: [{ role: "user", content: "1 other" }] }));
  await refused(order(1, 1, text, { temperature: 1 }));
  await refused(order(1, 1, text, { max_blocks: 9 }));
  await refused(order(1, 1, text, { number: 2 }));
  assert.equal(world.asked.length, 0, "the model never ran");

  const first = order(1, 1, text);
  assert.equal((await send(first)).status, 200);
  await world.settle();
  assert.equal((await pay(1)).status, 200);
  assert.equal((await send(order(2, 2, text))).status, 200);
  await world.settle();
  const { status, error } = await send(first);
  assert.deepEqual({ status, error }, { status: 409, error: "that question is old" });
  assert.equal(world.asked.length, 2);
});

test("a signed question does not pay for anything", async () => {
  const world = new World();
  const { anchor, order, send } = await rawChannel(world);
  const body = order(1, 1, "2 blocks");
  await send(body);
  await world.settle();
  const response = await world.fetch(`/answers/${anchor}/vouchers`, {
    method: "POST", body: JSON.stringify({ blocks: 1, signature: body.signature }),
  });
  assert.equal(response.status, 422);
});

// 3. One question at a time, retries and restarts.

test("asking for the same number again gives the same answer and does not run the model", async () => {
  const world = new World();
  const { order, send, pay } = await rawChannel(world);
  const one = await (await send(order(1, 1, "2 blocks"))).next();
  const again = await send(order(1, 1, "2 blocks"));
  assert.deepEqual(await again.next(), one);
  assert.equal(world.asked.length, 1);
  const { status, error } = await send(order(1, 1, "2 others"));
  assert.deepEqual({ status, error }, { status: 409, error: "that number has another question" });
  const keysGiven = [await pay(1), await pay(1)];
  assert.equal(keysGiven[0]!.key, keysGiven[1]!.key);
  await world.advance(200_000);
  assert.deepEqual(world.sent.filter(({ name }) => name === "claim"), [{ name: "claim", blocks: 1 }]);
});

test("a new question ends the one before it", async () => {
  const world = new World();
  world.writing = (block) => block === 3 ? new Promise(() => {}) : undefined;
  const { order, send, pay } = await rawChannel(world);
  const first = await send(order(1, 1, "3 slow"));
  await first.next();
  await pay(1);
  world.writing = () => {};
  const second = await send(order(2, 2, "1 fast"));
  assert.equal((await second.next()).block, 2);
  assert.equal((await first.next()).end.error, "another question took its place");
});

test("two answers at once never share a channel", async () => {
  const world = new World();
  const channels: OpenChannel[] = [];
  const answers = await Promise.all([ask(world, channels, "3 one"), ask(world, channels, "3 two")]);
  assert.deepEqual(answers.map(textOf), [answerTo("3 one", 3), answerTo("3 two", 3)]);
  assert.deepEqual(transactions(world), ["open", "open"]);
  const more = await Promise.all([1, 2, 3].map((one) => ask(world, channels, `2 more ${one}`)));
  assert.deepEqual(more.map(textOf), [1, 2, 3].map((one) => answerTo(`2 more ${one}`, 2)));
  assert.deepEqual(more.map(({ reused }) => reused), [true, true, false]);
});

test("a cut connection keeps the channel busy until the payment on its way ends", async () => {
  const world = new World();
  const channels: OpenChannel[] = [];
  let letPay = () => {};
  const paid = new Promise<void>((resolve) => { letPay = resolve; });
  world.onResponse = async (path, response) => {
    if (path.endsWith("/vouchers")) await paid;
    if (!/\/answers\/[0-9a-f]+$/.test(path)) return response;
    const reader = response.body!.getReader();
    let chunks = 0;
    return new Response(new ReadableStream({
      async pull(controller) {
        if (chunks++) return controller.error(new Error("connection lost"));
        controller.enqueue((await reader.read()).value);
      },
    }, { highWaterMark: 0 }));
  };
  const cut = ask(world, channels, "3 cats");
  while (!channels[0]?.signed) await world.settle();
  await world.settle();
  assert.equal(channels[0]!.busy, true);
  letPay();
  assert.equal((await cut).stage, "failed");
  assert.equal(channels[0]!.busy, false);
  world.onResponse = (_, response) => response;
  const next = await ask(world, channels, "2 dogs");
  assert.equal(next.reused, true);
  assert.equal(textOf(next), answerTo("2 dogs", 2));
});

test("a restart keeps what was paid and sent, and the channel goes on", async () => {
  const world = new World();
  const { order, send, pay } = await rawChannel(world);
  const first = await send(order(1, 1, "4 cats"));
  await first.next();
  await pay(1);
  const sent = await first.next();
  world.restart();
  const again = await send(order(1, 1, "4 cats"));
  assert.equal((await again.next()).block, 1);
  assert.deepEqual(await again.next(), sent);
  assert.deepEqual(await again.next(), { end: { blocks: 2, error: "the answer was interrupted" } });
  assert.equal(world.asked.length, 1);
  const refusal = await send(order(2, 2, "1 dog"));
  assert.deepEqual(refusal.unpaid, sent, "the block that was sent is still for sale");
  assert.equal((await pay(2, true)).status, 200);
  const second = await send(order(2, 3, "1 dog"));
  assert.equal((await second.next()).block, 3);
  await pay(3);
  world.restart();
  await world.advance(SECONDS * 1_000 - 1);
  assert.deepEqual(world.sent.at(-1), { name: "claim", blocks: 3 });
});

// 4. When the provider collects.

test("it collects after two minutes without payments, and only what is new", async () => {
  const world = new World();
  const channels: OpenChannel[] = [];
  await ask(world, channels, "3 one");
  await world.advance(100_000);
  await ask(world, channels, "2 two");
  await world.advance(119_000);
  assert.deepEqual(transactions(world), ["open"]);
  await world.advance(2_000);
  assert.deepEqual(world.sent.at(-1), { name: "claim", blocks: 5 });
  const third = await ask(world, channels, "4 three");
  assert.equal(third.reused, true, "a claim does not close the channel");
  await world.advance(121_000);
  assert.deepEqual(world.sent.slice(1), [{ name: "claim", blocks: 5 }, { name: "claim", blocks: 9 }]);
});

test("it collects a minute before the deadline, also when the buyer never comes back", async () => {
  const world = new World();
  const channels: OpenChannel[] = [];
  await ask(world, channels, "1 one");
  await world.advance(SECONDS * 1_000 - 125_000);
  assert.equal(transactions(world).filter((name) => name === "claim").length, 1);
  await ask(world, channels, "2 two");
  assert.equal(channels[0]!.opened, 3);
  await world.advance(64_000);
  assert.equal(transactions(world).filter((name) => name === "claim").length, 1);
  await world.advance(2_000);
  assert.deepEqual(world.sent.at(-1), { name: "claim", blocks: 3 });
});

test("a claim that fails is tried again, and everything is deleted at the deadline", async () => {
  const world = new World();
  const { anchor, order, send, pay } = await rawChannel(world);
  await (await send(order(1, 1, "1 block"))).next();
  await pay(1);
  world.failingClaims = 3;
  await world.advance(SECONDS * 1_000 - 1);
  assert.deepEqual(world.sent.at(-1), { name: "claim", blocks: 1 });
  await world.advance(1_000);
  assert.deepEqual(world.storedIn(anchor), []);
});

test("nothing is written or sold in the last minute", async () => {
  const world = new World();
  const { order, send, pay } = await rawChannel(world);
  await (await send(order(1, 1, "2 blocks"))).next();
  await world.advance(SECONDS * 1_000 - 59_000);
  assert.equal((await pay(1)).error, "too close to the deadline");
  assert.equal((await send(order(2, 2, "1 more"))).error, "too close to the deadline");
});

// 5. When the channel is not good for the next question.

const another: Record<string, (world: World, channels: OpenChannel[]) => Promise<Options>> = {
  "another model": async () => ({ model: "granite-4-micro" }),
  "another price": async () => { models[0]!.price_per_block = "200000"; return {}; },
  "too few blocks left": async (_, channels) => ({ maxBlocks: channels[0]!.quote.max_blocks - channels[0]!.opened + 1 }),
  "little time left": async (world) => { await world.advance((SECONDS - 119) * 1_000); return {}; },
};

for (const [name, change] of Object.entries(another)) {
  test(`${name}: another channel opens and the first deposit is not lost`, async () => {
    const world = new World();
    const channels: OpenChannel[] = [];
    await ask(world, channels, "3 one", { channelBlocks: 12 });
    const first = channels[0]!;
    const options = await change(world, channels);
    const next = await ask(world, channels, "2 two", { channelBlocks: 12, ...options });
    models[0]!.price_per_block = first.quote.price_per_block;
    assert.equal(next.stage, "finished", String(next.error));
    assert.equal(next.reused, false);
    assert.equal(textOf(next), answerTo("2 two", 2));
    await world.advance(SECONDS * 1_000);
    await recover(wallet, contractId, toHex(first.id));
    assert.deepEqual(world.sent.at(-1), { name: "recover", back: 9n * 100_000n });
    assert.equal(world.sent.filter(({ name, blocks }) => name === "claim" && blocks === 3).length, 1);
  });
}

test("a channel that the server refuses is left for a new one", async () => {
  const world = new World();
  const channels: OpenChannel[] = [];
  await ask(world, channels, "1 one");
  channels[0]!.session = Keypair.random();
  const next = await ask(world, channels, "1 two");
  assert.equal(next.reused, false);
  assert.equal(channels.length, 1);
});

// 6. Limits.

test("an answer has up to 20 blocks and a channel up to 100", async () => {
  const world = new World();
  const quote = async (max_blocks: number) =>
    (await world.fetch("/quotes", { method: "POST", body: JSON.stringify({ model: MODEL, max_blocks }) })).status;
  assert.equal(await quote(100), 201);
  assert.equal(await quote(101), 400);
  const { order, send } = await rawChannel(world, 100);
  assert.equal((await send(order(1, 1, "1 block", { max_blocks: 21 }))).status, 400);
  const small = await rawChannel(world, 7);
  assert.equal((await small.send(small.order(1, 1, "1 block"))).error, "the channel does not have that many blocks left");
});

test("the budget also counts the block of the answer before", async () => {
  const world = new World();
  const channels: OpenChannel[] = [];
  await ask(world, channels, "8 cats", { stopAt: 1 });
  const next = await ask(world, channels, "8 dogs", { budget: 3 });
  assert.equal(next.signed, 3);
  assert.equal(textOf(next), answerTo("8 dogs", 2));
  assert.equal(world.asked.at(-1)!.max_tokens, 200, "the model is not asked for more than what will be paid");
});

test("without free quota there is no new deposit", async () => {
  const world = new World();
  const channels: OpenChannel[] = [];
  world.writing = () => { throw new Error("3036: daily free allocation"); };
  assert.match(String((await ask(world, channels, "2 one")).error), /free quota/);
  assert.match(String((await ask(world, [], "2 two")).error), /free quota/);
  assert.deepEqual(transactions(world), ["open"]);
});

// 7. The deposit.

test("the deposit is asked for once and what is left comes back at the deadline", async () => {
  const world = new World();
  const channels: OpenChannel[] = [];
  const deposits: bigint[] = [];
  const prepare = async (deposit: bigint) => void deposits.push(deposit);
  await ask(world, channels, "2 one", { prepare });
  const last = await ask(world, channels, "3 two", { prepare });
  assert.deepEqual(deposits, [4_000_000n]);
  assert.equal(last.channelBlocks! - last.channelOpened!, 35);
  assert.equal(last.deadline, world.now / 1_000 + SECONDS);
  assert.throws(() => world.recover(channels[0]!.id), { code: 9 });
  await world.advance(SECONDS * 1_000);
  assert.equal((await recover(wallet, contractId, last.channel!)).value, 35n * 100_000n);
  assert.equal(findChannel(channels, { wallet, provider: await world.provider(), model: MODEL, maxBlocks: 1 }), undefined);
});

// 8. Privacy.

test("the server never stores or prints a question", async () => {
  const world = new World();
  const channels: OpenChannel[] = [];
  const secret = "3 blocks about my secret";
  world.writing = (block) => {
    if (block === 2) assert.equal(world.stored().includes("secret"), false);
  };
  await ask(world, channels, secret);
  await ask(world, channels, secret, { stopAt: 1 });
  world.restart();
  await world.advance(200_000);
  assert.ok(world.asked[0]!.messages[0]!.content.includes("secret"), "only the model gets it");
  assert.equal(world.stored().includes("secret"), false);
  assert.equal(world.printed.join().includes("secret"), false);
});
