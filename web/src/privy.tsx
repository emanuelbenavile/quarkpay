import { PrivyProvider, type User, useLogin, useLoginWithOAuth, usePrivy } from "@privy-io/react-auth";
import { useCreateWallet, useSignRawHash } from "@privy-io/react-auth/extended-chains";
import { toSolanaWalletConnectors } from "@privy-io/react-auth/solana";
import { TransactionBuilder } from "@stellar/stellar-sdk";
import { useEffect } from "react";
import { createRoot } from "react-dom/client";
import { fromHex, toHex } from "../../protocol/hex.ts";
import { PASSPHRASE } from "./network.ts";
import type { Connected } from "./wallets.ts";

/** With Google, or by signing a message with a wallet of another network. */
type Way = "google" | "other";

// Privy is heavy, so nothing but wallet.ts imports this file, and only when somebody chooses
// Google or a wallet of another network. Either way they get a Stellar wallet of their own.
// It has the same shape as wallets.ts: the rest of the console does not know which one signs.

type Privy = Pick<ReturnType<typeof usePrivy>, "ready" | "authenticated" | "user" | "logout"> & {
  oauth: ReturnType<typeof useLoginWithOAuth>;
  login: ReturnType<typeof useLogin>["login"];
  createWallet: ReturnType<typeof useCreateWallet>["createWallet"];
  signRawHash: ReturnType<typeof useSignRawHash>["signRawHash"];
};

let latest: Privy | undefined;
const listeners = new Set<() => void>();

/** Hears from the sign-in window that is open: an error code, or nothing when it went well. */
let closed: ((error?: string) => void) | undefined;

/** Privy only offers hooks. This component hands what they return to the functions below. */
function Bridge() {
  const { ready, authenticated, user, logout } = usePrivy();
  const oauth = useLoginWithOAuth();
  const { login } = useLogin({ onComplete: () => closed?.(), onError: (error) => closed?.(error) });
  const { createWallet } = useCreateWallet();
  const { signRawHash } = useSignRawHash();
  useEffect(() => {
    latest = { ready, authenticated, user, logout, oauth, login, createWallet, signRawHash };
    for (const listener of [...listeners]) listener();
  });
  return null;
}

createRoot(document.body.appendChild(document.createElement("div"))).render(
  <PrivyProvider
    appId={import.meta.env.VITE_PRIVY_APP_ID ?? ""}
    config={{
      loginMethods: ["google", "wallet"],
      appearance: {
        accentColor: "#61177c",
        landingHeader: "Choose your wallet",
        walletChainType: "ethereum-and-solana",
        walletList: ["detected_ethereum_wallets", "detected_solana_wallets", "metamask", "phantom", "coinbase_wallet", "rainbow", "wallet_connect"],
      },
      externalWallets: { solana: { connectors: toSolanaWalletConnectors({ shouldAutoConnect: false }) } },
    }}
  >
    <Bridge />
  </PrivyProvider>,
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
    const timer = setTimeout(() => over(() => reject(new Error("Sign-in is not answering. Check your connection and try again."))), 30_000);
    listeners.add(look);
    look();
  });
}

const walletIn = (user: User | null) =>
  user?.linkedAccounts.find((account) => account.type === "wallet" && account.chainType === "stellar") as { address: string } | undefined;

/** How this person came in. */
const wayOf = (user: User): Way => (user.google ? "google" : "other");

const nameOf = (user: User) => {
  if (user.google) return "Google";
  const outside = user.linkedAccounts.find((account) => account.type === "wallet" && account.chainType !== "stellar");
  return outside && "chainType" in outside && outside.chainType === "solana" ? "Solana wallet" : "Ethereum wallet";
};

let opening: Promise<Connected & { testnet: boolean }> | undefined;

/** The Stellar wallet of this person. The first time there is none, and it is created once. */
function account() {
  opening ??= (async () => {
    const { user, createWallet } = await until((privy) => (privy.authenticated && privy.user ? { ...privy, user: privy.user } : undefined));
    try {
      const { address } = walletIn(user) ?? (await createWallet({ chainType: "stellar" })).wallet;
      return { id: wayOf(user), name: nameOf(user), address, testnet: true };
    } catch {
      throw new Error("You are signed in, but your Stellar wallet could not be created. Try again.");
    }
  })().finally(() => { opening = undefined; });
  return opening;
}

/** Leaves for Google. The page comes back with a code in its address, and then `finish` takes over. */
async function leave({ oauth }: Privy): Promise<undefined> {
  try {
    await oauth.initOAuth({ provider: "google" });
  } catch {
    throw new Error("Google sign-in could not start. Try again, or connect a wallet.");
  }
  // Going back from Google can bring this same page to life again, still waiting.
  return new Promise((resolve) => addEventListener("pageshow", () => resolve(undefined), { once: true }));
}

/** Opens the list of wallets. The one they choose signs a message, which moves nothing and costs nothing. */
async function open({ login }: Privy) {
  let failed = false;
  const entered = await new Promise<boolean>((resolve) => {
    // After a refusal the window stays open and offers to try again, so only closing it ends the wait.
    closed = (error) => {
      if (error && error !== "exited_auth_flow") failed = true;
      else resolve(!error);
    };
    login({ loginMethods: ["wallet"], walletChainType: "ethereum-and-solana" });
  }).finally(() => { closed = undefined; });
  if (entered) return account();
  if (failed) throw new Error("Your wallet did not sign you in. Try again, or choose another one.");
}

export async function choose(way: Way): Promise<(Connected & { testnet: boolean }) | undefined> {
  let privy = await until((privy) => privy);
  if (privy.authenticated && privy.user) {
    if (wayOf(privy.user) === way) return account();
    await privy.logout();
    privy = await until((privy) => (privy.authenticated ? undefined : privy));
  }
  return way === "google" ? leave(privy) : open(privy);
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
  if (walletIn(user)?.address !== address) throw new Error("Your session ended, so nothing was sent. Sign out and sign in again.");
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
