// Only for tests: signatures that a dishonest buyer can make on purpose.
import { createHash, randomBytes } from "node:crypto";
import { Point } from "@noble/ed25519";

const ORDER = Point.CURVE().n;
/** A point of order 8. Added to another point, it disappears when a check multiplies by 8. */
const TORSION = Point.fromHex("26e8958fc2b227b045c3f489f2ef98f0d5dfac05d3c63339b13802886d53fc05");

export interface Forged {
  key: Uint8Array;
  signature: Uint8Array;
}

const numberOf = (bytes: Uint8Array) => BigInt(`0x${Buffer.from(bytes).reverse().toString("hex")}`);
const bytesOf = (value: bigint) => Buffer.from(value.toString(16).padStart(64, "0"), "hex").reverse();
const random = () => (numberOf(randomBytes(32)) % (ORDER - 1n)) + 1n;

/**
 * Signs like Ed25519, with a point of order 8 added to the key, to R or to both.
 * `accept` picks among the possible signatures by the hash, modulo 8.
 */
function forge(message: Uint8Array, inKey: boolean, inR: boolean, accept: (hash: bigint) => boolean): Forged {
  const secret = random();
  const key = Point.BASE.multiply(secret).add(inKey ? TORSION : Point.ZERO).toBytes();
  for (;;) {
    const nonce = random();
    const r = Point.BASE.multiply(nonce).add(inR ? TORSION : Point.ZERO).toBytes();
    const hash = hashOf(r, key, message);
    if (accept(hash % 8n)) return { key, signature: join(r, nonce + hash * secret) };
  }
}

/** R is the zero point, so the equation holds even without multiplying by 8. */
function forgeZeroR(message: Uint8Array): Forged {
  const secret = random();
  const key = Point.BASE.multiply(secret).toBytes();
  const r = Point.ZERO.toBytes();
  return { key, signature: join(r, hashOf(r, key, message) * secret) };
}

const hashOf = (...parts: Uint8Array[]) =>
  numberOf(createHash("sha512").update(Buffer.concat(parts)).digest()) % ORDER;
const join = (r: Uint8Array, s: bigint) => new Uint8Array(Buffer.concat([r, bytesOf(s % ORDER)]));

/** The SDK accepts all of these and `ed25519_verify`, in the contract, rejects them. */
export const forgeries: Record<string, (message: Uint8Array) => Forged> = {
  "mixed order session key": (message) => forge(message, true, false, (hash) => hash !== 0n),
  "mixed order R": (message) => forge(message, false, true, () => true),
  "mixed order session key and R": (message) => forge(message, true, true, (hash) => hash !== 7n),
  "zero R": forgeZeroR,
};

/** Odd signatures where the extra points cancel out. The contract does pay these. */
export const oddButPaid: Record<string, (message: Uint8Array) => Forged> = {
  "mixed order session key that cancels out": (message) => forge(message, true, false, (hash) => hash === 0n),
  "mixed order session key and R that cancel out": (message) => forge(message, true, true, (hash) => hash === 7n),
};
