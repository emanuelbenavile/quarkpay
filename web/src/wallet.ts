import { useCallback, useEffect, useMemo, useState } from "react";
import type { Wallet } from "./network.ts";
import type { Connected } from "./wallets.ts";

const KEY = "quarkpay/wallet";

// Only the console needs it, and only when somebody connects.
const kit = () => import("./wallets.ts");

export type Session =
  | { status: "out"; busy?: boolean; error?: string }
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
  return { status: "out" };
}

export function useWallet() {
  const [session, setSession] = useState(remembered);
  const account = session.status === "in" ? session.account : undefined;

  // The person can change the account or the network in the wallet at any moment.
  useEffect(() => {
    if (!account) return;
    let over = false;
    let stop = () => {};
    kit().then(({ watch }) => {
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

  const connect = useCallback(async () => {
    setSession({ status: "out", busy: true });
    try {
      const chosen = await (await kit()).choose();
      if (!chosen) return setSession({ status: "out" });
      const { testnet, ...account } = chosen;
      remember(account);
      setSession({ status: "in", account, testnet });
    } catch (error) {
      setSession({ status: "out", error: error instanceof Error ? error.message : String(error) });
    }
  }, []);

  const disconnect = useCallback(() => {
    remember();
    setSession({ status: "out" });
    kit().then(({ forget }) => forget()).catch(() => {});
  }, []);

  const wallet = useMemo<Wallet | undefined>(
    () => account && { address: account.address, sign: async (transaction) => (await kit()).sign(account, transaction) }, [account],
  );
  return { session, wallet, connect, disconnect };
}
