import { Ask } from "./ask.tsx";
import type { Snapshot } from "./data.ts";
import type { Money } from "./funds.tsx";
import type { Wallet } from "./network.ts";

/** Time to read and sign the deposit, get the answer and not wait long for the rest. */
const SECONDS = 300;

export function Playground({ snapshot, wallet, money }: { snapshot: Snapshot; wallet: Wallet; money: Money }) {
  return (
    <>
      <Ask wallet={wallet} provider={snapshot.provider} lang="en" parameters seconds={SECONDS} balance={money.balance ?? (money.balance === null ? 0n : undefined)} onMoved={money.look} />
      <p className="note">
        Your wallet signs twice: to deposit, and to take back what you did not use. In between, a key that lives in this page signs one
        payment per block, and it can never spend more than your deposit.
      </p>
    </>
  );
}
