import { useCallback, useEffect, useState } from "react";
import type { Wallet } from "./network.ts";

/** The test account of this browser, if it has one. It is made when somebody asks, not when a page opens. */
export interface Guest { wallet?: Wallet; balance?: bigint; look: () => Promise<void> }

export function useGuest(): Guest {
  const [found, setFound] = useState<{ wallet?: Wallet; balance?: bigint }>({});
  const look = useCallback(async () => {
    // They bring the whole Stellar SDK, and most of the console only reads.
    const [{ currentBuyer }, { usdcOf }] = await Promise.all([import("./account.ts"), import("./network.ts")]);
    const wallet = currentBuyer();
    if (!wallet) return;
    setFound((before) => (before.wallet?.address === wallet.address ? before : { wallet }));
    try {
      const balance = (await usdcOf(wallet.address)) ?? undefined;
      setFound((before) => ({ wallet: before.wallet ?? wallet, balance }));
    } catch {
      // The balance is only shown. Asking reads it again.
    }
  }, []);
  useEffect(() => { void look(); }, [look]);
  return { ...found, look };
}
