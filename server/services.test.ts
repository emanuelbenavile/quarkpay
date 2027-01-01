// Services are sold by the call: one call is one block, and a failed one costs nothing.
import assert from "node:assert/strict";
import { test } from "node:test";
import { Keypair, StrKey } from "@stellar/stellar-sdk";
import { readDelivery } from "../protocol/request.ts";
import type { OpenChannel, Purchase, Request } from "../web/src/buyer.ts";
import { buy, walletOf, World } from "./simulated.ts";
import { visitor } from "./visitor.ts";

const wallet = walletOf(Keypair.random());
const PAGE = { url: "https://example.com/" };
const page = (text = "Hello") => new Response(`<title>Page</title><body><p>${text}</p></body>`, { headers: { "content-type": "text/html; charset=utf-8" } });

async function call(
  world: World, channels: OpenChannel[], model: string, input: Record<string, string>, part: Partial<Request> = {},
): Promise<Purchase> {
  let last!: Purchase;
  await buy({ wallet, provider: await world.provider(), model, maxBlocks: 1, channelBlocks: 40, seconds: 900, input, ...part },
    new AbortController().signal, (purchase) => { last = purchase; }, channels);
  await world.settle();
  return last;
}
const delivered = ({ blocks }: Purchase) => readDelivery(blocks[0]?.text ?? "");
const errorOf = ({ error }: Purchase) => (error as Error | undefined)?.message;
const claims = (world: World) => world.sent.filter(({ name }) => name === "claim");

test("one call is one block, and its channel takes the next call", async () => {
  const world = new World();
  world.outside = () => page();
  const channels: OpenChannel[] = [];
  const first = await call(world, channels, "read-page", PAGE);
  assert.equal(first.stage, "finished");
  assert.deepEqual(delivered(first), { type: "text/plain", body: "Page\nHello" });
  const second = await call(world, channels, "read-page", PAGE);
  assert.deepEqual([second.reused, second.opened, second.channelOpened], [true, 1, 2]);
  assert.equal(world.sold[first.channel!], "read-page");
  await world.advance(150_000);
  assert.deepEqual(claims(world), [{ name: "claim", blocks: 2 }]);
});

test("an image, a translation and a voice arrive with their type", async () => {
  const world = new World();
  const image = delivered(await call(world, [], "flux-1-schnell", { prompt: "a harbor" }))!;
  assert.deepEqual([image.type, Buffer.from(image.body, "base64").toString()], ["image/jpeg", "image of a harbor"]);
  const text = delivered(await call(world, [], "m2m100", { text: "Hello", from: "english", to: "spanish" }));
  assert.deepEqual(text, { type: "text/plain", body: "Hello in spanish" });
  const voice = delivered(await call(world, [], "aura-2", { text: "Hello", language: "english" }))!;
  assert.deepEqual([voice.type, Buffer.from(voice.body, "base64").toString()], ["audio/mpeg", "ID3 voice of Hello"]);
});

test("20 calls of which 5 fail are 15 payments, in one deposit", async () => {
  const world = new World();
  let calls = 0;
  world.outside = () => (++calls % 4 === 0 ? new Response("broken", { status: 503 }) : page(`number ${calls}`));
  const channels: OpenChannel[] = [];
  const results: Purchase[] = [];
  for (let one = 0; one < 20; one++) results.push(await call(world, channels, "read-page", PAGE));
  const failed = results.filter(({ stage }) => stage === "failed");
  assert.equal(failed.length, 5);
  for (const purchase of failed) {
    assert.equal(errorOf(purchase), "The page answered 503");
    assert.deepEqual([purchase.blocks.length, purchase.signed, purchase.opened], [0, 0, 0]);
  }
  assert.equal(world.called.length, 20, "no call is repeated");
  await world.advance(150_000);
  assert.deepEqual(world.sent, [{ name: "open", blocks: 40 }, { name: "claim", blocks: 15 }]);
});

test("a lost connection asks again without calling the service twice", async () => {
  const world = new World();
  world.outside = () => page();
  let lost = 0;
  world.onResponse = (path, response) => {
    if (/^\/answers\/\w+$/.test(path) && lost++ === 0) throw new TypeError("connection lost");
    return response;
  };
  const purchase = await call(world, [], "read-page", PAGE);
  assert.deepEqual([purchase.stage, lost, world.called.length], ["finished", 2, 1]);
});

test("what cannot be sold is refused before it is called", async () => {
  const world = new World();
  const refused: [string, Record<string, string>, string][] = [
    ["read-page", { url: "x", other: "y" }, "the service takes other fields or values"],
    ["read-page", { link: "https://example.com/" }, "the service takes other fields or values"],
    ["m2m100", { text: "Hello", from: "english", to: "klingon" }, "the service takes other fields or values"],
    ["llama-3.1-8b", { url: "https://example.com/" }, "this service is not sold anymore"],
  ];
  for (const [model, input, message] of refused) assert.equal(errorOf(await call(world, [], model, input)), message);
  const chat = { input: undefined, messages: [{ role: "user" as const, content: "3 blocks" }] };
  assert.equal(errorOf(await call(world, [], "read-page", {}, chat)), "a service takes fields, not messages");
  assert.deepEqual([world.called, world.asked, claims(world)], [[], [], []]);
});

test("the page reader only goes to public addresses, also when it is sent there", async () => {
  const world = new World();
  for (const url of ["http://example.com/", "https://localhost/", "https://127.0.0.1/", "https://[::1]/", "https://a.internal/", "https://me:pw@example.com/"]) {
    assert.equal(errorOf(await call(world, [], "read-page", { url })), "That is not a public https link");
  }
  assert.deepEqual(world.called, []);
  world.outside = () => new Response(null, { status: 302, headers: { location: "http://169.254.169.254/" } });
  assert.equal(errorOf(await call(world, [], "read-page", PAGE)), "The page sent us to another address");
  assert.equal(world.called.length, 1);
});

/** A provider with an API that answers, a domain that names their account and a payout contract. */
async function seller(world: World, keys = Keypair.random()) {
  const send = await visitor(world, keys);
  const payout = StrKey.encodeContract(Keypair.random().rawPublicKey());
  world.payouts.set(payout, keys.publicKey());
  const api = { proof: keys.publicKey(), answer: () => Response.json({ result: { source: "anthropic", text: "Hi" } }), seen: [] as globalThis.Request[] };
  world.outside = (request) => {
    if (new URL(request.url).pathname === "/.well-known/quarkpay.json") return Response.json({ account: api.proof });
    api.seen.push(request);
    return api.answer();
  };
  const listing = {
    name: "Claude by StellarMind", kind: "text", about: "Answers a question.", url: "https://api.seller.com/ask", method: "POST", price: "50000",
    fields: [{ name: "question", label: "Question", example: "What is Stellar?" }], check: { field: "result.source", value: "anthropic" },
  };
  const publish = async () => {
    const { body: { id } } = await send("POST", "/services", listing);
    assert.equal((await send("POST", `/services/${id}/test`)).status, 200);
    assert.equal((await send("POST", `/services/${id}/publish`, { pay_to: payout })).status, 200);
    return id as string;
  };
  return { send, payout, api, listing, publish };
}

test("a service of somebody else is paid to their own contract, and only when it delivers", async () => {
  const world = new World();
  const { api, payout, publish } = await seller(world);
  const id = await publish();
  const offer = (await world.provider()).services.find((one) => one.id === id)!;
  assert.deepEqual([offer.by, offer.pay_to, offer.price_per_block], ["api.seller.com", payout, "50000"]);
  assert.ok(!JSON.stringify(await world.provider()).includes("/ask"), "its address is not public");

  const channels: OpenChannel[] = [];
  const good = await call(world, channels, id, { question: "Hello?" });
  assert.deepEqual(JSON.parse(delivered(good)!.body), { result: { source: "anthropic", text: "Hi" } });
  assert.deepEqual(await api.seen.at(-1)!.json(), { question: "Hello?" });
  assert.match(api.seen.at(-1)!.headers.get("x-quarkpay-token")!, /^[0-9a-f]{48}$/);
  // It answers 200, as many APIs do, without what the buyer pays for.
  api.answer = () => Response.json({ result: { source: "fallback", text: "Sorry" } });
  const bad = await call(world, channels, id, { question: "Hello?" });
  assert.deepEqual([errorOf(bad), bad.signed], ["The API answered without what it sells", 0]);
  await world.advance(150_000);
  assert.deepEqual(claims(world), [{ name: "claim", blocks: 1, to: payout }]);
});

test("nothing is published without the domain, a good answer and a payout contract of its owner", async () => {
  const world = new World();
  const { send, payout, api, listing } = await seller(world);
  const { body: { id } } = await send("POST", "/services", listing);
  const onSale = async () => (await world.provider()).services.some((one) => one.id === id);
  const publish = (pay_to: string) => send("POST", `/services/${id}/publish`, { pay_to });
  assert.deepEqual((await publish(payout)).body, { error: "test the service first" });

  const mine = api.proof;
  api.proof = Keypair.random().publicKey();
  assert.match((await send("POST", `/services/${id}/test`)).body.error, /well-known\/quarkpay\.json has to answer/);
  assert.equal(api.seen.length, 0, "nothing is called in a domain that is not theirs");
  api.proof = mine;
  api.answer = () => new Response("down", { status: 500 });
  assert.deepEqual((await send("POST", `/services/${id}/test`)).body, { error: "The API answered 500" });
  api.answer = () => Response.json({ result: { source: "anthropic" } });
  assert.equal((await send("POST", `/services/${id}/test`)).status, 200);

  const other = StrKey.encodeContract(Keypair.random().rawPublicKey());
  world.payouts.set(other, Keypair.random().publicKey());
  assert.deepEqual((await publish(other)).body, { error: "that is not a payout contract of QuarkPay" });
  assert.equal(await onSale(), false);
  assert.equal((await publish(payout)).status, 200);
  assert.equal(await onSale(), true);

  const stranger = await visitor(world);
  assert.deepEqual((await stranger("GET", "/services")).body, { services: [] });
  assert.equal((await stranger("DELETE", `/services/${id}`)).status, 404);
  assert.equal((await stranger("PUT", `/services/${id}`, listing)).status, 404);
  assert.equal((await send("PUT", `/services/${id}`, { ...listing, price: "60000" })).status, 200);
  assert.equal(await onSale(), false, "a change has to be tested again");
});

test("a service that is removed or hidden takes no more calls, and its channels are still collected", async () => {
  for (const take of ["remove", "hide"]) {
    const world = new World();
    const { send, payout, publish } = await seller(world);
    const id = await publish();
    const channels: OpenChannel[] = [];
    const provider = await world.provider();
    assert.equal((await call(world, channels, id, { question: "Hello?" })).stage, "finished");
    if (take === "hide") world.hide(id);
    else assert.equal((await send("DELETE", `/services/${id}`)).status, 200);
    assert.ok(!(await world.provider()).services.some((one) => one.id === id));
    const late = await call(world, channels, id, { question: "Hello?" }, { provider });
    assert.deepEqual([late.stage, late.signed], ["failed", 0]);
    await world.advance(150_000);
    assert.deepEqual(claims(world), [{ name: "claim", blocks: 1, to: payout }]);
  }
});

test("a listing that is not clear is refused with a reason", async () => {
  const world = new World();
  const { send, listing } = await seller(world);
  const refused: [object, RegExp][] = [
    [{ name: "" }, /name/], [{ about: "" }, /description/], [{ kind: "video" }, /kind/], [{ url: "http://api.seller.com/" }, /https/],
    [{ url: "https://10.0.0.1/" }, /https/], [{ method: "PUT" }, /GET or POST/], [{ price: "999" }, /price/], [{ price: "10000001" }, /price/],
    [{ price: 50_000 }, /price/], [{ fields: [] }, /fields/], [{ fields: [{ name: "a b", example: "x" }] }, /letters/],
    [{ fields: [{ name: "a", example: "x" }, { name: "a", example: "y" }] }, /twice/], [{ fields: [{ name: "a" }] }, /example/],
    [{ check: { field: "a..b" } }, /check/],
  ];
  for (const [change, reason] of refused) {
    const { status, body } = await send("POST", "/services", { ...listing, ...change });
    assert.equal(status, 400, JSON.stringify(change));
    assert.match(body.error, reason);
  }
  for (let one = 0; one < 10; one++) assert.equal((await send("POST", "/services", listing)).status, 201);
  assert.equal((await send("POST", "/services", listing)).status, 409);
});
