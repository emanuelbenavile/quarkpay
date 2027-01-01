// Sells and buys services for real on testnet, against a running Worker: one of each kind, a call
// that fails, and the API of somebody else, published and paid through its own contract.
// Start the Worker first, with LOCAL_APIS=yes in server/.dev.vars, `npm run server`.
// It takes about two minutes, most of them waiting for a deadline. With the ids of some services it
// only buys those: npm run testnet:services -- aura-2
import "../proxy/http1.ts";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { setTimeout as sleep } from "node:timers/promises";
import { fromHex } from "../protocol/hex.ts";
import { createPayout } from "../protocol/payout.ts";
import { type Input, readDelivery } from "../protocol/request.ts";
import { buy, type OpenChannel, type Purchase } from "../web/src/buyer.ts";
import type { Service } from "../web/src/catalog.ts";
import type { Provider } from "../web/src/data.ts";
import { call, prove, walletOf } from "../web/src/network.ts";
import { balance, balanceOf, buyUsdc, link, newParty, type Party, trustUsdc, usdc } from "./testnet.ts";

const server = process.env.WORKER_URL ?? "http://localhost:8787";
/** Short channels, so the provider collects soon. */
const SECONDS = 120;

async function ask<T>(path: string, token?: string, body?: object, method = body ? "POST" : "GET"): Promise<{ status: number; answer: T }> {
  const response = await fetch(server + path, { method, headers: { ...(token && { authorization: `Bearer ${token}` }) }, ...(body && { body: JSON.stringify(body) }) });
  return { status: response.status, answer: await response.json() as T };
}
async function sell<T>(path: string, token: string, body: object): Promise<T> {
  const { status, answer } = await ask<T>(path, token, body);
  assert.ok(status < 300, `${path} answered ${status}: ${JSON.stringify(answer)}`);
  return answer;
}

async function buyer(name: string): Promise<Party> {
  const party = await newParty(name);
  await buyUsdc(party);
  return party;
}

/** Calls a service once and says what came, what it cost and how long it took. */
async function pay(party: Party, provider: Provider, service: Service, input: Input, channels: OpenChannel[] = []): Promise<Purchase> {
  let last: Purchase | undefined;
  const started = Date.now();
  await buy({
    wallet: walletOf(party.keys), provider, server, model: service.id, maxBlocks: 1, channelBlocks: 2, seconds: SECONDS, input,
  }, new AbortController().signal, (purchase) => { last = purchase; }, channels);
  const { stage, opened, blocks, error, openTx } = last!;
  const text = blocks.map((block) => block.text ?? "").join("");
  const delivery = text ? readDelivery(text) : undefined;
  console.log([
    `${service.id}: ${stage}, paid ${usdc(BigInt(opened) * last!.price)} USDC, ${Date.now() - started} ms`,
    delivery && `  ${delivery.type}, ${text.length} characters: ${delivery.body.slice(0, 70).replace(/\s+/g, " ")}`,
    error && `  ${error instanceof Error ? error.message : String(error)}`,
    openTx && `  ${link(openTx)}`,
  ].filter(Boolean).join("\n"));
  return last!;
}

const { answer: provider } = await ask<Provider>("/provider");

/** Each service of the provider, with its own example. A call that fails goes first in the same channel. */
async function own(service: Service) {
  const party = await buyer(service.id);
  const channels: OpenChannel[] = [];
  if (service.id === "read-page") {
    const failed = await pay(party, provider, service, { url: "https://example.com/broken" }, channels);
    assert.equal(failed.stage, "failed");
    assert.equal(failed.opened, 0, "nobody pays for a call that fails");
  }
  const input = Object.fromEntries(service.fields.map(({ name, example }) => [name, example]));
  const done = await pay(party, provider, service, input, channels);
  assert.equal(done.stage, "finished", String(done.error));
  assert.equal(done.opened, 1);
}

/** Somebody publishes their own API, and the money of a call reaches their account. */
async function other() {
  const [seller, party] = await Promise.all([newParty("seller"), buyer("buyer of the seller")]);
  await trustUsdc(seller);
  const owner = seller.keys.publicKey();
  const tokens: unknown[] = [];
  let works = true;
  const api = createServer((request, response) => {
    response.setHeader("content-type", "application/json");
    if (request.url === "/.well-known/quarkpay.json") return void response.end(JSON.stringify({ account: owner }));
    tokens.push(request.headers["x-quarkpay-token"]);
    response.end(JSON.stringify(works ? { company: "Acme", source: "registry" } : { error: "no quota" }));
  });
  await new Promise<void>((done) => api.listen(0, "localhost", done));
  const { port } = api.address() as AddressInfo;
  try {
    const { token: session } = await sell<{ token: string }>("/sessions", "", { transaction: await prove(walletOf(seller.keys)) });
    const offer = await sell<{ id: string; token: string }>("/services", session, {
      name: "Company lookup", kind: "data", about: "Finds a company by its tax number.", url: `http://localhost:${port}/company`, method: "GET",
      fields: [{ name: "tax_number", label: "Tax number", example: "900123456" }], price: "1000000", check: { field: "source", value: "registry" },
    });
    await sell(`/services/${offer.id}/test`, session, {});
    const { value, tx } = await call(walletOf(seller.keys), createPayout(fromHex(provider.payout.wasm_hash, 32)!, {
      owner, channel: provider.contract, token: provider.token, fee_to: provider.provider, fee_bps: provider.payout.fee_bps,
    }));
    console.log(`The seller created ${value}\n  ${link(tx)}`);
    await sell(`/services/${offer.id}/publish`, session, { pay_to: value as string });
    const { answer: now } = await ask<Provider>("/provider");
    const service = now.services.find(({ id }) => id === offer.id);
    assert.ok(service, "the service is in the catalogue");
    const channels: OpenChannel[] = [];
    works = false;
    const failed = await pay(party, now, service, { tax_number: "1" }, channels);
    assert.deepEqual([failed.stage, failed.opened], ["failed", 0]);
    works = true;
    const done = await pay(party, now, service, { tax_number: "900123456" }, channels);
    assert.equal(done.stage, "finished", String(done.error));
    assert.ok(tokens.every((one) => one === offer.token), "every call has the token of the service");

    const until = Date.now() + (SECONDS + 30) * 1_000;
    while ((await balance(seller)) === 0n && Date.now() < until) await sleep(3_000);
    assert.equal(await balance(seller), 980_000n, "98% of 0.1 USDC");
    console.log(`The seller got ${usdc(980_000n)} of ${usdc(1_000_000n)} USDC in ${owner}`);
  } finally {
    api.close();
  }
}

const before = await balanceOf(provider.provider);
const only = process.argv.slice(2);
const mine = provider.services.filter(({ id, pay_to }) => !pay_to && (!only.length || only.includes(id)));
const results = await Promise.allSettled([...(only.length ? [] : [other()]), ...mine.map(own)]);
const failed = results.flatMap((result) => (result.status === "rejected" ? [result.reason] : []));
for (const reason of failed) console.error(reason);
console.log(`QuarkPay went from ${usdc(before)} to ${usdc(await balanceOf(provider.provider))} USDC`);
process.exit(failed.length ? 1 : 0);
