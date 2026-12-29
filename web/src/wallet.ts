import { useCallback, useEffect, useMemo, useState } from "react";
import type { Wallet } from "./network.ts";

const TESTNET = "Test SDF Network ; September 2015";
const KEY = "quarkpay/wallet";

// Only the console needs it, and only when somebody connects.
const freighter = () => import("@stellar/freighter-api");

export type Session =
  | { status: "checking" }
  | { status: "out"; busy?: boolean; error?: string }
  | { status: "in"; address: string; testnet: boolean };

/** The browser can refuse storage, and then the session lasts until the page closes. */
function remember(connected: boolean) {
  try {
    if (connected) localStorage.setItem(KEY, "freighter");
    else localStorage.removeItem(KEY);
  } catch { /* Nothing depends on it. */ }
}

function wasConnected(): boolean {
  try {
    return localStorage.getItem(KEY) !== null;
  } catch {
    return false;
  }
}

/** Freighter shows the transaction and the person decides. Nothing is sent from here. */
async function sign(address: string, transaction: string): Promise<string> {
  const { getNetwork, signTransaction } = await freighter();
  const { networkPassphrase } = await getNetwork();
  if (networkPassphrase !== TESTNET) throw new Error("Freighter is on another network. Switch it to Testnet and try again.");
  const { signedTxXdr, signerAddress, error } = await signTransaction(transaction, { networkPassphrase: TESTNET, address });
  if (error || !signedTxXdr) {
    throw new Error(error?.code === -4 ? "You did not sign it in Freighter, so nothing was sent." : `Freighter could not sign it: ${error?.message ?? "no answer"}`);
  }
  if (signerAddress && signerAddress !== address) throw new Error("Freighter signed with another account. Choose the one you connected and try again.");
  return signedTxXdr;
}

export function useWallet() {
  const [session, setSession] = useState<Session>(() => (wasConnected() ? { status: "checking" } : { status: "out" }));
  const address = session.status === "in" ? session.address : undefined;

  // Coming back does not ask again: Freighter remembers who it gave permission to.
  useEffect(() => {
    if (!wasConnected()) return;
    let over = false;
    (async () => {
      const { getAddress, getNetwork } = await freighter();
      const [{ address }, { networkPassphrase }] = await Promise.all([getAddress(), getNetwork()]);
      if (!over) setSession(address ? { status: "in", address, testnet: networkPassphrase === TESTNET } : { status: "out" });
    })().catch(() => { if (!over) setSession({ status: "out" }); });
    return () => { over = true; };
  }, []);

  // The person can change the account or the network in Freighter at any moment.
  useEffect(() => {
    if (!address) return;
    let over = false;
    let stop = () => {};
    freighter().then(({ WatchWalletChanges }) => {
      if (over) return;
      const watcher = new WatchWalletChanges(3_000);
      watcher.watch(({ address: next, networkPassphrase }) => {
        // A locked wallet answers with nothing. That is not a change of account.
        if (!over && next && networkPassphrase) setSession({ status: "in", address: next, testnet: networkPassphrase === TESTNET });
      });
      stop = () => watcher.stop();
    }, () => {});
    return () => { over = true; stop(); };
  }, [address]);

  const connect = useCallback(async () => {
    setSession({ status: "out", busy: true });
    try {
      const { getNetwork, isConnected, requestAccess } = await freighter();
      if (!(await isConnected()).isConnected) throw new Error("Freighter is not in this browser. Install it, reload this page and connect again.");
      const { address, error } = await requestAccess();
      if (error || !address) throw new Error("Freighter did not share your address. Accept the connection there to continue.");
      const { networkPassphrase } = await getNetwork();
      remember(true);
      setSession({ status: "in", address, testnet: networkPassphrase === TESTNET });
    } catch (error) {
      setSession({ status: "out", error: error instanceof Error ? error.message : String(error) });
    }
  }, []);

  const disconnect = useCallback(() => {
    remember(false);
    setSession({ status: "out" });
  }, []);

  const wallet = useMemo<Wallet | undefined>(
    () => address ? { address, sign: (transaction) => sign(address, transaction) } : undefined, [address],
  );
  return { session, wallet, connect, disconnect };
}
