const NONCE_BYTES = 12;

/** Locks the text of `block`. Only the key of that block opens it. */
export async function sealBlock(key: Uint8Array, anchor: Uint8Array, block: number, text: string): Promise<Uint8Array> {
  const iv = crypto.getRandomValues(new Uint8Array(NONCE_BYTES));
  const cipher = await cipherKey(key, anchor, block);
  const locked = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, cipher, new TextEncoder().encode(text));
  const sealed = new Uint8Array(NONCE_BYTES + locked.byteLength);
  sealed.set(iv);
  sealed.set(new Uint8Array(locked), NONCE_BYTES);
  return sealed;
}

/** Throws if the key is not the one of this block, or if a single byte changed. */
export async function openBlock(key: Uint8Array, anchor: Uint8Array, block: number, sealed: Uint8Array): Promise<string> {
  const iv = sealed.slice(0, NONCE_BYTES);
  const cipher = await cipherKey(key, anchor, block);
  const text = await crypto.subtle.decrypt({ name: "AES-GCM", iv }, cipher, sealed.slice(NONCE_BYTES));
  return new TextDecoder().decode(text);
}

/**
 * HKDF, and not a plain SHA-256 of the key: that hash is the previous key of the
 * chain, which the buyer already has.
 */
async function cipherKey(key: Uint8Array, anchor: Uint8Array, block: number): Promise<CryptoKey> {
  const secret = await crypto.subtle.importKey("raw", key.slice(), "HKDF", false, ["deriveKey"]);
  const info = new TextEncoder().encode(`quarkpay/block/v1/${block}`);
  return crypto.subtle.deriveKey(
    { name: "HKDF", hash: "SHA-256", salt: anchor.slice(), info },
    secret,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"],
  );
}
