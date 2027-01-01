import { fromHex, toHex } from "../../protocol/hex.ts";

const SECONDS = 30 * 24 * 60 * 60;

const encoder = new TextEncoder();
const keyOf = (env: Env) => crypto.subtle.importKey(
  "raw", encoder.encode(env.QUOTE_SECRET), { name: "HMAC", hash: "SHA-256" }, false, ["sign", "verify"],
);
/** The same secret signs the quotes, so the first words keep one from passing as the other. */
const termsOf = (address: string, expires: number) => encoder.encode(JSON.stringify(["quarkpay/session/v1", address, expires]));

/** Lets a browser act for `address` without asking its wallet again. Nothing is stored. */
export async function newSession(env: Env, address: string): Promise<{ address: string; token: string; expires: number }> {
  const expires = Math.floor(Date.now() / 1_000) + SECONDS;
  const proof = await crypto.subtle.sign("HMAC", await keyOf(env), termsOf(address, expires));
  return { address, token: `${address}.${expires}.${toHex(new Uint8Array(proof))}`, expires };
}

/** Whose session came with the request. */
export async function addressOf(env: Env, request: Request): Promise<string | undefined> {
  const [, address, time, hex] = /^Bearer (G[A-Z2-7]{55})\.(\d{1,12})\.([0-9a-f]{64})$/.exec(request.headers.get("authorization") ?? "") ?? [];
  const proof = fromHex(hex, 32);
  const expires = Number(time);
  if (!address || !proof || expires * 1_000 <= Date.now()) return undefined;
  return (await crypto.subtle.verify("HMAC", await keyOf(env), new Uint8Array(proof), termsOf(address, expires))) ? address : undefined;
}
