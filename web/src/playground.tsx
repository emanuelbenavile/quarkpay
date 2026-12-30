import { Ask } from "./ask.tsx";
import type { Snapshot } from "./data.ts";
import type { Money } from "./funds.tsx";
import type { Wallet } from "./network.ts";

export function Playground({ snapshot, wallet, money }: { snapshot: Snapshot; wallet: Wallet; money: Money }) {
  return (
    <>
      <Ask wallet={wallet} provider={snapshot.provider} lang="en" parameters balance={money.balance ?? (money.balance === null ? 0n : undefined)} onMoved={money.look} />
      <p className="note">
        Your wallet signs twice per deposit: to open it, and to take back what you did not use. In between, a key that lives in this page
        signs each question and one payment per block, and it can never spend more than your deposit. Reloading the page forgets that key.
      </p>
    </>
  );
}
