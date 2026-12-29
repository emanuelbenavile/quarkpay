import { PrivyProvider, type User, useLoginWithOAuth, usePrivy } from "@privy-io/react-auth";
import { useCreateWallet, useSignRawHash } from "@privy-io/react-auth/extended-chains";
import { TransactionBuilder } from "@stellar/stellar-sdk";
import { useEffect } from "react";
import { createRoot } from "react-dom/client";
import { fromHex, toHex } from "../../protocol/hex.ts";
import { PASSPHRASE } from "./network.ts";
import type { Connected } from "./wallets.ts";

// Privy is heavy, so nothing but wallet.ts imports this file, and only when somebody chooses Google.
// It has the same shape as wallets.ts: the rest of the console does not know which one signs.

type Privy = Pick<ReturnType<typeof usePrivy>, "ready" | "authenticated" | "user" | "logout"> & {
  oauth: ReturnType<typeof useLoginWithOAuth>;
  createWallet: ReturnType<typeof useCreateWallet>["createWallet"];
  signRawHash: ReturnType<typeof useSignRawHash>["signRawHash"];
};

let latest: Privy | undefined;
const listeners = new Set<() => void>();

/** Privy only offers hooks. This component hands what they return to the functions below. */
function Bridge() {
  const { ready, authenticated, user, logout } = usePrivy();
  const oauth = useLoginWithOAuth();
  const { createWallet } = useCreateWallet();
  const { signRawHash } = useSignRawHash();
  useEffect(() => {
    latest = { ready, authenticated, user, logout, oauth, createWallet, signRawHash };
    for (const listener of [...listeners]) listener();
  });
  return null;
}

createRoot(document.body.appendChild(document.createElement("div"))).render(
  <PrivyProvider appId={import.meta.env.VITE_PRIVY_APP_ID ?? ""} config={{ loginMethods: ["google"] }}><Bridge /></PrivyProvider>,
);

/** Waits until Privy is ready and `pick` finds what it needs. */
function until<T>(pick: (privy: Privy) => T | undefined): Promise<T> {
  return new Promise((resolve, reject) => {
    const over = (settle: () => void) => { clearTimeout(timer); listeners.delete(look); settle(); };
    const look = () => {
      if (!latest?.ready) return;
      try {
        const found = pick(latest);
        if (found !== undefined) over(() => resolve(found));
      } catch (error) {
        over(() => reject(error));
      }
    };
    const timer = setTimeout(() => over(() => reject(new Error("Google sign-in is not answering. Check your connection and try again."))), 30_000);
    listeners.add(look);
    look();
  });
}

const walletIn = (user: User | null) =>
  user?.linkedAccounts.find((account) => account.type === "wallet" && account.chainType === "stellar") as { address: string } | undefined;

let opening: Promise<Connected & { testnet: boolean }> | undefined;

/** The wallet of this Google account. The first time there is none, and it is created once. */
function account() {
  opening ??= (async () => {
    const { user, createWallet } = await until((privy) => (privy.authenticated && privy.user ? privy : undefined));
    try {
      const { address } = walletIn(user) ?? (await createWallet({ chainType: "stellar" })).wallet;
      return { id: "google", name: "Google", address, testnet: true };
    } catch {
      throw new Error("Google signed you in, but your Stellar wallet could not be created. Try again.");
    }
  })().finally(() => { opening = undefined; });
  return opening;
}

/** Leaves for Google. The page comes back with a code in its address, and then `finish` takes over. */
export async function choose(): Promise<(Connected & { testnet: boolean }) | undefined> {
  const { authenticated, oauth } = await until((privy) => privy);
  if (authenticated) return account();
  try {
    await oauth.initOAuth({ provider: "google" });
  } catch {
    throw new Error("Google sign-in could not start. Try again, or connect a wallet.");
  }
  // Going back from Google can bring this same page to life again, still waiting.
  return new Promise((resolve) => addEventListener("pageshow", () => resolve(undefined), { once: true }));
}

/** Google already sent the person back. Privy reads the code by itself. */
export async function finish() {
  await until(({ authenticated, oauth }) => {
    if (oauth.state.status === "error") throw new Error("Google did not sign you in. Try again, or connect a wallet.");
    return authenticated || undefined;
  });
  return account();
}

/** Privy signs the hash without a window of its own: the button the person pressed is the confirmation. */
export async function sign({ address }: Connected, xdr: string): Promise<string> {
  const { user, signRawHash } = await until((privy) => privy);
  if (walletIn(user)?.address !== address) throw new Error("Your Google session ended, so nothing was sent. Sign out and sign in again.");
  const transaction = TransactionBuilder.fromXDR(xdr, PASSPHRASE);
  try {
    const { signature } = await signRawHash({ address, chainType: "stellar", hash: `0x${toHex(transaction.hash())}` });
    const bytes = fromHex(signature.slice(2).toLowerCase(), 64);
    if (!bytes) throw new Error("Not a signature");
    transaction.addSignature(address, btoa(String.fromCharCode(...bytes)));
  } catch {
    throw new Error("Your wallet could not sign it, so nothing was sent. Check your connection and try again.");
  }
  return transaction.toXDR();
}

/** Nothing changes the account or the network from outside. */
export const watch = () => () => {};

export const forget = async () => (await until((privy) => privy)).logout();
