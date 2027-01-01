import { DurableObject } from "cloudflare:workers";
import { verify } from "@stellar/stellar-sdk";
import { sealBlock } from "../../protocol/block.ts";
import type { Channel, Claim } from "../../protocol/channel.ts";
import { toHex } from "../../protocol/hex.ts";
import { anchorOf, keyOf } from "../../protocol/keychain.ts";
import { contentHash, questionMessage } from "../../protocol/question.ts";
import { type Input, requestHash, writeDelivery } from "../../protocol/request.ts";
import { contractAccepts } from "../../protocol/signature.ts";
import { voucherMessage } from "../../protocol/voucher.ts";
import { MARGIN_MS, SLOT_MS } from "./claim-queue.ts";
import { isQuotaError, QUOTA_USED_UP } from "./free-quota.ts";
import { answerInBlocks, type Message, models } from "./models.ts";
import { CALL_MS, NotDelivered } from "./outside.ts";
import { lastKeyOf, type Quote } from "./quote.ts";
import { ownServices, parseInput, type Service } from "./services.ts";
import { contractId, providerAddress, readChannel, Rejected } from "./stellar.ts";

/** What is asked: something to a model, or one call to a service. */
export type Request = { messages: Message[]; temperature: number } | { input: Input };

/** One question, signed by whoever opened the channel. */
export interface Order {
  quote: Quote;
  channel: Uint8Array;
  number: number;
  /** The first block of its answer, counted from the start of the channel. */
  first: number;
  /** Most blocks its answer can have. */
  blocks: number;
  request: Request;
  signature: Uint8Array;
}

interface Sale {
  quote: Quote;
  channel: Uint8Array;
  sessionKey: Uint8Array;
  /** What the channel pays. Missing in the sales from before there were other providers. */
  provider?: string;
}
/** What stays public after the deadline, next to the signature of every paid block. */
type Kept = Pick<Sale, "quote" | "channel" | "provider">;
interface Voucher {
  blocks: number;
  signature: Uint8Array;
  receivedAt: number;
}
/** The last question. Its text is not stored, only the hash. */
interface Asked {
  number: number;
  first: number;
  blocks: number;
  content: string;
}
interface End {
  /** Of this answer, not of the channel. */
  blocks: number;
  error?: string;
}
/** The answer being written. It lives in memory: a restart loses the text that nobody paid for. */
interface Draft {
  first: number;
  lastKey: Uint8Array;
  anchor: Uint8Array;
  maxBlocks: number;
  texts: string[];
  sealing: boolean;
  /** The model has nothing else to say. */
  end?: { error?: string };
}
export type Refusal = {
  error: string;
  status: 409 | 422;
  /** The block to pay for before asking again. The buyer may have lost it on the way. */
  unpaid?: { block: number; sealed: Uint8Array };
};

/** Everything here can be read by anybody with the link, so it never has the question or a block. */
export interface Payment {
  channel: Uint8Array;
  provider: string;
  model: string;
  price_per_block: string;
  max_blocks: number;
  deposit: string;
  anchor: Uint8Array;
  deadline: number;
  /** Only the blocks that were paid. */
  blocks: { block: number; signature: Uint8Array; key: Uint8Array }[];
}

/** How long the record of a payment can be read after the deadline. */
const KEPT_MS = 30 * 24 * 60 * 60 * 1_000;
/** How long without payments before the provider collects what it has. */
const QUIET_MS = 120_000;
const NOT_STARTED = "this answer has not started";
const TOO_LATE = "too close to the deadline";
/** Not even an empty queue could collect by then. */
const isTooLate = (deadline: number) => Date.now() > deadline * 1_000 - MARGIN_MS - SLOT_MS;

/**
 * The answers of one channel, one after the other. There is an instance per anchor, so
 * a chain is never used twice: the keys published in one channel would open the other
 * for free.
 *
 * A block gets its number, is locked and is sent only when the one before it is paid.
 * So at most one block is waiting for payment, and no key ever opens two texts.
 *
 * It returns a key as soon as it has the voucher that pays for it and a turn to collect
 * it before the deadline. The queue takes the newest voucher later, in a single
 * transaction for all the answers since the last one, even if nobody calls the server again.
 */
export class Answer extends DurableObject<Env> {
  #store = this.ctx.storage.kv;
  #draft: Draft | undefined;
  #waiting: (() => void)[] = [];
  /** How many times the queue ended the turn of this channel. */
  #turns = 0;

  /** Starts the model once per question. The first one also checks on chain that the channel can pay. */
  async ask(order: Order): Promise<Refusal | undefined> {
    const { quote, channel, number, first, blocks, request } = order;
    const service = "input" in request ? await findService(this.env, quote.model) : undefined;
    let sale = this.#store.get<Sale>("sale");
    if (!sale) {
      let found: Channel;
      try {
        found = await readChannel(this.env, channel);
      } catch (error) {
        // An error loses its class on the way back to the Worker.
        if (error instanceof Rejected) return { error: error.message, status: 422 };
        throw error;
      }
      const provider = service?.pay_to ?? providerAddress(this.env);
      const problem = this.#problemWith(found, quote, provider, anchorOf(await lastKeyOf(this.env, quote), quote.max_blocks));
      if (problem) return { error: problem, status: 422 };
      sale = { quote, channel, sessionKey: found.terms.session_key, provider };
    }
    const lastKey = await lastKeyOf(this.env, quote);

    // Nothing waits from here to the last write, so two requests cannot mix.
    sale = this.#store.get<Sale>("sale") ?? sale;
    if (toHex(sale.channel) !== toHex(channel)) return { error: "this quote already has a channel", status: 409 };
    const content = "input" in request
      ? requestHash(quote.model, request.input) : contentHash(quote.model, request.messages, request.temperature);
    const message = questionMessage(this.env.NETWORK_PASSPHRASE, contractId, channel, { number, first, blocks, content });
    if (!verify(message, order.signature, sale.sessionKey)) return { error: "the question is not signed by the buyer", status: 422 };

    const asked = this.#store.get<Asked>("asked");
    if (asked?.number === number) {
      const same = asked.first === first && asked.blocks === blocks && asked.content === toHex(content);
      return same ? undefined : { error: "that number has another question", status: 409 };
    }
    if (asked && number < asked.number) return { error: "that question is old", status: 409 };
    if ("input" in request) {
      if (!service) return { error: "this service is not sold anymore", status: 409 };
      if (blocks !== 1) return { error: "a call to a service is one block", status: 422 };
      if (!parseInput(service.fields, request.input)) return { error: "the service takes other fields or values", status: 422 };
    } else if (!models.some(({ id }) => id === quote.model)) return { error: "a service takes fields, not messages", status: 422 };
    // A call can take all of its time, and then it still has to be paid.
    if (isTooLate(quote.deadline - (service ? CALL_MS / 1_000 : 0))) return { error: TOO_LATE, status: 409 };
    const written = this.#written();
    if (written > this.#paid()) {
      const sealed = this.#store.get<Uint8Array>(blockName(written))!;
      return { error: "the last block is not paid", status: 409, unpaid: { block: written, sealed } };
    }
    if (first !== written + 1) return { error: `the next block is ${written + 1}`, status: 409 };
    if (written + blocks > quote.max_blocks) return { error: "the channel does not have that many blocks left", status: 409 };

    if (!this.#store.get<Sale>("sale")) void this.#announce(channel, quote.model);
    this.#store.put<Sale>("sale", sale);
    this.#store.put<Asked>("asked", { number, first, blocks, content: toHex(content) });
    this.#store.delete("end");
    // The last block stays because its number says how many were written.
    for (const [name] of [...this.#store.list({ prefix: "block:" })].slice(0, -1)) this.#store.delete(name);
    const draft: Draft = {
      first, lastKey, anchor: anchorOf(lastKey, quote.max_blocks), maxBlocks: quote.max_blocks, texts: [], sealing: false,
    };
    this.#draft = draft;
    this.#wake();
    void this.#write(order, draft);
    await this.ctx.storage.setAlarm(quote.deadline * 1_000);
    return undefined;
  }

  /** The locked blocks of one answer, one JSON object per line, from its first one and as they are written. */
  read(number: number): ReadableStream<Uint8Array> {
    const { readable, writable } = new IdentityTransformStream();
    // The buyer can leave at any time. The answer goes on and can be asked for again.
    this.#send(number, writable.getWriter()).catch(() => {});
    return readable;
  }

  /**
   * Reserves the turn to collect, keeps the voucher and only then gives the key it pays
   * for. With `last`, the buyer wants nothing else of this answer.
   */
  async pay(blocks: number, signature: Uint8Array, last = false): Promise<Refusal | { key: string }> {
    const sale = this.#store.get<Sale>("sale");
    if (!sale) return { error: NOT_STARTED, status: 409 };
    if (blocks > this.#written()) return { error: "that block is not written yet", status: 409 };
    const message = voucherMessage(this.env.NETWORK_PASSPHRASE, contractId, sale.channel, blocks);
    // A signature that the contract rejects is never paid, so it never gets a key.
    if (!(await contractAccepts(message, signature, sale.sessionKey))) {
      return { error: "the voucher is not valid", status: 422 };
    }
    const key = toHex(keyOf(await lastKeyOf(this.env, sale.quote), sale.quote.max_blocks, blocks));
    // Its key was already given, so sending it again needs no other turn and has no deadline.
    if (blocks <= this.#paid()) return { key };

    const refusal = await this.#reserve(sale.quote);
    if (refusal) return refusal;
    // Nothing waits from here on, so the turn is still there. The same voucher may have come twice.
    if (blocks > this.#paid()) {
      this.#store.put<Voucher>("voucher", { blocks, signature, receivedAt: Date.now() });
      this.#store.put(signatureName(blocks), signature);
      if (last) this.#end({ blocks: blocks + 1 - (this.#store.get<Asked>("asked")?.first ?? 1) });
      else void this.#seal();
    }
    return { key };
  }

  /**
   * Makes sure that the queue has a turn for this channel. One turn is enough for every
   * block paid until it comes. If it comes while this waits, the voucher was not there yet
   * and needs another one.
   */
  async #reserve({ deadline }: Quote): Promise<Refusal | undefined> {
    for (let tries = 0; tries < 4; tries++) {
      if (!this.#store.get<Sale>("sale")) return { error: NOT_STARTED, status: 409 };
      if (isTooLate(deadline)) return { error: TOO_LATE, status: 409 };
      if (this.#store.get<boolean>("reserved")) return undefined;
      const turns = this.#turns;
      const queue = this.env.CLAIM_QUEUE.getByName("provider");
      if (!(await queue.reserve(this.ctx.id.name!, deadline * 1_000, Date.now() + QUIET_MS))) break;
      if (turns === this.#turns && this.#store.get<Sale>("sale")) this.#store.put("reserved", true);
    }
    return { error: "no time left to collect this payment before the deadline", status: 409 };
  }

  /**
   * The queue calls this when the turn of this channel comes, and the turn is over unless
   * the buyer is still paying and it can wait. Returns nothing if there is nothing to collect.
   */
  async takeVoucher(urgent: boolean): Promise<{ claim: Claim; to?: string } | { later: number } | undefined> {
    const sale = this.#store.get<Sale>("sale");
    if (!sale) return undefined;
    const voucher = this.#store.get<Voucher>("voucher");
    const owed = voucher && voucher.blocks > (this.#store.get<number>("claimed") ?? 0);
    if (owed && !urgent && Date.now() < voucher.receivedAt + QUIET_MS) return { later: voucher.receivedAt + QUIET_MS };
    this.#turns++;
    this.#store.delete("reserved");
    if (!owed) return undefined;
    const { blocks, signature } = voucher;
    const key = keyOf(await lastKeyOf(this.env, sale.quote), sale.quote.max_blocks, blocks);
    const { channel: id, provider } = sale;
    // A contract, and not an account, is the payout contract of somebody else.
    return { claim: { id, blocks, signature, key }, ...(provider?.startsWith("C") && { to: provider }) };
  }

  /** The queue calls this when the payment is in a ledger. There is no hash if an earlier try had been paid. */
  async claimed(blocks: number, hash?: string): Promise<void> {
    this.#log("claimed", { blocks, hash });
    if (this.#store.get<Sale>("sale")) this.#store.put("claimed", Math.max(blocks, this.#store.get<number>("claimed") ?? 0));
  }

  /**
   * How the answers of this channel were paid. It changes nothing. The key of a block
   * that is not paid would open it for free, so the list comes from the saved signatures.
   */
  async payment(channel: Uint8Array): Promise<Payment | undefined> {
    const kept = this.#store.get<Sale>("sale") ?? this.#store.get<Kept>("kept");
    if (!kept || toHex(kept.channel) !== toHex(channel)) return undefined;
    const { quote } = kept;
    const signatures = [...this.#store.list<Uint8Array>({ prefix: "signature:" })];
    const lastKey = await lastKeyOf(this.env, quote);
    return {
      channel: kept.channel,
      provider: kept.provider ?? providerAddress(this.env),
      model: quote.model,
      price_per_block: quote.price_per_block,
      max_blocks: quote.max_blocks,
      deposit: String(BigInt(quote.price_per_block) * BigInt(quote.max_blocks)),
      anchor: anchorOf(lastKey, quote.max_blocks),
      deadline: quote.deadline,
      blocks: signatures.map(([name, signature]) => {
        const block = Number(name.slice("signature:".length));
        return { block, signature, key: keyOf(lastKey, quote.max_blocks, block) };
      }),
    };
  }

  /** At the deadline only the record of what was paid stays, and later that goes too. */
  override async alarm(): Promise<void> {
    const sale = this.#store.get<Sale>("sale");
    if (!sale) {
      const kept = this.#store.get<Kept>("kept");
      if (!kept) return;
      const until = kept.quote.deadline * 1_000 + KEPT_MS;
      return Date.now() < until ? this.ctx.storage.setAlarm(until) : this.ctx.storage.deleteAll();
    }
    if (Date.now() < sale.quote.deadline * 1_000) return this.ctx.storage.setAlarm(sale.quote.deadline * 1_000);
    const claimed = this.#store.get<number>("claimed") ?? 0;
    if (this.#paid() > claimed) this.#log("lost", { voucher: this.#paid(), claimed });
    this.#draft = undefined;
    const { quote, channel, provider } = sale;
    if ([...this.#store.list({ prefix: "signature:" })].length === 0) await this.ctx.storage.deleteAll();
    else {
      for (const [name] of [...this.#store.list()]) if (!name.startsWith("signature:")) this.#store.delete(name);
      this.#store.put<Kept>("kept", { quote, channel, ...(provider && { provider }) });
      await this.ctx.storage.setAlarm(quote.deadline * 1_000 + KEPT_MS);
    }
    this.#wake();
  }

  #problemWith({ terms, claimed_blocks }: Channel, quote: Quote, provider: string, anchor: Uint8Array): string | undefined {
    if (toHex(terms.anchor) !== toHex(anchor)) return "the channel has another anchor";
    if (terms.provider !== provider) return "the channel pays another provider";
    if (terms.token !== this.env.TOKEN) return "the channel pays with another token";
    if (terms.price_per_block !== BigInt(quote.price_per_block)) return "the channel has another price";
    if (terms.max_blocks !== quote.max_blocks) return "the channel has another number of blocks";
    if (terms.deadline !== BigInt(quote.deadline)) return "the channel has another deadline";
    if (claimed_blocks > 0) return "the channel was already used";
    if (isTooLate(quote.deadline)) return TOO_LATE;
    return undefined;
  }

  async #write({ quote, blocks, request }: Order, draft: Draft): Promise<void> {
    let error: string | undefined;
    try {
      const answer = "input" in request ? deliver(this.env, quote.model, request.input)
        : answerInBlocks(this.env.AI, quote.model, blocks, request.messages, request.temperature);
      let texts = 0;
      for await (const text of answer) {
        // The buyer is not interested anymore, so the model does not have to finish.
        if (this.#draft !== draft) return;
        draft.texts.push(text);
        texts++;
        void this.#seal();
      }
      if (texts === 0) error = "the model returned nothing";
    } catch (cause) {
      this.#log("nothing delivered", { product: quote.model, error: String(cause) });
      error = cause instanceof NotDelivered ? cause.message : isQuotaError(cause) ? QUOTA_USED_UP
        : "input" in request ? "the service failed" : "the model stopped";
    }
    draft.end = { ...(error && { error }) };
    void this.#seal();
    if (error === QUOTA_USED_UP) await this.env.FREE_QUOTA.getByName("today").markUsedUp();
  }

  /** Locks the next block if the one before it is paid, and ends the answer after the last one. */
  async #seal(): Promise<void> {
    const draft = this.#draft;
    if (!draft || draft.sealing) return;
    draft.sealing = true;
    const { lastKey, anchor, maxBlocks, texts } = draft;
    while (texts[0] !== undefined && this.#paid() >= this.#written()) {
      const block = this.#written() + 1;
      const sealed = await sealBlock(keyOf(lastKey, maxBlocks, block), anchor, block, texts[0]);
      if (this.#draft !== draft) return;
      this.#store.put(blockName(block), sealed);
      texts.shift();
      this.#wake();
    }
    draft.sealing = false;
    if (draft.end && texts.length === 0) this.#end({ blocks: this.#written() + 1 - draft.first, ...draft.end });
  }

  async #send(number: number, writer: WritableStreamDefaultWriter<Uint8Array>): Promise<void> {
    const line = (value: object) => writer.write(new TextEncoder().encode(`${JSON.stringify(value)}\n`));
    let end: End | undefined;
    for (let sent = 0; !end; ) {
      const asked = this.#store.get<Asked>("asked");
      if (asked?.number !== number) {
        end = { blocks: sent, error: "another question took its place" };
        break;
      }
      const block = asked.first + sent;
      const sealed = this.#store.get<Uint8Array>(blockName(block));
      if (sealed) {
        await line({ block, sealed: toHex(sealed) });
        sent++;
        continue;
      }
      end = this.#store.get<End>("end");
      if (end) break;
      if (this.#draft) await new Promise<void>((resolve) => this.#waiting.push(resolve));
      // The server restarted halfway. What was sent can still be paid, and the channel goes on.
      else this.#end({ blocks: sent, error: "the answer was interrupted" });
    }
    await line({ end });
    await writer.close();
  }

  #end(end: End): void {
    this.#store.put<End>("end", end);
    this.#draft = undefined;
    this.#wake();
  }

  #wake(): void {
    for (const resolve of this.#waiting.splice(0)) resolve();
  }

  /** The number of the last block that was locked, counted from the start of the channel. */
  #written(): number {
    let last = 0;
    for (const [name] of this.#store.list({ prefix: "block:" })) last = Number(name.slice("block:".length));
    return last;
  }

  #paid(): number {
    return this.#store.get<Voucher>("voucher")?.blocks ?? 0;
  }

  /** The history shows what each channel buys. Nobody waits for it, and the sale is good without it. */
  async #announce(channel: Uint8Array, product: string): Promise<void> {
    try {
      await this.env.HISTORY.getByName("all").sold(toHex(channel), product);
    } catch (error) {
      this.#log("not in the history", { error: String(error) });
    }
  }

  #log(event: string, details: object): void {
    console.log(JSON.stringify({ answer: this.ctx.id.name, event, ...details }));
  }
}

/** More than this does not fit in one stored value once it is locked. */
const MAX_DELIVERY = 1_900_000;

/** A service by its id: one of QuarkPay, or one that somebody else sells. */
export const findService = async (env: Env, id: string): Promise<Service | undefined> =>
  ownServices.find((service) => service.id === id) ?? (await env.MARKET.getByName("all").find(id));

/** One call, as the only block of its answer. A failure throws before there is anything to lock. */
async function* deliver(env: Env, id: string, input: Input): AsyncGenerator<string> {
  const own = ownServices.find((service) => service.id === id);
  const result = own ? { delivery: await own.call(env.AI, input, env.LOCAL_APIS === "yes") }
    : await env.MARKET.getByName("all").call(id, input);
  if ("error" in result) throw new NotDelivered(result.error);
  const text = writeDelivery(result.delivery);
  if (new TextEncoder().encode(text).length > MAX_DELIVERY) throw new NotDelivered("the result is too large");
  yield text;
}

const signatureName = (block: number) => `signature:${String(block).padStart(4, "0")}`;
const blockName = (block: number) => `block:${String(block).padStart(4, "0")}`;
