import { useCallback, useEffect, useMemo, useState } from "react";
import type { Wallet } from "./network.ts";
import { forgetSession } from "./session.ts";
import type { Connected } from "./wallets.ts";

const KEY = "quarkpay/wallet";

/** Google and the wallets of other networks go through Privy. Stellar wallets connect on their own. */
export type Way = "google" | "other" | "wallet";

// Only the console needs them, and only the one somebody chooses.
const privy = () => import("./privy.tsx");
const kit = () => import("./wallets.ts");
export const byPrivy = (id: string) => id === "google" || id === "other";
const signerOf = (id: string) => (byPrivy(id) ? privy() : kit());

/** Without an app ID from Privy only Stellar wallets can come in, and they work the same. */
export const PRIVY = Boolean(import.meta.env.VITE_PRIVY_APP_ID);

/** Google sends the person back to this page with a code that Privy reads and removes. */
const returning = () => PRIVY && new URLSearchParams(location.search).has("privy_oauth_code");

export type Session =
  | { status: "out"; busy?: Way; error?: string }
  | { status: "in"; account: Connected; testnet: boolean };

/** The browser can refuse storage, and then the session lasts until the page closes. */
function remember(account?: Connected) {
  try {
    if (account) localStorage.setItem(KEY, JSON.stringify(account));
    else localStorage.removeItem(KEY);
  } catch { /* Nothing depends on it. */ }
}

/** Coming back does not ask again. An address is public, and the wallet still has to sign. */
function remembered(): Session {
  try {
    const { id, name, address } = JSON.parse(localStorage.getItem(KEY) ?? "null");
    if (id && name && address) return { status: "in", account: { id, name, address }, testnet: true };
  } catch { /* Not one of ours, or storage is refused. */ }
  return returning() ? { status: "out", busy: "google" } : { status: "out" };
}

export function useWallet() {
  const [session, setSession] = useState(remembered);
  const account = session.status === "in" ? session.account : undefined;

  // The person can change the account or the network in the wallet at any moment.
  useEffect(() => {
    if (!account) return;
    let over = false;
    let stop = () => {};
    signerOf(account.id).then(({ watch }) => {
      if (over) return;
      stop = watch(account.id, ({ address, testnet }) => {
        if (over) return;
        const next = address === account.address ? account : { ...account, address };
        if (next !== account) remember(next);
        setSession((now) => (now.status === "in" && now.account === next && now.testnet === testnet ? now : { status: "in", account: next, testnet }));
      });
    }, () => {});
    return () => { over = true; stop(); };
  }, [account]);

  const settle = useCallback(async (way: Way, choose: () => Promise<(Connected & { testnet: boolean }) | undefined>) => {
    setSession({ status: "out", busy: way });
    try {
      const chosen = await choose();
      if (!chosen) return setSession({ status: "out" });
      const { testnet, ...account } = chosen;
      remember(account);
      setSession({ status: "in", account, testnet });
    } catch (error) {
      setSession({ status: "out", error: error instanceof Error ? error.message : String(error) });
    }
  }, []);

  useEffect(() => {
    if (returning()) void settle("google", async () => (await privy()).finish());
  }, [settle]);

  const connect = useCallback(
    (way: Way) => settle(way, async () => (way === "wallet" ? (await kit()).choose() : (await privy()).choose(way))), [settle],
  );

  const disconnect = useCallback(() => {
    remember();
    forgetSession();
    setSession({ status: "out" });
    if (account) signerOf(account.id).then(({ forget }) => forget()).catch(() => {});
  }, [account]);

  const wallet = useMemo<Wallet | undefined>(
    () => account && { address: account.address, sign: async (transaction) => (await signerOf(account.id)).sign(account, transaction) }, [account],
  );
  return { session, wallet, connect, disconnect };
}
