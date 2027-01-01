import { anchorOf } from "../../protocol/keychain.ts";
import { MAX_CHANNEL_BLOCKS } from "./models.ts";

/** Everything a price depends on. Changing any field leads to another anchor. */
export interface Quote {
  /** 16 random bytes in hex, so no two quotes share a chain. */
  id: string;
  /** The id of a model or of a service. */
  model: string;
  price_per_block: string;
  /** Of the whole channel. */
  max_blocks: number;
  /** Unix time in seconds. The channel must use this same deadline. */
  deadline: number;
}

const MIN_SECONDS = 120;
const MAX_SECONDS = 3_600;

/** Of a model or of a service: both have an id and the price of a block. */
export function newQuote(
  { id, price_per_block }: { id: string; price_per_block: bigint }, maxBlocks: unknown, seconds: unknown = 900,
): Quote | undefined {
  if (!isBetween(maxBlocks, 1, MAX_CHANNEL_BLOCKS)) return undefined;
  if (!isBetween(seconds, MIN_SECONDS, MAX_SECONDS)) return undefined;
  return {
    id: crypto.randomUUID().replaceAll("-", ""),
    model: id,
    price_per_block: price_per_block.toString(),
    max_blocks: maxBlocks,
    deadline: Math.floor(Date.now() / 1_000) + seconds,
  };
}

/**
 * The last key of the chain comes from the secret and the quote itself. No quote is
 * stored: one that was changed gives another anchor, and does not match its channel.
 */
export async function lastKeyOf(env: Env, quote: Quote): Promise<Uint8Array> {
  const encoder = new TextEncoder();
  const secret = await crypto.subtle.importKey(
    "raw", encoder.encode(env.QUOTE_SECRET), { name: "HMAC", hash: "SHA-256" }, false, ["sign"],
  );
  const { id, model, price_per_block, max_blocks, deadline } = quote;
  const terms = JSON.stringify(["quarkpay/quote/v1", id, model, price_per_block, max_blocks, deadline]);
  return new Uint8Array(await crypto.subtle.sign("HMAC", secret, encoder.encode(terms)));
}

export const anchorOfQuote = async (env: Env, quote: Quote) =>
  anchorOf(await lastKeyOf(env, quote), quote.max_blocks);

export function parseQuote(value: unknown): Quote | undefined {
  if (typeof value !== "object" || value === null) return undefined;
  const { id, model, price_per_block, max_blocks, deadline } = value as Record<string, unknown>;
  if (typeof id !== "string" || typeof model !== "string" || typeof price_per_block !== "string") return undefined;
  if (!isBetween(max_blocks, 1, MAX_CHANNEL_BLOCKS) || !isBetween(deadline, 1, Number.MAX_SAFE_INTEGER)) return undefined;
  return { id, model, price_per_block, max_blocks, deadline };
}

export const isBetween = (value: unknown, min: number, max: number): value is number =>
  Number.isInteger(value) && (value as number) >= min && (value as number) <= max;
