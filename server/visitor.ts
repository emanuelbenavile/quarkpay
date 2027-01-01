// Somebody who signs in to the simulated server.
import { Keypair, TransactionBuilder } from "@stellar/stellar-sdk";
import { signInFor } from "../protocol/sign-in.ts";
import { PASSPHRASE, type World } from "./simulated.ts";

export function signed(keys: Keypair, text = signInFor(keys.publicKey(), PASSPHRASE), passphrase: string = PASSPHRASE): string {
  const transaction = TransactionBuilder.fromXDR(text, passphrase);
  transaction.sign(keys);
  return transaction.toXDR();
}

export const signIn = (world: World, transaction: unknown) =>
  world.fetch("/sessions", { method: "POST", body: JSON.stringify({ transaction }) });

/** Calls the server as the account of `keys`. */
export async function visitor(world: World, keys = Keypair.random()) {
  const { token } = (await (await signIn(world, signed(keys))).json()) as { token: string };
  return async (method: string, path: string, body?: unknown, used = token) => {
    const response = await world.fetch(path, {
      method, headers: { authorization: `Bearer ${used}` }, ...(body !== undefined && { body: JSON.stringify(body) }),
    });
    return { status: response.status, body: (await response.json()) as any, token };
  };
}
