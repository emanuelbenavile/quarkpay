#!/usr/bin/env node
/**
 * An OpenAI-compatible endpoint on the buyer's own machine. Any app that takes a
 * base URL can use it: it opens a channel for several questions, checks every key, signs a voucher per
 * block and hands the app plain text. It also calls the other services, and one that fails costs nothing.
 * The key that signs never leaves this machine.
 */
import "./http1.ts";
import { randomUUID } from "node:crypto";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { parseArgs } from "node:util";
import testnet from "../deployments/testnet.json" with { type: "json" };
import { type Input, readDelivery } from "../protocol/request.ts";
import { buy, type OpenChannel, type Purchase, Refused } from "../web/src/buyer.ts";
import { productOf, serviceOf } from "../web/src/catalog.ts";
import type { Provider } from "../web/src/data.ts";
import { explain, Rejected } from "../web/src/errors.ts";
import { PASSPHRASE, USDC } from "../web/src/network.ts";
import { Account } from "./account.ts";
import { Answer, Answers } from "./answers.ts";
import { Budget, toUnits, usdc } from "./budget.ts";
import { bytesOf, listed, readCall } from "./call.ts";
import { type Ask, ChatError, finishReason, readAsk } from "./chat.ts";
import { Prices } from "./prices.ts";

const HELP = `npx quarkpay [options], or npm run proxy -- [options] inside the repository

  --cap <usdc>        The most this run can spend. Default: 1
  --max-price <usdc>  The most to pay per block or call. Without it, the program only tells you when a price goes up
  --port <number>     Default: 4020
  --model <id>        Answer every request with this model, whatever the app asks for
  --project <id>      Pay from an account of its own for this project of the console, which shows its payments
  --server <url>      The provider. Default: https://quarkpay.emanuel-benavides.workers.dev`;

/** How long a channel takes questions. What is left in it comes back after that. */
const SECONDS = 900;
/** Blocks in the deposit of a channel, unless the cap leaves room for less. */
const CHANNEL_BLOCKS = 40;
/** And in the one of a service, where each block is a call. */
const CHANNEL_CALLS = 5;
/** How long the app waits for a key that the provider did not give. */
const KEY_WAIT_MS = 30_000;
const MAX_BODY = 1_000_000;

function fail(text: string): never {
  console.error(text);
  process.exit(1);
}

function readOptions() {
  try {
    return parseArgs({
      options: {
        cap: { type: "string", default: "1" },
        "max-price": { type: "string" },
        port: { type: "string", default: "4020" },
        model: { type: "string" },
        project: { type: "string" },
        server: { type: "string", default: "https://quarkpay.emanuel-benavides.workers.dev" },
        help: { type: "boolean", default: false },
      },
    }).values;
  } catch (error) {
    return fail(`${(error as Error).message}\n\n${HELP}`);
  }
}

const options = readOptions();
if (options.help) {
  console.log(HELP);
  process.exit();
}
const cap = toUnits(options.cap) ?? fail("--cap has to be an amount of USDC, like 0.5");
const maxPrice = options["max-price"] === undefined
  ? undefined
  : toUnits(options["max-price"]) ?? fail("--max-price has to be an amount of USDC, like 0.01");
const port = Number(options.port);
if (!Number.isInteger(port) || port < 1 || port > 65_535) fail("--port has to be a number from 1 to 65535");
if (options.project !== undefined && !/^[0-9a-f]{16}$/.test(options.project)) fail("--project has to be the id that the console gives you");
if (!URL.canParse(options.server)) fail("--server has to be a URL");
const server = options.server.replace(/\/+$/, "");

/** The contract that this code was tested with. A deposit never goes to another one. */
const { contract } = testnet;

async function getProvider(): Promise<Provider> {
  let provider: Provider;
  try {
    const response = await fetch(`${server}/provider`, { signal: AbortSignal.timeout(15_000) });
    if (!response.ok) throw new Error(`status ${response.status}`);
    provider = (await response.json()) as Provider;
  } catch {
    throw new ChatError(502, "provider_unreachable", `Could not reach the provider at ${server}. Nothing was paid`);
  }
  if (provider.contract !== contract || provider.token !== USDC.contractId(PASSPHRASE)) {
    throw new ChatError(502, "unknown_contract", "The provider uses a contract or a token that this program does not know. Nothing was paid");
  }
  return provider;
}

const said = (text: string) => console.log(`${new Date().toTimeString().slice(0, 8)}  ${text}`);
const account = Account.open(options.project);
const budget = new Budget(cap);
const prices = new Prices(maxPrice);
/** Channels that can take more questions. A new run starts with none, because their keys are not saved. */
const channels: OpenChannel[] = [];

/** A question to a model, or a call to a service, which is one block. */
type Job = Pick<Ask, "model" | "maxBlocks"> & Partial<Ask> & { input?: Input };

/** What the app is told about an answer, the same every time it asks for it. */
interface Details { id: string; created: number; ask: Job; tokensPerBlock: number; purchase?: Purchase }
const answers = new Answers<Details>();

/** Shows each payment of an answer once, when its key passed the check. */
function teller(price: bigint) {
  let told = 0;
  let carried = false;
  const line = (number: number, more = "") =>
    console.log(`Block ${number}  signed ${usdc(BigInt(number) * price)}  key checked${more}`);
  return ({ blocks, opened, carried: left }: Purchase) => {
    if (left !== undefined && !carried) {
      carried = true;
      if (blocks[0]) line(blocks[0].number - 1, ", left from the answer before");
      else carried = false;
    }
    while (told < opened) line(blocks[told++]!.number);
  };
}

/**
 * Buys an answer and gives its text block by block. It throws if a block does not
 * open, and from then on nothing more is signed.
 */
async function* buyText(provider: Provider, { details, left, wanted }: Pick<Answer<Details>, "details" | "left" | "wanted">): AsyncGenerator<string> {
  const { ask } = details;
  const price = BigInt(productOf(provider, ask.model)!.price_per_block);
  const rise = prices.accept(ask.model, price);
  if (rise) said(rise);
  // One more than the answer: going on after a stopped answer pays for the block that it left.
  const held = budget.hold(ask.maxBlocks + 1, price);
  if (held === 0) {
    throw new ChatError(429, "insufficient_quota", `The spending cap of ${usdc(cap)} is reached. Start the program again with a higher --cap`);
  }

  const stop = new AbortController();
  const leave = () => stop.abort();
  left.addEventListener("abort", leave);
  if (left.aborted) leave();

  const tell = teller(price);
  let last: Purchase | undefined;
  let late: NodeJS.Timeout | undefined;
  let given = 0;
  let wake = () => {};
  let ended = false;
  let failure: unknown;

  const buying = (async () => {
    const request = {
      ...ask, wallet: account.wallet, provider, server, seconds: SECONDS,
      maxBlocks: Math.min(ask.maxBlocks, held), budget: held, channelBlocks: Math.min(ask.input ? CHANNEL_CALLS : CHANNEL_BLOCKS, held + budget.fits(price)),
      prepare: (deposit: bigint) => account.ready(deposit),
      onDeposit: (deposit: { channel: string; deadline: number }) => account.watch({ ...deposit, contract }, said),
      beforePaying: wanted,
    };
    await buy(request, stop.signal, (purchase) => {
      last = details.purchase = purchase;
      tell(purchase);
      if (!purchase.searching) {
        clearTimeout(late);
        late = undefined;
      }
      late ??= purchase.searching ? setTimeout(() => {
        failure ??= new Error(`The provider did not give the key of block ${(purchase.channelOpened ?? 0) + 1}`);
        stop.abort();
        wake();
      }, KEY_WAIT_MS) : undefined;
      wake();
    }, channels);
  })().catch((error: unknown) => { failure ??= error; }).finally(() => {
    // Only now is it certain that nothing more will be signed.
    clearTimeout(late);
    const signed = last?.signed ?? 0;
    budget.settle(held, signed, price);
    if (last?.channel && last.channelOpened === last.channelBlocks) account.forget(last.channel);
    if (last?.stage === "failed") failure ??= last.error;
    const whole = last?.stage === "finished" && !last.stopped && !failure;
    console.log(`Answer ${whole ? "complete" : "stopped"}. Spent ${usdc(BigInt(signed) * price)}, ${usdc(budget.spent)} of ${usdc(cap)} in this run`);
    if (signed) console.log(`See the payment: ${server}/console/payments/${last!.channel}`);
    console.log();
    ended = true;
    wake();
  });

  try {
    for (;;) {
      const changed = new Promise<void>((resolve) => { wake = resolve; });
      while (last && given < last.opened) yield last.blocks[given++]!.text!;
      if (failure) throw failure;
      if (ended) return;
      await changed;
    }
  } finally {
    left.removeEventListener("abort", leave);
    stop.abort();
    void buying;
  }
}

/** Starts buying an answer. It goes on by itself, and the apps follow it. */
function start(ask: Job, provider: Provider, body: string, key: string | undefined): Answer<Details> {
  const details: Details = {
    id: `chatcmpl-${randomUUID()}`, created: Math.floor(Date.now() / 1_000), ask, tokensPerBlock: provider.tokens_per_block,
  };
  const answer = new Answer(details);
  const text = buyText(provider, { details, left: answer.left, wanted: () => answer.wanted() });
  answers.add(body, key, answer, answer.keep(text).then(() => (details.purchase?.signed ?? 0) > 0));
  return answer;
}

function toChatError(error: unknown): ChatError {
  if (error instanceof ChatError) return error;
  const text = error instanceof Rejected ? explain(error, "en") : error instanceof Error ? error.message : String(error);
  // An app knows how to wait after a 429, and after a 502 it may ask again at once.
  if (error instanceof Refused && error.status === 429) return new ChatError(429, "rate_limit_exceeded", text);
  return new ChatError(502, "answer_failed", text);
}

const errorBody = ({ code, message }: ChatError, extra?: object) => ({
  error: { message, type: code, param: null, code }, ...extra,
});

function send(response: ServerResponse, status: number, body: unknown): void {
  // Without this header, OpenAI's clients would repeat a failed request, and pay for it again.
  response.writeHead(status, { "content-type": "application/json", "x-should-retry": "false" });
  response.end(JSON.stringify(body));
}

async function readBody(request: IncomingMessage): Promise<unknown> {
  const parts: Buffer[] = [];
  let size = 0;
  for await (const part of request as AsyncIterable<Buffer>) {
    size += part.length;
    if (size > MAX_BODY) throw new ChatError(413, "invalid_request", "The request is too long");
    parts.push(part);
  }
  try {
    return JSON.parse(Buffer.concat(parts).toString("utf8"));
  } catch {
    throw new ChatError(400, "invalid_request", "The body is not valid JSON");
  }
}

/** The answer to this request: the one it already has, or a new one. Undefined if the app left before paying. */
async function answerTo(request: IncomingMessage, gone: AbortSignal, read: (body: unknown, provider: Provider) => Job): Promise<Answer<Details> | undefined> {
  const body = await readBody(request);
  const known = `${request.url} ${JSON.stringify(body)}`;
  const key = request.headers["idempotency-key"] as string | undefined;
  const repeated = Number(request.headers["x-stainless-retry-count"] ?? 0) > 0;
  const before = answers.find(known, key, repeated);
  if (before) return before;
  const provider = await getProvider();
  const ask = read(body, provider);
  if (gone.aborted) return undefined;
  // The same request may have come twice while the provider answered.
  return answers.find(known, key, repeated) ?? start(ask, provider, known, key);
}

function goneOf(response: ServerResponse): AbortSignal {
  const gone = new AbortController();
  response.on("close", () => gone.abort());
  return gone.signal;
}

/** Calls a service, and gives the app what it delivered as the service would have sent it. */
async function callService(service: string, request: IncomingMessage, response: ServerResponse): Promise<void> {
  const gone = goneOf(response);
  const answer = await answerTo(request, gone, (body, provider) => {
    const found = serviceOf(provider, service);
    if (!found) throw new ChatError(404, "service_not_found", `There is no service "${service}". GET /services has the list`);
    return { model: found.id, maxBlocks: 1, input: readCall(body, found) };
  });
  if (!answer) return;
  const receipt = () => {
    const { channel, signed = 0, price = 0n } = answer.details.purchase ?? {};
    return { channel: channel ?? null, paid: Number(BigInt(signed) * price) / 1e7 };
  };
  let text = "";
  try {
    for await (const part of answer.follow(gone, () => true)) text += part;
    if (gone.aborted) return;
    const delivery = readDelivery(text);
    if (!delivery) throw new Error("The service delivered something that this program cannot read");
    const { channel, paid } = receipt();
    response.writeHead(200, { "content-type": delivery.type, "x-quarkpay-paid": String(paid), "x-quarkpay-channel": channel ?? "" });
    response.end(bytesOf(delivery));
  } catch (error) {
    const known = toChatError(error);
    const { paid } = receipt();
    said(`Error: ${known.message}`);
    send(response, known.status, errorBody(paid ? known : new ChatError(known.status, known.code, `${known.message.replace(/\.$/, "")}. You paid 0 USDC`), { quarkpay: receipt() }));
  }
}

async function complete(request: IncomingMessage, response: ServerResponse): Promise<void> {
  const gone = goneOf(response);
  const answer = await answerTo(request, gone, (body, provider) => readAsk(body, provider, options.model));
  if (!answer) return;

  const { id, created, ask, tokensPerBlock } = answer.details;
  const details = () => {
    const { channel, opened = 0, carried, price = 0n } = answer.details.purchase ?? {};
    return {
      quarkpay: {
        channel: channel ?? null,
        blocks: opened,
        // Also the last block of the answer before this one, if the app left it unpaid.
        paid: Number(BigInt(opened + (carried === undefined ? 0 : 1)) * price) / 1e7,
      },
    };
  };
  const reason = () => finishReason(parts, answer.details.purchase!.maxBlocks, tokensPerBlock);
  const chunk = (delta: object, finish: string | null, extra?: object) =>
    response.write(`data: ${JSON.stringify({
      id, object: "chat.completion.chunk", created, model: ask.model,
      choices: [{ index: 0, delta, finish_reason: finish }], ...extra,
    })}\n\n`);

  const parts: string[] = [];
  const text = () => parts.join("");
  // Once a stream started, OpenAI's clients do not repeat the request: leaving means stop.
  const comesBack = () => request.headers["idempotency-key"] !== undefined || !response.headersSent;
  try {
    for await (const part of answer.follow(gone, comesBack)) {
      parts.push(part);
      if (!ask.stream) continue;
      // Headers wait for the first block, so an earlier error still has its own status.
      if (!response.headersSent) {
        response.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-cache" });
        chunk({ role: "assistant", content: part }, null);
      } else {
        chunk({ content: part }, null);
      }
    }
    if (gone.aborted) return;
    if (!parts.length) throw new Error("The provider sent no answer");
  } catch (error) {
    const known = toChatError(error);
    said(`Error: ${known.message}`);
    // The text of the blocks that were paid goes along, so it is not lost.
    if (!response.headersSent) return send(response, known.status, errorBody(known, parts.length ? { ...details(), text: text() } : undefined));
    response.end(`data: ${JSON.stringify(errorBody(known, details()))}\n\n`);
    return;
  }

  if (ask.stream) {
    chunk({}, reason(), details());
    response.end("data: [DONE]\n\n");
  } else {
    send(response, 200, {
      id, object: "chat.completion", created, model: ask.model,
      choices: [{ index: 0, message: { role: "assistant", content: text(), refusal: null }, logprobs: null, finish_reason: reason() }],
      ...details(),
    });
  }
}

/** Only programs on this machine may spend: not a web page, nor a name that points here. */
function check({ headers }: IncomingMessage): void {
  const local = headers.host === `localhost:${port}` || headers.host === `127.0.0.1:${port}`;
  if (!local || headers.origin !== undefined) {
    throw new ChatError(403, "forbidden", "This endpoint only answers programs on this machine, not web pages");
  }
}

const http = createServer((request, response) => {
  void (async () => {
    try {
      check(request);
      const { pathname } = new URL(request.url ?? "/", "http://localhost");
      if (request.method === "POST" && pathname === "/v1/chat/completions") return await complete(request, response);
      if (request.method === "GET" && pathname === "/v1/models") {
        const { models } = await getProvider();
        return send(response, 200, {
          object: "list", data: models.map(({ id }) => ({ id, object: "model", created: 0, owned_by: "quarkpay" })),
        });
      }
      const service = /^\/call\/([a-z0-9-]+)$/.exec(pathname)?.[1];
      if (request.method === "POST" && service) return await callService(service, request, response);
      if (request.method === "GET" && pathname === "/services") {
        return send(response, 200, { services: (await getProvider()).services.map(listed) });
      }
      throw new ChatError(404, "not_found", "This endpoint has POST /v1/chat/completions, GET /v1/models, POST /call/<service> and GET /services");
    } catch (error) {
      const known = toChatError(error);
      if (!response.headersSent) send(response, known.status, errorBody(known));
      else response.end();
    }
  })();
});

http.on("error", (error: NodeJS.ErrnoException) =>
  fail(error.code === "EADDRINUSE" ? `Port ${port} is in use. Pick another one with --port` : error.message));

http.listen(port, "127.0.0.1", async () => {
  try {
    const provider = await getProvider();
    if (options.model && !provider.models.some(({ id }) => id === options.model)) {
      fail(`There is no model "${options.model}". This provider has: ${provider.models.map(({ id }) => id).join(", ")}`);
    }
    const offered = provider.models.filter(({ id }) => !options.model || id === options.model);
    if (!offered.some(({ price_per_block }) => prices.allows(BigInt(price_per_block)))) {
      fail(`Every block costs more than your --max-price of ${usdc(maxPrice!)}: ${offered.map(({ id, price_per_block }) => `${id} costs ${usdc(BigInt(price_per_block))}`).join(", ")}`);
    }
    for (const { id, price_per_block } of offered) prices.note(id, BigInt(price_per_block));
    said("Getting the testnet account ready");
    await account.ready(1n);
    account.resume(said);
    console.log(`
QuarkPay is ready

  Base URL        http://localhost:${port}/v1
  API key         any text, it is not used
  Spending cap    ${usdc(cap)} of test money for this run
  Max price       ${maxPrice === undefined ? "not set, you are told if a price goes up" : `${usdc(maxPrice)} per block`}
  Account         ${account.wallet.address}
  Models          ${provider.models.map(({ id, price_per_block }) => `${id} (${usdc(BigInt(price_per_block))} per block)`).join("\n                  ")}
  Services        ${provider.services.map(({ id, price_per_block, by }) => `${id} (${usdc(BigInt(price_per_block))} per call${by ? `, sold by ${by}` : ""})`).join("\n                  ")}
                  Call one with POST http://localhost:${port}/call/<service>, and see what each one takes at /services
${options.project ? `
Open this link to connect your project, and its payments show up there:
${server}/console/api/${options.project}?account=${account.wallet.address}
` : ""}`);
  } catch (error) {
    fail(toChatError(error).message);
  }
});
