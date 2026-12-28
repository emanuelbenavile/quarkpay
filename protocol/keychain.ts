import { hash } from "@stellar/stellar-sdk";

/** A new secret for one channel. Everything else is hashed from it. */
export function newLastKey(): Uint8Array {
  return crypto.getRandomValues(new Uint8Array(32));
}

/**
 * The key of `block`, counting from 1. The chain runs backwards from the last
 * key, so a key gives away the earlier ones and never the next one.
 */
export function keyOf(lastKey: Uint8Array, maxBlocks: number, block: number): Uint8Array {
  if (!Number.isInteger(block) || block < 1 || block > maxBlocks) {
    throw new RangeError(`block ${block} is not between 1 and ${maxBlocks}`);
  }
  return hashTimes(lastKey, maxBlocks - block);
}

/** The public end of the chain, which the buyer writes in the channel. */
export function anchorOf(lastKey: Uint8Array, maxBlocks: number): Uint8Array {
  return hashTimes(lastKey, maxBlocks);
}

export function hashTimes(value: Uint8Array, times: number): Uint8Array {
  let result = value;
  for (let i = 0; i < times; i++) result = hash(result);
  return result;
}
