import { Keypair } from "@stellar/stellar-sdk";
import { openBlock } from "../../protocol/block.ts";
import { calls, channelId, ContractError, type Channel, type Terms } from "../../protocol/channel.ts";
import { fromHex, toHex } from "../../protocol/hex.ts";
import { hashTimes } from "../../protocol/keychain.ts";
import { contentHash, signQuestion } from "../../protocol/question.ts";
import { type Input, requestHash } from "../../protocol/request.ts";
import { signVoucher } from "../../protocol/voucher.ts";
import { productOf, serviceOf } from "./catalog.ts";
import type { Provider } from "./data.ts";
import { Rejected } from "./errors.ts";
import { call, PASSPHRASE, pause, read, type Sent, type Wallet } from "./network.ts";

export interface Block {
  /** Its place in the channel, which is also how many blocks its voucher pays for. */
  number: number;
  /** What the AI sent: the text, locked. */
  sealed: string;
  /** Empty until its key arrives. */
  text?: string;
  /** The voucher signed for it. */
  signature?: string;
  /** What the AI gave for the voucher, once it passed the check. */
  key?: string;
}

export interface Purchase {
  stage: "quoting" | "opening" | "answering" | "finished" | "failed";
  channel?: string;
  /** The channel was already open, so this answer sent no transaction. */
  reused?: boolean;
  openTx?: string;
  /** The deposit still needs the signature of the wallet. This asks for it again. */
  sign?: () => void;
  price: bigint;
  /** Most blocks this answer can have. */
  maxBlocks: number;
  /** Blocks that the deposit of the channel pays for. */
  channelBlocks?: number;
  /** Blocks opened in the channel, with the answers before this one. */
  channelOpened?: number;
  /** The number of this question in the channel. */
  question?: number;
  /** Unix seconds. */
  deadline?: number;
  blocks: Block[];
  /** Blocks opened, which are the ones paid. */
  opened: number;
  /** Vouchers signed for this purchase, `carried` too: the most it can cost. */
  signed: number;
  /** The end of the answer before this one, which had to be paid for to go on. */
  carried?: string;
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
  /** The id of a model or of a service. */
  model: string;
  /** Most blocks of the answer. A service delivers one. */
  maxBlocks: number;
  /** Blocks to deposit for if a channel has to be opened. Just this answer when it is not given. */
  channelBlocks?: number;
  /** Most vouchers to sign, with the one that a stopped answer may have left pending. */
  budget?: number;
  /** How long a new channel lasts. What is left in it comes back after that. */
  seconds: number;
  /** For a model. */
  messages?: { role: "system" | "user" | "assistant"; content: string }[];
  temperature?: number;
  /** For a service, instead of messages. */
  input?: Input;
  /** Runs before a channel is opened, with the deposit it needs. */
  prepare?: (deposit: bigint) => Promise<void>;
  /**
   * Runs right before the deposit is sent. From then on it may be on Stellar even if the
   * network never says so, and this is all it takes to bring it back.
   */
  onDeposit?: (deposit: { channel: string; deadline: number }) => void;
  /** Runs before each block of the answer is paid, and the payment waits for it. */
  beforePaying?: () => Promise<void>;
}

interface Quote { price_per_block: string; max_blocks: number; deadline: number }

/**
 * A channel that can take more questions. The key that signs lives only in memory: when
 * it is lost the channel takes no more questions, and what is left in it comes back at
 * its deadline.
 */
export interface OpenChannel {
  id: Uint8Array;
  buyer: string;
  contract: string;
  server: string;
  model: string;
  quote: Quote;
  anchor: Uint8Array;
  session: Keypair;
  openTx?: string;
  /** Questions asked, to number the next one. */
  questions: number;
  /** Blocks opened, and the key of the last one. */
  opened: number;
  lastKey: Uint8Array;
  signed: number;
  /** A block that came and was not paid. The next answer starts after it. */
  unpaid?: { block: number; sealed: string };
  /** An answer is using it. */
  busy: boolean;
}

const TRIES = 4;
/** A channel with less time than this takes no more questions. */
const MIN_SECONDS = 120;
/** How far the deadline of a quote can be from the one asked for: the two clocks may differ. */
const CLOCK_SECONDS = 60;
/** How long the provider has to answer a request. */
const REPLY_MS = 30_000;
/** How long it has to give a key, which it already has. After that the key is looked for on the network too. */
const KEY_MS = 10_000;
/** How long an answer can go without a new block when nothing is left to pay. */
const SILENCE_MS = 60_000;
const SILENT = "The AI did not answer in time";

/** The provider said no. Asking for the same again would not change it. */
export class Refused extends Error {
  readonly status: number;
  readonly unpaid: OpenChannel["unpaid"];
  constructor(message: string, status: number, unpaid?: OpenChannel["unpaid"]) {
    super(message);
    this.status = status;
    this.unpaid = unpaid;
  }
}

/**
 * Every request here can be repeated, so a lost connection is tried again. A provider that
 * stays silent is not: `ms` covers the request and what `read` takes from the response.
 */
async function post<T>(path: string, body: unknown, ms: number, read: (response: Response) => T | Promise<T>): Promise<T> {
  for (let tries = 1; ; tries++) {
    const limit = new AbortController();
    const timer = setTimeout(() => limit.abort(new Error(SILENT)), ms);
    try {
      let response: Response;
      try {
        response = await fetch(path, {
          method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body), signal: limit.signal,
        });
      } catch (error) {
        if (limit.signal.aborted || tries === TRIES) throw error;
        await pause(1_000);
        continue;
      }
      if (response.ok) return await read(response);
      const { error, unpaid } = (await response.json().catch(() => ({}))) as { error?: string; unpaid?: OpenChannel["unpaid"] };
      throw new Refused(error ?? `The AI answered ${response.status}`, response.status, unpaid);
    } finally {
      clearTimeout(timer);
    }
  }
}

/** The JSON objects of an answer. The provider waits for each payment, so whoever stops paying has to `leave`. */
async function* lines(body: ReadableStream<Uint8Array>, leave: AbortSignal): AsyncGenerator<unknown> {
  const reader = body.getReader();
  const cancel = () => void reader.cancel().catch(() => undefined);
  leave.addEventListener("abort", cancel);
  if (leave.aborted) cancel();
  const decoder = new TextDecoder();
  let rest = "";
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (leave.aborted) return;
      rest += done ? "\n" : decoder.decode(value, { stream: true });
      const found = rest.split("\n");
      rest = found.pop() ?? "";
      for (const line of found) if (line) yield JSON.parse(line);
      if (done) return;
    }
  } finally {
    leave.removeEventListener("abort", cancel);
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

/** A free channel where the answer fits. */
export function findChannel(
  channels: OpenChannel[], { wallet, provider, server = "", model, maxBlocks }: Pick<Request, "wallet" | "provider" | "server" | "model" | "maxBlocks">,
): OpenChannel | undefined {
  const now = Date.now() / 1_000;
  const price = productOf(provider, model)?.price_per_block;
  return channels.find(({ busy, buyer, contract, quote, opened, unpaid, ...one }) =>
    !busy && buyer === wallet.address && contract === provider.contract && one.server === server && one.model === model
    && quote.price_per_block === price && quote.deadline - now >= MIN_SECONDS
    && quote.max_blocks - opened - (unpaid ? 1 : 0) >= maxBlocks);
}

function drop(channels: OpenChannel[], channel: OpenChannel): void {
  const index = channels.indexOf(channel);
  if (index >= 0) channels.splice(index, 1);
}

async function openChannel(request: Request, price: string, stop: AbortSignal, change: (part: Partial<Purchase>) => void): Promise<OpenChannel> {
  const { wallet, provider, server = "", model, maxBlocks, seconds } = request;
  const channelBlocks = Math.max(maxBlocks, Math.min(request.channelBlocks ?? maxBlocks, provider.max_channel_blocks));
  change({ stage: "quoting" });
  const { quote, anchor: anchorHex } = await post(
    `${server}/quotes`, { model, max_blocks: channelBlocks, seconds }, REPLY_MS,
    (response) => response.json() as Promise<{ quote: Quote; anchor: string }>,
  );
  if (quote.price_per_block !== price || quote.max_blocks !== channelBlocks) {
    throw new Error("The quote does not match the price shown, so nothing was paid");
  }
  // The deposit is locked until the deadline, so a provider cannot make it longer.
  const drift = quote.deadline - (Date.now() / 1_000 + seconds);
  if (!Number.isSafeInteger(quote.deadline) || Math.abs(drift) > CLOCK_SECONDS) {
    throw new Error("The quote does not have the deadline asked for, so nothing was paid");
  }
  const anchor = fromHex(anchorHex, 32);
  if (!anchor) throw new Error("The quote is not valid, so nothing was paid");
  const session = Keypair.random();
  const terms: Terms = {
    buyer: wallet.address,
    provider: serviceOf(provider, model)?.pay_to ?? provider.provider,
    token: provider.token,
    session_key: session.rawPublicKey(),
    anchor,
    price_per_block: BigInt(quote.price_per_block),
    max_blocks: quote.max_blocks,
    deadline: BigInt(quote.deadline),
  };
  await request.prepare?.(terms.price_per_block * BigInt(channelBlocks));
  change({ stage: "opening", deadline: quote.deadline, channelBlocks });
  request.onDeposit?.({ channel: toHex(channelId(terms)), deadline: quote.deadline });
  let openTx: string | undefined;
  const opened = await call(wallet, calls.open(provider.contract, terms), {
    stop,
    onSign: (sign) => change({ sign }),
    onHash: (hash) => {
      openTx = hash;
      change({ openTx });
    },
  });
  return {
    id: new Uint8Array(opened.value as Uint8Array), buyer: wallet.address, contract: provider.contract, server, model, quote, anchor,
    session, ...(openTx && { openTx }), questions: 0, opened: 0, lastKey: anchor, signed: 0, busy: true,
  };
}

/**
 * Buys one answer, in one of `channels` if it fits there and in a new one if not.
 * Blocks are paid in order: a voucher is signed only after the block before it opened,
 * so at most one block is at risk.
 */
export async function buy(
  request: Request, stop: AbortSignal, onChange: (purchase: Purchase) => void, channels: OpenChannel[] = [],
): Promise<void> {
  // The temperature is always sent, because the signature covers it.
  const { wallet, provider, server = "", model, messages = [], temperature = 0.6, input, budget = Infinity } = request;
  const price = productOf(provider, model)?.price_per_block;
  // What is asked for, and what the signature covers.
  const asked = input ? { input } : { messages, temperature };
  const content = input ? requestHash(model, input) : contentHash(model, messages, temperature);
  let purchase: Purchase = {
    stage: "quoting", price: BigInt(price ?? 0), maxBlocks: request.maxBlocks, blocks: [], opened: 0, signed: 0, keyMs: [],
  };
  const change = (part: Partial<Purchase>) => {
    purchase = { ...purchase, ...part };
    onChange(purchase);
  };

  /** Pays for a block and opens it. With `last`, the provider writes nothing else of that answer. */
  const open = async (channel: OpenChannel, block: number, sealed: string, last = false, tell?: (part: Partial<Block>) => void): Promise<string> => {
    const { id, quote, session, anchor } = channel;
    const signature = toHex(signVoucher(session, PASSPHRASE, provider.contract, id, block));
    if (block > channel.signed) {
      channel.signed = block;
      change({ signed: purchase.signed + 1 });
    }
    tell?.({ signature });
    const ask = () => post(
      `${server}/answers/${toHex(anchor)}/vouchers`, { blocks: block, signature, last }, KEY_MS,
      async (response) => fromHex(((await response.json()) as { key?: string }).key, 32),
    );
    const isNext = (candidate?: Uint8Array) => candidate && toHex(hashTimes(candidate, 1)) === toHex(channel.lastKey);
    const tryToPay = () => ask().catch((error: unknown) => {
      if (!(error instanceof Refused) || error.status !== 409) return undefined;
      // It did not take the voucher, so there is no key to wait for. The rest of this deposit
      // would be refused too, so the next question gets a new one.
      drop(channels, channel);
      throw new Error(`The AI did not take the payment (${error.message}). That block was not read or paid, ` +
        "and what was not spent of the deposit comes back at its deadline");
    });
    let key = await tryToPay();
    if (!isNext(key)) {
      // It has the voucher and gave no good key. To collect, it has to publish it.
      change({ searching: true });
      while (!isNext(key)) {
        if (Date.now() / 1_000 > quote.deadline) throw new Error("The AI never gave the key, and it was not paid for it");
        await pause(5_000);
        key = await publishedKey(wallet.address, provider.contract, id, block).catch(() => undefined);
        if (!isNext(key)) key = await tryToPay();
      }
      change({ searching: false });
    }
    channel.lastKey = key!;
    channel.opened = block;
    delete channel.unpaid;
    change({ channelOpened: block });
    tell?.({ key: toHex(key!) });
    try {
      return await openBlock(key!, anchor, block, fromHex(sealed, sealed.length / 2)!);
    } catch (error) {
      // The key is good and the text is not. This provider gets no more questions here.
      drop(channels, channel);
      throw error;
    }
  };

  /** Sends the question. If the answer before it left a block unpaid, that block is paid first. */
  const ask = async (channel: OpenChannel): Promise<Response> => {
    const payLast = async ({ block, sealed }: NonNullable<OpenChannel["unpaid"]>) =>
      change({ carried: await open(channel, block, sealed, true) });
    if (channel.unpaid) await payLast(channel.unpaid);
    for (let again = false; ; again = true) {
      const blocks = Math.min(request.maxBlocks, budget - purchase.signed, channel.quote.max_blocks - channel.opened);
      if (blocks < 1) throw new Refused("the channel does not have that many blocks left", 409);
      const question = { number: ++channel.questions, first: channel.opened + 1, blocks, content };
      change({ maxBlocks: blocks, question: question.number });
      try {
        return await post(`${server}/answers/${toHex(channel.anchor)}`, {
          quote: channel.quote, channel: toHex(channel.id), number: question.number, first_block: question.first, max_blocks: blocks,
          ...asked, signature: toHex(signQuestion(channel.session, PASSPHRASE, provider.contract, channel.id, question)),
        }, REPLY_MS, (response) => response);
      } catch (error) {
        // Its last block got lost on the way. Any other number would charge for blocks that never came.
        if (again || !(error instanceof Refused) || error.unpaid?.block !== channel.opened + 1) throw error;
        await payLast(error.unpaid);
      }
    }
  };

  let channel: OpenChannel | undefined;
  try {
    change({});
    if (!price) throw new Error("The quote does not match the price shown, so nothing was paid");
    const now = Date.now() / 1_000;
    for (const old of channels.filter(({ busy, quote }) => !busy && quote.deadline <= now)) drop(channels, old);
    // Taken before anything waits, so two answers never share a channel.
    channel = findChannel(channels, request);
    if (channel) channel.busy = true;
    let answer: Response | undefined;
    let askedAt = 0;
    while (!answer) {
      const reused = channel !== undefined;
      if (!channel) {
        channel = await openChannel(request, price, stop, change);
        channels.push(channel);
      }
      const { quote, openTx, opened } = channel;
      change({
        stage: "answering", channel: toHex(channel.id), reused, ...(openTx && { openTx }),
        deadline: quote.deadline, channelBlocks: quote.max_blocks, channelOpened: opened,
      });
      // The channel is there for the next question.
      if (stop.aborted) return change({ stage: "finished", stopped: true });
      askedAt = performance.now();
      try {
        answer = await ask(channel);
      } catch (error) {
        const refused = error instanceof Refused && (error.status === 409 || error.status === 422);
        if (!reused || !refused || stop.aborted) throw error;
        drop(channels, channel);
        channel = undefined;
      }
    }

    const current = channel!;
    const first = current.opened + 1;
    let paying = Promise.resolve();
    let failure: unknown;
    const failed = new AbortController();
    let ended = false;
    let endError: string | undefined;
    // The provider is only late while it is its turn: not while a block is being paid.
    let unsettled = 0;
    let silence: ReturnType<typeof setTimeout> | undefined;
    const listen = () => {
      clearTimeout(silence);
      if (unsettled || ended) return;
      silence = setTimeout(() => {
        failure ??= new Error(SILENT);
        failed.abort();
      }, SILENCE_MS);
    };
    listen();
    try {
      for await (const line of lines(answer.body!, AbortSignal.any([stop, failed.signal]))) {
        const { block, sealed, end } = line as { block?: number; sealed?: string; end?: { blocks: number; error?: string } };
        if (end) {
          ended = true;
          listen();
          // What came before the error is still good, so it is paid and opened.
          endError = end.error;
        } else if (block && sealed) {
          const index = purchase.blocks.length;
          if (block !== first + index || index >= purchase.maxBlocks) {
            failure ??= new Error("The AI sent a block that was not asked for");
            drop(channels, current);
            break;
          }
          change({
            firstBlockMs: purchase.firstBlockMs ?? performance.now() - askedAt,
            blocks: [...purchase.blocks, { number: block, sealed }],
          });
          unsettled++;
          listen();
          paying = paying.then(async () => {
            if (!stop.aborted && !failure) await request.beforePaying?.();
            if (stop.aborted || failure) {
              current.unpaid ??= { block, sealed };
              return;
            }
            const started = performance.now();
            const update = (part: Partial<Block>) => purchase.blocks.map((one, position) => (position === index ? { ...one, ...part } : one));
            const text = await open(current, block, sealed, false, (part) => change({ blocks: update(part) }));
            change({
              opened: index + 1,
              keyMs: [...purchase.keyMs, performance.now() - started],
              blocks: update({ text }),
            });
          }).catch((error: unknown) => {
            failure ??= error;
            failed.abort();
          }).finally(() => {
            unsettled--;
            listen();
          });
        }
        if (stop.aborted || failure) break;
      }
    } catch (error) {
      // The connection was cut. A payment may still be on its way, and the channel is busy until it ends.
      failure ??= error;
    }
    await paying;
    clearTimeout(silence);
    if (failure) throw failure;
    if (endError) throw new Error(endError);
    if (!ended && !stop.aborted) throw new Error("The AI stopped before finishing");
    change({ stage: "finished", stopped: purchase.opened < purchase.blocks.length || (stop.aborted && !ended) });
  } catch (error) {
    // Cancelled before the deposit was signed: nothing went wrong and nothing was sent.
    const cancelled = purchase.stage === "opening" && stop.aborted && error === stop.reason;
    change({ stage: "failed", searching: false, error: cancelled ? undefined : error });
  } finally {
    if (channel) channel.busy = false;
  }
}
