import { Point } from "@noble/ed25519";

const ORDER = Point.CURVE().n;

/**
 * Says if `ed25519_verify`, in the contract, would accept this signature.
 *
 * `verify` in the Stellar SDK is not enough. It multiplies the equation by 8, which
 * hides points of small order added to the key or to R. The contract compares the
 * exact bytes of R, so a buyer could get a key with a voucher that is never paid.
 * These are the steps of `verify_strict` in ed25519-dalek, the one that Soroban uses.
 */
export async function contractAccepts(
  message: Uint8Array, signature: Uint8Array, publicKey: Uint8Array,
): Promise<boolean> {
  if (signature.length !== 64 || publicKey.length !== 32) return false;
  const r = signature.slice(0, 32);
  const s = numberOf(signature.slice(32));
  if (s >= ORDER) return false;
  let key: Point;
  try {
    // `true` reads the same encodings as dalek, which does not ask for the shortest one.
    key = Point.fromBytes(publicKey, true);
  } catch {
    return false;
  }
  const signed = new Uint8Array(64 + message.length);
  signed.set(r);
  signed.set(publicKey, 32);
  signed.set(message, 64);
  const hash = numberOf(new Uint8Array(await crypto.subtle.digest("SHA-512", signed))) % ORDER;
  // `false` allows a zero, and is faster. Nothing here is secret.
  const expected = Point.BASE.multiply(s, false).subtract(key.multiply(hash, false));
  if (key.isSmallOrder() || expected.isSmallOrder()) return false;
  return expected.toBytes().every((byte, i) => byte === r[i]);
}

const numberOf = (littleEndian: Uint8Array) =>
  littleEndian.reduceRight((total, byte) => (total << 8n) | BigInt(byte), 0n);
