import { DurableObject } from "cloudflare:workers";
import { sealBlock } from "../../protocol/block.ts";
import { type Channel, ContractError } from "../../protocol/channel.ts";
import { toHex } from "../../protocol/hex.ts";
import { anchorOf, keyOf } from "../../protocol/keychain.ts";
import { contractAccepts } from "../../protocol/signature.ts";
import { voucherMessage } from "../../protocol/voucher.ts";
import { isQuotaError, QUOTA_USED_UP } from "./free-quota.ts";
import { answerInBlocks, type Message } from "./models.ts";
import { lastKeyOf, type Quote } from "./quote.ts";
import { contractId, providerAddress, readChannel, Rejected } from "./stellar.ts";

export interface Order {
  quote: Quote;
  channel: Uint8Array;
  messages: Message[];
  temperature: number;
}

/** The part of an order that is stored. The question is not. */
interface Sale {
  quote: Quote;
  channel: Uint8Array;
  sessionKey: Uint8Array;
}
interface Voucher {
  blocks: number;
  signature: Uint8Array;
  receivedAt: number;
}
interface End {
  blocks: number;
  error?: string;
}
export type Refusal = { error: string; status: 409 | 422 };

/** How long the buyer can be quiet before the provider collects what it has. */
const QUIET_MS = 30_000;
/** Time kept free before the deadline: a claim takes about 5 seconds, plus its turn. */
const MARGIN_MS = 60_000;
const RETRY_MS = 5_000;

/**
 * One answer for one channel. There is an instance per anchor, so a chain is never
 * used twice: the keys published in one channel would open the other for free.
 *
 * It returns a key as soon as it has the voucher that pays for it, and collects the
 * newest voucher later, in a single transaction. The alarm does it even if nobody
 * calls the server again.
 */
export class Answer extends DurableObject<Env> {
  #store = this.ctx.storage.kv;
  #writing = false;
  #waiting: (() => void)[] = [];

  /** Checks on chain that the channel can pay, and starts the model once. */
  async start(order: Order): Promise<Refusal | undefined> {
    const taken = () => {
      const sale = this.#store.get<Sale>("sale");
      return sale && { sameChannel: toHex(sale.channel) === toHex(order.channel) };
    };
    if (!taken()) {
      let channel: Channel;
      try {
        channel = await readChannel(this.env, order.channel);
      } catch (error) {
        // An error loses its class on the way back to the Worker.
        if (error instanceof Rejected) return { error: error.message, status: 422 };
        throw error;
      }
      const lastKey = await lastKeyOf(this.env, order.quote);
      const problem = this.#problemWith(channel, order.quote, anchorOf(lastKey, order.quote.max_blocks));
      if (problem) return { error: problem, status: 422 };
      // Another request may have started the answer while this one was reading.
      if (!taken()) {
        this.#store.put<Sale>("sale", {
          quote: order.quote, channel: order.channel, sessionKey: channel.terms.session_key,
        });
        await this.#schedule();
        this.#writing = true;
        void this.#write(order, lastKey);
      }
    }
    return taken()?.sameChannel ? undefined : { error: "this quote already has a channel", status: 409 };
  }

  /** The locked blocks, one JSON object per line, from the first one and as they are written. */
  read(): ReadableStream<Uint8Array> {
    const { readable, writable } = new IdentityTransformStream();
    // The buyer can leave at any time. The answer goes on and can be asked for again.
    this.#send(writable.getWriter()).catch(() => {});
    return readable;
  }

  /** Keeps the voucher first and only then gives the key it pays for. */
  async pay(blocks: number, signature: Uint8Array): Promise<Refusal | { key: string }> {
    const sale = this.#store.get<Sale>("sale");
    if (!sale) return { error: "this answer has not started", status: 409 };
    if (blocks > this.#written()) return { error: "that block is not written yet", status: 409 };
    if (Date.now() > sale.quote.deadline * 1_000 - MARGIN_MS) return { error: "too close to the deadline", status: 409 };
    const message = voucherMessage(this.env.NETWORK_PASSPHRASE, contractId, sale.channel, blocks);
    // A signature that the contract rejects is never paid, so it never gets a key.
    if (!(await contractAccepts(message, signature, sale.sessionKey))) {
      return { error: "the voucher is not valid", status: 422 };
    }

    const lastKey = await lastKeyOf(this.env, sale.quote);
    if (blocks > (this.#store.get<Voucher>("voucher")?.blocks ?? 0)) {
      this.#store.put<Voucher>("voucher", { blocks, signature, receivedAt: Date.now() });
      await this.#schedule();
    }
    return { key: toHex(keyOf(lastKey, sale.quote.max_blocks, blocks)) };
  }

  override async alarm(): Promise<void> {
    const sale = this.#store.get<Sale>("sale");
    if (!sale) return;
    const voucher = this.#store.get<Voucher>("voucher");
    const claimed = this.#store.get<number>("claimed") ?? 0;
    const owed = voucher && voucher.blocks > claimed;
    if (Date.now() >= sale.quote.deadline * 1_000) {
      if (owed) this.#log("lost", { voucher: voucher.blocks, claimed });
      await this.ctx.storage.deleteAll();
      return;
    }
    if (owed && Date.now() >= this.#collectAt(sale, voucher)) {
      try {
        await this.#collect(sale, voucher);
      } catch (error) {
        this.#log("claim failed, trying again", { error: String(error) });
        await this.ctx.storage.setAlarm(Date.now() + RETRY_MS);
        return;
      }
    }
    await this.#schedule();
  }

  async #collect(sale: Sale, voucher: Voucher): Promise<void> {
    const { blocks, signature } = voucher;
    const key = keyOf(await lastKeyOf(this.env, sale.quote), sale.quote.max_blocks, blocks);
    const outcome = await this.env.CLAIM_QUEUE.getByName("provider").claim({ id: sale.channel, blocks, signature, key });
    // "Nothing to claim" means that an earlier try was paid and its reply got lost.
    if ("error" in outcome && outcome.code !== ContractError.NothingToClaim) throw new Error(outcome.error);
    this.#store.put("claimed", blocks);
    this.#log("claimed", { blocks, hash: "hash" in outcome ? outcome.hash : undefined });
  }

  /** The next moment with something to do: collect, or delete everything at the deadline. */
  async #schedule(): Promise<void> {
    const sale = this.#store.get<Sale>("sale");
    if (!sale) return;
    const voucher = this.#store.get<Voucher>("voucher");
    const owed = voucher && voucher.blocks > (this.#store.get<number>("claimed") ?? 0);
    await this.ctx.storage.setAlarm(owed ? this.#collectAt(sale, voucher) : sale.quote.deadline * 1_000);
  }

  #collectAt(sale: Sale, voucher: Voucher): number {
    if (this.#store.get<End>("end")?.blocks === voucher.blocks) return Date.now();
    return Math.min(voucher.receivedAt + QUIET_MS, sale.quote.deadline * 1_000 - MARGIN_MS);
  }

  #problemWith({ terms, claimed_blocks }: Channel, quote: Quote, anchor: Uint8Array): string | undefined {
    if (toHex(terms.anchor) !== toHex(anchor)) return "the channel has another anchor";
    if (terms.provider !== providerAddress(this.env)) return "the channel pays another provider";
    if (terms.token !== this.env.TOKEN) return "the channel pays with another token";
    if (terms.price_per_block !== BigInt(quote.price_per_block)) return "the channel has another price";
    if (terms.max_blocks !== quote.max_blocks) return "the channel has another number of blocks";
    if (terms.deadline !== BigInt(quote.deadline)) return "the channel has another deadline";
    if (claimed_blocks > 0) return "the channel was already used";
    if (Date.now() > quote.deadline * 1_000 - MARGIN_MS) return "too close to the deadline";
    return undefined;
  }

  async #write({ quote, messages, temperature }: Order, lastKey: Uint8Array): Promise<void> {
    const anchor = anchorOf(lastKey, quote.max_blocks);
    let blocks = 0;
    let error: string | undefined;
    try {
      for await (const text of answerInBlocks(this.env.AI, quote.model, quote.max_blocks, messages, temperature)) {
        const key = keyOf(lastKey, quote.max_blocks, blocks + 1);
        this.#store.put(blockName(blocks + 1), await sealBlock(key, anchor, blocks + 1, text));
        blocks++;
        this.#wake();
      }
      if (blocks === 0) error = "the model returned nothing";
    } catch (cause) {
      this.#log("model failed", { error: String(cause) });
      error = isQuotaError(cause) ? QUOTA_USED_UP : "the model stopped";
    }
    this.#end({ blocks, ...(error && { error }) });
    await this.#schedule();
    if (error === QUOTA_USED_UP) await this.env.FREE_QUOTA.getByName("today").markUsedUp();
  }

  async #send(writer: WritableStreamDefaultWriter<Uint8Array>): Promise<void> {
    const line = (value: object) => writer.write(new TextEncoder().encode(`${JSON.stringify(value)}\n`));
    for (let block = 1; ; ) {
      const sealed = this.#store.get<Uint8Array>(blockName(block));
      const end = this.#store.get<End>("end");
      if (sealed) await line({ block: block++, sealed: toHex(sealed) });
      else if (end) break;
      else if (this.#writing) await new Promise<void>((resolve) => this.#waiting.push(resolve));
      // The server restarted halfway. What is written can still be bought.
      else this.#end({ blocks: block - 1, error: "the answer was interrupted" });
    }
    await line({ end: this.#store.get<End>("end") });
    await writer.close();
  }

  #end(end: End): void {
    this.#store.put<End>("end", end);
    this.#writing = false;
    this.#wake();
  }

  #wake(): void {
    for (const resolve of this.#waiting.splice(0)) resolve();
  }

  #written(): number {
    let blocks = 0;
    for (const _ of this.#store.list({ prefix: "block:" })) blocks++;
    return blocks;
  }

  #log(event: string, details: object): void {
    console.log(JSON.stringify({ answer: this.ctx.id.name, event, ...details }));
  }
}

const blockName = (block: number) => `block:${String(block).padStart(4, "0")}`;
