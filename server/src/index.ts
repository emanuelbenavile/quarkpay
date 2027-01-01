import { StrKey } from "@stellar/stellar-sdk";
import { fromHex, toHex } from "../../protocol/hex.ts";
import { signedInBy } from "../../protocol/sign-in.ts";
import { FEE_BPS } from "../../protocol/payout.ts";
import { findService, type Order, type Request as Asked } from "./answer.ts";
import { QUOTA_USED_UP } from "./free-quota.ts";
import { MAX_BLOCKS, MAX_CHANNEL_BLOCKS, type Message, models, TOKENS_PER_BLOCK } from "./models.ts";
import { parseListing } from "./market.ts";
import { parsePlan } from "./projects.ts";
import { anchorOfQuote, isBetween, newQuote, parseQuote } from "./quote.ts";
import { addressOf, newSession } from "./session.ts";
import { ownServices } from "./services.ts";
import { contractId, payoutWasm, providerAddress } from "./stellar.ts";

export { Answer } from "./answer.ts";
export { ClaimQueue } from "./claim-queue.ts";
export { FreeQuota } from "./free-quota.ts";
export { History } from "./history.ts";
export { Market } from "./market.ts";
export { Projects } from "./projects.ts";

/** Any page can read a payment, so a buyer does not need this one to check it. */
const PUBLIC = { "access-control-allow-origin": "*" };
const MAX_BODY = 20_000;
const MAX_QUESTION = 8_000;

export default {
  async fetch(request, env): Promise<Response> {
    const { pathname } = new URL(request.url);
    const visitor = { key: request.headers.get("cf-connecting-ip") ?? "local" };
    try {
      if (!(await env.REQUESTS.limit(visitor)).success) return json({ error: "too many requests, wait a minute" }, 429);
      if (request.method === "GET" && pathname === "/provider") {
        return json({
          contract: contractId,
          provider: providerAddress(env),
          token: env.TOKEN,
          tokens_per_block: TOKENS_PER_BLOCK,
          max_blocks: MAX_BLOCKS,
          max_channel_blocks: MAX_CHANNEL_BLOCKS,
          models: models.map(({ id, name, price_per_block }) => ({ id, name, price_per_block })),
          services: [
            ...ownServices.map(({ id, name, kind, about, price_per_block, fields }) => ({ id, name, kind, about, price_per_block, fields })),
            ...(await env.MARKET.getByName("all").forSale()),
          ],
          // What a new provider needs to create the contract that it is paid through.
          payout: { wasm_hash: payoutWasm, fee_bps: FEE_BPS },
        });
      }
      if (request.method === "GET" && pathname === "/channels") return json(await env.HISTORY.getByName("all").read());
      const [, channel] = /^\/payments\/([0-9a-f]{64})$/.exec(pathname) ?? [];
      if (request.method === "GET" && channel) {
        const anchor = await env.HISTORY.getByName("all").anchorOf(channel);
        const payment = anchor && (await env.ANSWER.getByName(anchor).payment(fromHex(channel, 32)!));
        return payment ? json(payment, 200, PUBLIC) : json({ error: "there is no record of this payment" }, 404, PUBLIC);
      }
      if (/^\/projects(\/|$)/.test(pathname)) return await projects(request, env, pathname);
      if (/^\/services(\/|$)/.test(pathname)) return await services(request, env, pathname, visitor);
      if (request.method !== "POST") return json({ error: "not found" }, 404);

      if (pathname === "/sessions") {
        const { transaction } = (await readJson(request)) ?? {};
        const address = typeof transaction === "string" ? signedInBy(transaction, env.NETWORK_PASSPHRASE) : undefined;
        return address ? json(await newSession(env, address), 201) : json({ error: "the signature does not prove who you are" }, 401);
      }

      if (pathname === "/quotes") {
        const body = await readJson(request);
        const id = String(body?.["model"]);
        const model = models.find((one) => one.id === id);
        const product = model ?? (await findService(env, id));
        const quote = product && newQuote(product, body?.["max_blocks"], body?.["seconds"]);
        if (!quote) return json({ error: `expected a model, 1 to ${MAX_CHANNEL_BLOCKS} max_blocks and 120 to 3600 seconds` }, 400);
        const usesAi = model || ownServices.some((service) => service.id === id && service.ai);
        if (usesAi && await env.FREE_QUOTA.getByName("today").isUsedUp()) return json({ error: QUOTA_USED_UP }, 503);
        // Only an early warning, before the deposit. The turn is reserved with the first payment.
        if (!(await env.CLAIM_QUEUE.getByName("provider").hasRoom(quote.deadline * 1_000))) {
          return json({ error: "the provider has no room to collect another payment by that deadline, try again in a few minutes" }, 503);
        }
        return json({ quote, anchor: await anchorOfQuote(env, quote) }, 201);
      }

      const [, anchor, vouchers] = /^\/answers\/([0-9a-f]{64})(\/vouchers)?$/.exec(pathname) ?? [];
      if (!anchor) return json({ error: "not found" }, 404);
      const answer = env.ANSWER.getByName(anchor);

      if (vouchers) {
        const body = await readJson(request);
        const signature = fromHex(body?.["signature"], 64);
        const blocks = body?.["blocks"];
        if (!signature || !isBetween(blocks, 1, MAX_CHANNEL_BLOCKS)) return json({ error: "expected blocks and signature" }, 400);
        const outcome = await answer.pay(blocks, signature, body?.["last"] === true);
        return "key" in outcome ? json(outcome) : json({ error: outcome.error }, outcome.status);
      }

      const { success } = await env.VISITORS.limit(visitor);
      if (!success) return json({ error: "too many questions, wait a minute" }, 429);
      const order = parseOrder(await readJson(request));
      if (!order) return json({ error: "expected quote, channel, number, first_block, max_blocks, messages or input, and signature" }, 400);
      if (toHex(await anchorOfQuote(env, order.quote)) !== anchor) return json({ error: "the quote was changed" }, 422);
      const refusal = await answer.ask(order);
      if (refusal) return json({ error: refusal.error, unpaid: refusal.unpaid }, refusal.status);
      return new Response(await answer.read(order.number), { headers: { "content-type": "application/x-ndjson" } });
    } catch (error) {
      console.error(JSON.stringify({ path: pathname, error: String(error) }));
      return json({ error: "Stellar did not answer. Try again." }, 502);
    }
  },

  async scheduled(_, env): Promise<void> {
    await env.HISTORY.getByName("all").sync();
  },
} satisfies ExportedHandler<Env>;

/** Every one of these acts on the projects of whoever signed in, and nobody else's. */
async function projects(request: Request, env: Env, pathname: string): Promise<Response> {
  const owner = await addressOf(env, request);
  if (!owner) return json({ error: "sign in first" }, 401);
  const mine = env.PROJECTS.getByName(owner);
  const missing = () => json({ error: "you have no project with that id" }, 404);
  const unclear = () => json({ error: "expected a name of up to 40 characters, way, model and cap" }, 400);

  if (pathname === "/projects") {
    if (request.method === "GET") return json({ projects: await mine.list() });
    if (request.method !== "POST") return json({ error: "not found" }, 404);
    const plan = parsePlan(await readJson(request));
    if (!plan) return unclear();
    const project = await mine.add(plan);
    return project ? json(project, 201) : json({ error: "you have too many projects, remove one first" }, 409);
  }

  const [, id, accounts] = /^\/projects\/([0-9a-f]{16})(\/accounts)?$/.exec(pathname) ?? [];
  if (id && accounts && request.method === "POST") {
    const account = (await readJson(request))?.["account"];
    if (typeof account !== "string" || !StrKey.isValidEd25519PublicKey(account)) return json({ error: "expected an account" }, 400);
    const project = await mine.addAccount(id, account);
    return project ? json(project) : missing();
  }
  if (id && !accounts && request.method === "PUT") {
    const plan = parsePlan(await readJson(request));
    if (!plan) return unclear();
    const project = await mine.change(id, plan);
    return project ? json(project) : missing();
  }
  if (id && !accounts && request.method === "DELETE") return (await mine.remove(id)) ? json({ removed: id }) : missing();
  return json({ error: "not found" }, 404);
}

/** The services that whoever signed in sells. */
async function services(request: Request, env: Env, pathname: string, visitor: { key: string }): Promise<Response> {
  const owner = await addressOf(env, request);
  if (!owner) return json({ error: "sign in first" }, 401);
  const market = env.MARKET.getByName("all");
  const missing = () => json({ error: "you have no service with that id" }, 404);
  const listingOf = async () => parseListing(await readJson(request), env.LOCAL_APIS === "yes");

  if (pathname === "/services") {
    if (request.method === "GET") return json({ services: await market.mine(owner) });
    if (request.method !== "POST") return json({ error: "not found" }, 404);
    const listing = await listingOf();
    if (typeof listing === "string") return json({ error: listing }, 400);
    const offer = await market.add(owner, listing);
    return "error" in offer ? json(offer, 409) : json(offer, 201);
  }

  const [, id, action] = /^\/services\/([a-z0-9-]{1,60})(?:\/(test|publish))?$/.exec(pathname) ?? [];
  if (!id) return json({ error: "not found" }, 404);
  if (action && request.method === "POST") {
    // Both call the address of somebody else.
    if (!(await env.VISITORS.limit(visitor)).success) return json({ error: "too many tests, wait a minute" }, 429);
    const result = action === "test" ? await market.test(owner, id)
      : await market.publish(owner, id, String((await readJson(request))?.["pay_to"]));
    if (!result) return missing();
    return json(result, "error" in result ? 422 : 200);
  }
  if (!action && request.method === "PUT") {
    const listing = await listingOf();
    if (typeof listing === "string") return json({ error: listing }, 400);
    const offer = await market.change(owner, id, listing);
    return offer ? json(offer) : missing();
  }
  if (!action && request.method === "DELETE") return (await market.remove(owner, id)) ? json({ removed: id }) : missing();
  return json({ error: "not found" }, 404);
}

async function readJson(request: Request): Promise<Record<string, unknown> | undefined> {
  if (Number(request.headers.get("content-length") ?? Infinity) > MAX_BODY) return undefined;
  try {
    const value: unknown = await request.json();
    return typeof value === "object" && value !== null ? (value as Record<string, unknown>) : undefined;
  } catch {
    return undefined;
  }
}

function parseOrder(body: Record<string, unknown> | undefined): Order | undefined {
  const quote = parseQuote(body?.["quote"]);
  const channel = fromHex(body?.["channel"], 32);
  const signature = fromHex(body?.["signature"], 64);
  const number = body?.["number"];
  const first = body?.["first_block"];
  const blocks = body?.["max_blocks"];
  if (!quote || !channel || !signature || !isBetween(number, 1, 0xffff_ffff)) return undefined;
  if (!isBetween(first, 1, MAX_CHANNEL_BLOCKS) || !isBetween(blocks, 1, MAX_BLOCKS)) return undefined;
  const request = body && parseRequest(body);
  return request && { quote, channel, number, first, blocks, signature, request };
}

function parseRequest(body: Record<string, unknown>): Asked | undefined {
  const { messages, temperature = 0.6, input } = body;
  if (input !== undefined) {
    if (typeof input !== "object" || input === null || messages !== undefined) return undefined;
    const fields = Object.entries(input as Record<string, unknown>);
    // The service decides which fields it takes. Here they only have to be texts.
    if (!fields.every((field): field is [string, string] => typeof field[1] === "string")) return undefined;
    if (fields.reduce((size, [, value]) => size + value.length, 0) > MAX_QUESTION) return undefined;
    return { input: Object.fromEntries(fields) };
  }
  if (!Array.isArray(messages) || messages.length === 0 || !messages.every(isMessage)) return undefined;
  if (messages.reduce((size, { content }) => size + content.length, 0) > MAX_QUESTION) return undefined;
  if (typeof temperature !== "number" || temperature < 0 || temperature > 2) return undefined;
  return { temperature, messages: messages.map(({ role, content }) => ({ role, content })) };
}

function isMessage(value: unknown): value is Message {
  if (typeof value !== "object" || value === null) return false;
  const { role, content } = value as Record<string, unknown>;
  return (role === "system" || role === "user" || role === "assistant") && typeof content === "string" && content !== "";
}

function json(value: unknown, status = 200, headers = {}): Response {
  const body = JSON.stringify(value, (_, item: unknown) => {
    if (typeof item === "bigint") return item.toString();
    return item instanceof Uint8Array ? toHex(item) : item;
  });
  return new Response(body, { status, headers: { "content-type": "application/json", ...headers } });
}
