import { Keypair } from "@stellar/stellar-sdk";
import { openBlock } from "../../protocol/block.ts";
import { calls, ContractError, type Channel, type Terms } from "../../protocol/channel.ts";
import { fromHex, toHex } from "../../protocol/hex.ts";
import { hashTimes } from "../../protocol/keychain.ts";
import { signVoucher } from "../../protocol/voucher.ts";
import type { Provider } from "./data.ts";
import { Rejected } from "./errors.ts";
import { call, PASSPHRASE, pause, read, type Sent, type Wallet } from "./network.ts";

export interface Block {
  /** What the AI sent: the text, locked. */
  sealed: string;
  /** Empty until its key arrives. */
  text?: string;
}

export interface Purchase {
  stage: "quoting" | "opening" | "answering" | "finished" | "failed";
  channel?: string;
  openTx?: string;
  price: bigint;
  maxBlocks: number;
  /** Unix seconds. */
  deadline?: number;
  blocks: Block[];
  /** Blocks opened, which are the ones paid. */
  opened: number;
  /** Vouchers signed: the most the provider can collect. */
  signed: number;
  /** The AI kept a key, so the page is looking for it on the network. */
  searching?: boolean;
  stopped?: boolean;
  error?: unknown;
  firstBlockMs?: number;
  keyMs: number[];
}

export interface Request {
  wallet: Wallet;
  provider: Provider;
  /** Where the provider answers. This same website when it is not given. */
  server?: string;
  model: string;
  maxBlocks: number;
  /** How long the provider has to answer and to collect. */
  seconds: number;
  messages: { role: "system" | "user" | "assistant"; content: string }[];
  temperature?: number;
}

interface Quote { quote: { price_per_block: string; max_blocks: number; deadline: number }; anchor: string }

const TRIES = 4;

/** Every request here can be repeated, so a lost connection is tried again. */
async function post(path: string, body: unknown): Promise<Response> {
  for (let tries = 1; ; tries++) {
    let response: Response;
    try {
      response = await fetch(path, {
        method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body),
      });
    } catch (error) {
      if (tries === TRIES) throw error;
      await pause(1_000);
      continue;
    }
    if (response.ok) return response;
    const { error } = (await response.json().catch(() => ({}))) as { error?: string };
    throw new Error(error ?? `The AI answered ${response.status}`);
  }
}

async function* lines(body: ReadableStream<Uint8Array>): AsyncGenerator<unknown> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let rest = "";
  try {
    for (;;) {
      const { done, value } = await reader.read();
      rest += done ? "\n" : decoder.decode(value, { stream: true });
      const found = rest.split("\n");
      rest = found.pop() ?? "";
      for (const line of found) if (line) yield JSON.parse(line);
      if (done) return;
    }
  } finally {
    // Also when nobody wants the rest of the answer.
    await reader.cancel().catch(() => undefined);
  }
}

/** The key of `block`, if the provider already published it by collecting. */
export async function publishedKey(address: string, contract: string, id: Uint8Array, block: number): Promise<Uint8Array | undefined> {
  const { last_key, claimed_blocks } = (await read(address, calls.get(contract, id))) as Channel;
  return claimed_blocks >= block ? hashTimes(new Uint8Array(last_key), claimed_blocks - block) : undefined;
}

/** From the deadline on, brings back what was not claimed. */
export async function recover(wallet: Wallet, contract: string, channel: string): Promise<Sent> {
  const id = fromHex(channel, 32)!;
  for (let tries = 1; ; tries++) {
    try {
      return await call(wallet, calls.recover(contract, id));
    } catch (error) {
      // The ledger's clock runs a few seconds behind this one.
      if (!(error instanceof Rejected) || error.code !== ContractError.NotExpired || tries === 8) throw error;
      await pause(3_000);
    }
  }
}

/**
 * Buys one answer. Blocks are shown as they come and paid in order: a voucher is
 * signed only after the block before it opened, so at most one block is at risk.
 */
export async function buy(request: Request, stop: AbortSignal, onChange: (purchase: Purchase) => void): Promise<void> {
  const { wallet, provider, server = "", model, messages, temperature } = request;
  let purchase: Purchase = {
    stage: "quoting", price: 0n, maxBlocks: request.maxBlocks, blocks: [], opened: 0, signed: 0, keyMs: [],
  };
  const change = (part: Partial<Purchase>) => {
    purchase = { ...purchase, ...part };
    onChange(purchase);
  };
  change({});

  try {
    const quoted = await post(`${server}/quotes`, { model, max_blocks: request.maxBlocks, seconds: request.seconds });
    const { quote, anchor } = (await quoted.json()) as Quote;
    const listed = provider.models.find(({ id }) => id === model);
    if (quote.price_per_block !== listed?.price_per_block || quote.max_blocks !== request.maxBlocks) {
      throw new Error("The quote does not match the price shown, so nothing was paid");
    }
    const anchorBytes = fromHex(anchor, 32);
    if (!anchorBytes) throw new Error("The quote is not valid, so nothing was paid");
    const session = Keypair.random();
    const terms: Terms = {
      buyer: wallet.address,
      provider: provider.provider,
      token: provider.token,
      session_key: session.rawPublicKey(),
      anchor: anchorBytes,
      price_per_block: BigInt(quote.price_per_block),
      max_blocks: quote.max_blocks,
      deadline: BigInt(quote.deadline),
    };
    change({ stage: "opening", price: terms.price_per_block, deadline: quote.deadline });
    const opened = await call(wallet, calls.open(provider.contract, terms), (openTx) => change({ openTx }));
    const id = new Uint8Array(opened.value as Uint8Array);
    const channel = toHex(id);
    change({ stage: "answering", channel });

    const asked = performance.now();
    const answer = await post(`${server}/answers/${anchor}`, { quote, channel, messages, temperature });
    const path = `${server}/answers/${anchor}/vouchers`;
    let previous = anchorBytes;

    const open = async (n: number, sealed: string) => {
      const started = performance.now();
      const signature = toHex(signVoucher(session, PASSPHRASE, provider.contract, id, n));
      change({ signed: n });
      let key: Uint8Array | undefined;
      try {
        const response = (await (await post(path, { blocks: n, signature })).json()) as { key?: string };
        key = fromHex(response.key, 32);
      } catch {
        key = undefined;
      }
      const isNext = (candidate?: Uint8Array) => candidate && toHex(hashTimes(candidate, 1)) === toHex(previous);
      if (!isNext(key)) {
        // It has the voucher and gave no good key. To collect, it has to publish it.
        change({ searching: true });
        while (!isNext(key)) {
          if (Date.now() / 1_000 > quote.deadline) throw new Error("The AI never gave the key, and it was not paid for it");
          await pause(5_000);
          key = await publishedKey(wallet.address, provider.contract, id, n).catch(() => undefined);
        }
        change({ searching: false });
      }
      const text = await openBlock(key!, anchorBytes, n, fromHex(sealed, sealed.length / 2)!);
      previous = key!;
      change({
        opened: n,
        keyMs: [...purchase.keyMs, performance.now() - started],
        blocks: purchase.blocks.map((block, index) => (index === n - 1 ? { ...block, text } : block)),
      });
    };

    let paying = Promise.resolve();
    let failure: unknown;
    let ended = false;
    for await (const line of lines(answer.body!)) {
      const { block, sealed, end } = line as { block?: number; sealed?: string; end?: { blocks: number; error?: string } };
      if (end) {
        ended = true;
        if (end.error) failure ??= new Error(end.error);
      } else if (block && sealed) {
        change({
          firstBlockMs: purchase.firstBlockMs ?? performance.now() - asked,
          blocks: [...purchase.blocks, { sealed }],
        });
        paying = paying.then(() => {
          if (!stop.aborted && !failure) return open(block, sealed);
        }).catch((error: unknown) => { failure ??= error; });
      }
      if (stop.aborted || failure) break;
    }
    await paying;
    if (failure) throw failure;
    if (!ended && !stop.aborted) throw new Error("The AI stopped before finishing");
    change({ stage: "finished", stopped: purchase.opened < purchase.blocks.length || (stop.aborted && !ended) });
  } catch (error) {
    change({ stage: "failed", searching: false, error });
  }
}
