// The real server and the real buyer, in one Node process. Only what is outside of them
// is simulated: Cloudflare's storage and alarms, the model, the contract and the clock.
import { registerHooks } from "node:module";
import { mock } from "node:test";
import { Asset, Keypair, Networks, scValToNative, verify } from "@stellar/stellar-sdk";
import deployment from "../deployments/testnet.json" with { type: "json" };
import { ContractError, type Channel, type Claim, type Terms } from "../protocol/channel.ts";
import { toHex } from "../protocol/hex.ts";
import { hashTimes } from "../protocol/keychain.ts";
import { voucherMessage } from "../protocol/voucher.ts";
import type { Provider } from "../web/src/data.ts";
import type { Wallet } from "../web/src/network.ts";

export const contractId = deployment.contract;
export const PASSPHRASE = Networks.TESTNET;
const PROVIDER = Keypair.random().publicKey();
const TOKEN = Asset.native().contractId(PASSPHRASE);

const modules: Record<string, string> = {
  "cloudflare:workers": "export class DurableObject { constructor(ctx, env) { this.ctx = ctx; this.env = env; } }",
  "./stellar.ts": `
    export const contractId = ${JSON.stringify(contractId)};
    export class Rejected extends Error { constructor(code) { super("rejected " + code); this.code = code; } }
    const run = async (work) => { try { return await work(); } catch (error) { throw error.code ? new Rejected(error.code) : error; } };
    export const providerAddress = () => ${JSON.stringify(PROVIDER)};
    export const readChannel = async (env, id) => run(() => env.world.get(id));
    export const payoutWasm = "payout code";
    export const payoutProblem = async (env, payout, owner) =>
      env.world.payouts.get(payout) === owner ? undefined : "that is not a payout contract of QuarkPay";
    export const sendClaim = async (env, claim, until, to) => run(async () => { await env.world.claiming(claim); return env.world.claim(claim, to); });`,
  "./network.ts": `
    export const PASSPHRASE = ${JSON.stringify(PASSPHRASE)};
    export const pause = (ms) => globalThis.world.advance(ms);
    export const read = (address, operation) => globalThis.world.call(operation).value;
    export const call = async (wallet, operation, watch) => {
      const sent = globalThis.world.call(operation);
      watch?.onHash?.(sent.tx);
      return sent;
    };`,
};
registerHooks({
  resolve(name, context, next) {
    const code = modules[name];
    if (code !== undefined) return { url: `data:text/javascript,${encodeURIComponent(code)}`, shortCircuit: true };
    const found = next(name, context);
    return name.endsWith(".json") ? { ...found, importAttributes: { type: "json" } } : found;
  },
});

// Not literals, because the types of the server clash with the ones of Node.
const load = (path: string): Promise<any> => import(new URL(path, import.meta.url).href);
const { Answer } = await load("./src/answer.ts");
const { ClaimQueue } = await load("./src/claim-queue.ts");
const { FreeQuota } = await load("./src/free-quota.ts");
const { Market } = await load("./src/market.ts");
const { Projects } = await load("./src/projects.ts");
export const { models } = (await load("./src/models.ts")) as { models: { price_per_block: string }[] };
const { default: worker } = await load("./src/index.ts");
export const { buy, findChannel, recover } = (await load("../web/src/buyer.ts")) as typeof import("../web/src/buyer.ts");

Object.assign(globalThis, { IdentityTransformStream: TransformStream });

/** Encryption that has not ended. It runs outside of Node's own thread, for as long as that takes. */
let encrypting = 0;
for (const name of ["encrypt", "decrypt", "importKey", "deriveKey", "digest", "sign"] as const) {
  const real = SubtleCrypto.prototype[name] as (...args: unknown[]) => Promise<unknown>;
  Object.assign(SubtleCrypto.prototype, {
    async [name](this: SubtleCrypto, ...args: unknown[]) {
      encrypting++;
      try {
        return await real.apply(this, args);
      } finally {
        encrypting--;
      }
    },
  });
}

export class World {
  now = 1_800_000_000_000;
  /** Every transaction, in order. */
  sent: { name: "open" | "claim" | "recover"; blocks?: number; back?: bigint; to?: string }[] = [];
  /** Every call to the model. */
  asked: { messages: { content: string }[]; max_tokens: number }[] = [];
  /** Every call to a model that is not a chat, and to an address outside of QuarkPay. */
  called: string[] = [];
  /** What answers outside of QuarkPay. */
  outside: (request: globalThis.Request) => Response | Promise<Response> = () => new Response("not found", { status: 404 });
  /** The owner of each payout contract. */
  payouts = new Map<string, string>();
  /** What the server wrote in the history about each channel. */
  sold: Record<string, string> = {};
  /** Every locked block that left the server, by channel and number. */
  sealed = new Map<string, Set<string>>();
  /** What the server printed. */
  printed: string[] = [];
  /** The next claims that fail before reaching the contract. */
  failingClaims = 0;
  /** Runs before a claim reaches the contract. It can wait, move the clock or throw. */
  claiming: (claim: Claim) => void | Promise<void> = () => {};
  /** Runs before a request reaches the server. It can throw, as a lost connection does. */
  onRequest: (path: string, body: any) => void = () => {};
  /** Changes what the server answers. */
  onResponse: (path: string, response: Response) => Response | Promise<Response> = (_, response) => response;
  /** Runs before the model writes each block. */
  writing: (block: number) => void | Promise<void> = () => {};
  #channels = new Map<string, Channel>();
  /** By channel. Events stay when the contract deletes a channel. */
  #opened = new Map<string, string>();
  #anchorOf = async (channel: string) => this.#opened.get(channel);
  #objects = new Map<string, { make: () => any; live: any; stored: Map<string, unknown>; alarm?: number }>();
  #env: any;

  constructor() {
    mock.timers.reset();
    mock.timers.enable({ apis: ["Date"], now: this.now });
    mock.method(console, "log", (line: string) => void this.printed.push(line));
    mock.method(console, "error", (line: string) => void this.printed.push(line));
    const allowed = { limit: async () => ({ success: true }) };
    this.#env = {
      world: this, NETWORK_PASSPHRASE: PASSPHRASE, TOKEN, QUOTE_SECRET: "test", REQUESTS: allowed, VISITORS: allowed,
      ANSWER: this.#namespace("answer", Answer), CLAIM_QUEUE: this.#namespace("queue", ClaimQueue),
      FREE_QUOTA: this.#namespace("quota", FreeQuota), PROJECTS: this.#namespace("projects", Projects),
      MARKET: this.#namespace("market", Market), HIDDEN_SERVICES: "", LOCAL_APIS: "no",
      HISTORY: { getByName: () => ({ anchorOf: this.#anchorOf, sold: async (id: string, what: string) => { this.sold[id] = what; } }) },
      AI: { run: this.#model },
    };
    Object.assign(globalThis, { world: this, fetch: this.fetch });
  }

  /** Takes a service out of the catalogue, as the owner of QuarkPay can. */
  hide(id: string): void {
    this.#env.HIDDEN_SERVICES = id;
  }

  /** Lets everything that is ready run. */
  async settle(): Promise<void> {
    for (let quiet = 0; quiet < 40; quiet = encrypting ? 0 : quiet + 1) await new Promise((done) => setImmediate(done));
  }

  /** Moves the clock and fires the alarms on the way. */
  async advance(ms: number): Promise<void> {
    const until = this.now + ms;
    for (;;) {
      await this.settle();
      const [next] = [...this.#objects.values()].filter(({ alarm }) => alarm !== undefined && alarm <= until)
        .sort((a, b) => a.alarm! - b.alarm!);
      this.now = Math.max(this.now, next?.alarm ?? until);
      mock.timers.setTime(this.now);
      if (!next) return this.settle();
      delete next.alarm;
      await next.live.alarm();
    }
  }

  /** Time that passes while something waits. No alarm fires. */
  pass(ms: number): void {
    this.now += ms;
    mock.timers.setTime(this.now);
  }

  /** Cloudflare throws away the memory of every object. What is stored stays. */
  restart(): void {
    for (const object of this.#objects.values()) object.live = object.make();
  }

  /** Everything the server has stored, as text. */
  stored(): string {
    return JSON.stringify([...this.#objects.values()].map(({ stored }) => [...stored]),
      (_, value) => (value instanceof Uint8Array ? Buffer.from(value).toString("latin1") : value));
  }

  /** The names of what one channel has stored. */
  storedIn(anchor: string): string[] {
    return [...(this.#objects.get(`answer ${anchor}`)?.stored.keys() ?? [])].sort();
  }

  fetch = async (path: string | URL | globalThis.Request, init: RequestInit = {}): Promise<Response> => {
    if (/^https?:/.test(String(path))) {
      const request = new globalThis.Request(path as string, init);
      this.called.push(`${request.method} ${request.url}`);
      return this.outside(request);
    }
    const body = String(init.body ?? "");
    this.onRequest(String(path), body && JSON.parse(body));
    const headers = { ...(init.headers as Record<string, string>), "content-length": String(Buffer.byteLength(body)) };
    const request = new Request(new URL(String(path), "http://quarkpay.test"), { ...init, headers });
    const response = this.onResponse(String(path), await this.#watch(await worker.fetch(request, this.#env)));
    const { signal } = init;
    if (!signal) return response;
    return Promise.race([response, new Promise<never>((_, reject) => {
      signal.addEventListener("abort", () => reject(signal.reason), { once: true });
    })]);
  };

  async provider(): Promise<Provider> {
    return (await (await this.fetch("/provider")).json()) as Provider;
  }

  /** The contract, with the rules of `contracts/channel/src/lib.rs`. */
  call(operation: any): { tx: string; value: unknown } {
    const { functionName, args } = operation.body.invokeHostFunctionOp.hostFunction.invokeContract;
    const [first] = args.map(scValToNative);
    const value = String(functionName) === "open" ? this.open(first)
      : String(functionName) === "recover" ? this.recover(first) : this.get(first);
    return { tx: `tx${this.sent.length}`, value };
  }

  open(terms: Terms): Uint8Array {
    const id = new Uint8Array(32).fill(this.#channels.size + 1);
    const plain = { ...terms, session_key: new Uint8Array(terms.session_key), anchor: new Uint8Array(terms.anchor) };
    this.#opened.set(toHex(id), toHex(plain.anchor));
    this.#channels.set(toHex(id), { terms: plain, last_key: plain.anchor, claimed_blocks: 0 });
    this.sent.push({ name: "open", blocks: terms.max_blocks });
    return id;
  }

  get(id: Uint8Array): Channel {
    const channel = this.#channels.get(toHex(new Uint8Array(id)));
    if (!channel) throw rejected(ContractError.ChannelNotFound);
    return structuredClone(channel);
  }

  claim({ id, blocks, signature, key }: Claim, to?: string): string {
    if (this.failingClaims > 0) {
      this.failingClaims--;
      throw new Error("the network did not take the claim");
    }
    const { terms, last_key, claimed_blocks } = this.get(id);
    if (blocks <= claimed_blocks) throw rejected(ContractError.NothingToClaim);
    if (blocks > terms.max_blocks) throw rejected(ContractError.OverCap);
    if (BigInt(Math.floor(this.now / 1_000)) >= terms.deadline) throw rejected(ContractError.Expired);
    if (!verify(voucherMessage(PASSPHRASE, contractId, id, blocks), signature, terms.session_key)) throw rejected(ContractError.WrongKey);
    if (toHex(hashTimes(key, blocks - claimed_blocks)) !== toHex(last_key)) throw rejected(ContractError.WrongKey);
    this.#channels.set(toHex(id), { terms, last_key: key, claimed_blocks: blocks });
    // The channel only pays its provider, and a payout contract is the only one that can ask for its own.
    if ((to ?? PROVIDER) !== terms.provider) throw new Error("the claim is not authorized");
    this.sent.push({ name: "claim", blocks, ...(to && { to }) });
    return `tx${this.sent.length}`;
  }

  recover(id: Uint8Array): bigint {
    const { terms, claimed_blocks } = this.get(id);
    if (BigInt(Math.floor(this.now / 1_000)) < terms.deadline) throw rejected(ContractError.NotExpired);
    const back = terms.price_per_block * BigInt(terms.max_blocks - claimed_blocks);
    this.#channels.delete(toHex(new Uint8Array(id)));
    this.sent.push({ name: "recover", back });
    return back;
  }

  #namespace(kind: string, Kind: any) {
    const getByName = (name: string) => {
      const found = this.#objects.get(`${kind} ${name}`);
      if (found) return found.live;
      const stored = new Map<string, unknown>();
      const object: ReturnType<typeof this.objectOf> = this.objectOf(Kind, name, stored);
      this.#objects.set(`${kind} ${name}`, object);
      return object.live;
    };
    return { getByName };
  }

  objectOf(Kind: any, name: string, stored: Map<string, unknown>) {
    const kv = {
      get: (key: string) => structuredClone(stored.get(key)),
      put: (key: string, value: unknown) => void stored.set(key, structuredClone(value)),
      delete: (key: string) => stored.delete(key),
      list: ({ prefix = "" }: { prefix?: string } = {}) =>
        [...stored].filter(([key]) => key.startsWith(prefix)).sort(([a], [b]) => (a < b ? -1 : 1)),
    };
    const object: { make: () => any; live: any; stored: Map<string, unknown>; alarm?: number } = {
      stored,
      live: undefined,
      make: () => new Kind({
        id: { name },
        storage: {
          kv,
          setAlarm: async (time: number) => { object.alarm = time; },
          deleteAll: async () => { stored.clear(); delete object.alarm; },
        },
      }, this.#env),
    };
    object.live = object.make();
    return object;
  }

  /** Writes as many blocks as the last message says, such as "3 blocks about cats". */
  #model = async (name: string, asked: { messages: { content: string }[]; max_tokens: number } & Record<string, string>) => {
    const made = MADE[name];
    if (made) {
      this.called.push(name);
      return made(asked);
    }
    const { messages, max_tokens } = asked;
    this.asked.push({ messages, max_tokens });
    const question = messages.at(-1)!.content;
    const blocks = Math.min(parseInt(question), max_tokens / 100);
    const { writing } = this;
    return new ReadableStream<Uint8Array>({
      async start(controller) {
        for (let block = 1; block <= blocks; block++) {
          await writing(block);
          const chunk = { choices: [{ delta: { content: `[${question}: ${block}]` } }], usage: { completion_tokens: 100 } };
          controller.enqueue(new TextEncoder().encode(`data: ${JSON.stringify(chunk)}\n\n`));
        }
        controller.close();
      },
    });
  };

  /** Keeps a copy of every locked block that is sent, also of the unpaid one that comes with a refusal. */
  async #watch(response: Response): Promise<Response> {
    const seen = ({ block, sealed }: { block?: number; sealed?: string }) => {
      if (!block || !sealed) return;
      // The open transactions tell the channels apart, because only one is used at a time here.
      const name = `${this.sent.filter(({ name }) => name === "open").length}:${block}`;
      this.sealed.set(name, (this.sealed.get(name) ?? new Set()).add(sealed));
    };
    if (response.status === 409) seen(((await response.clone().json()) as { unpaid?: object }).unpaid ?? {});
    if (response.headers.get("content-type") !== "application/x-ndjson") return response;
    const body = response.body!.pipeThrough(new TransformStream<Uint8Array, Uint8Array>({
      transform(bytes, controller) {
        new TextDecoder().decode(bytes).split("\n").filter(Boolean).forEach((line) => seen(JSON.parse(line)));
        controller.enqueue(bytes);
      },
    }));
    return new Response(body, response);
  }
}

const MADE: Record<string, (asked: Record<string, string>) => object> = {
  "@cf/black-forest-labs/flux-1-schnell": ({ prompt }) => ({ image: Buffer.from(`image of ${prompt}`).toString("base64") }),
  "@cf/meta/m2m100-1.2b": ({ text, target_lang }) => ({ translated_text: `${text} in ${target_lang}` }),
  "@cf/deepgram/aura-2-en": ({ text }) => new Response(`ID3 voice of ${text}`).body!,
};

const rejected = (code: number) => Object.assign(new Error(`contract error ${code}`), { code });

export const walletOf = (keys: Keypair): Wallet => ({ address: keys.publicKey(), sign: async (transaction) => transaction });
