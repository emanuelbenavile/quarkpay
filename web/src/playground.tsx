import { useSyncExternalStore } from "react";
import { readyToPay, stepNow, watchStep } from "./account.ts";
import { Ask } from "./ask.tsx";
import type { Provider } from "./data.ts";
import type { Money } from "./funds.tsx";
import type { Guest } from "./guest.ts";
import type { Wallet } from "./network.ts";

export function Playground({ provider, wallet, money }: { provider: Provider; wallet: Wallet; money: Money }) {
  return (
    <>
      <Ask wallet={wallet} provider={provider} lang="en" desk balance={money.balance ?? (money.balance === null ? 0n : undefined)} onMoved={money.look} />
      <p className="note">
        Your wallet signs twice per deposit: to open it, and to take back what you did not use. In between, a key that lives in this page
        signs each question and one payment per block, and it can never spend more than your deposit. Reloading the page forgets that key.
      </p>
    </>
  );
}

const STEPS = {
  account: "Step 1 of 2: creating your test account on Stellar. Both steps take about 20 seconds.",
  money: "Step 2 of 2: adding 1 test USDC",
};

/** Without signing in: the account is lent by the page, and made when somebody asks the first question. */
export function GuestPlayground({ provider, guest }: { provider: Provider; guest: Guest }) {
  const step = useSyncExternalStore(watchStep, stepNow);
  const prepare = async (needed: bigint) => {
    const ready = await readyToPay(needed);
    void guest.look();
    return ready;
  };
  return (
    <>
      <Ask
        wallet={guest.wallet} balance={guest.balance} onMoved={guest.look} provider={provider} lang="en" desk
        prepare={prepare} preparing={step ? STEPS[step] : "Looking at your test account"}
      />
      <p className="note">This account lives in your browser and its money is not real. The payments are real transactions on Stellar testnet.</p>
    </>
  );
}
