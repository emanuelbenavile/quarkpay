import { useCallback, useEffect, useState } from "react";
import { Ask } from "./ask.tsx";
import { amount, type Snapshot } from "./data.ts";
import { explain } from "./errors.ts";
import { exists, fund, getUsdc, usdcOf, type Wallet } from "./network.ts";

/** Time to read and sign the deposit, get the answer and not wait long for the rest. */
const SECONDS = 300;

export function Playground({ snapshot, wallet }: { snapshot: Snapshot; wallet: Wallet }) {
  // Undefined while it is read, null when the account cannot hold USDC yet.
  const [balance, setBalance] = useState<bigint | null>();
  const [step, setStep] = useState<string>();
  const [error, setError] = useState<string>();
  const [unread, setUnread] = useState(false);

  const look = useCallback(async () => {
    try {
      setBalance(await usdcOf(wallet.address) ?? null);
      setUnread(false);
    } catch {
      setUnread(true);
    }
  }, [wallet]);
  useEffect(() => { void look(); }, [look]);

  const getMoney = async () => {
    setError(undefined);
    try {
      if (!(await exists(wallet.address))) {
        setStep("Creating your account on testnet");
        await fund(wallet.address);
      }
      setStep("Sign it in your wallet");
      await getUsdc(wallet);
    } catch (error) {
      setError(explain(error, "en"));
    }
    setStep(undefined);
    await look();
  };

  return (
    <>
      <section className="panel funds">
        <div>
          <h2>{balance === undefined ? (unread ? "Balance unknown" : "Reading your balance") : `${amount(balance ?? 0n)} USDC`}</h2>
          <p className="note">Test money in your account. The button buys 1 test USDC with free test XLM.</p>
          {error && <p className="note" role="alert">{error}</p>}
          {unread && <p className="note" role="alert">Your balance could not be read from Stellar. Reload the page to try again.</p>}
        </div>
        <button type="button" className="button second" disabled={step !== undefined || balance === undefined} onClick={getMoney}>{step ?? "Get test money"}</button>
      </section>
      <Ask wallet={wallet} provider={snapshot.provider} lang="en" parameters seconds={SECONDS} balance={balance === null ? 0n : balance} onMoved={look} />
      <p className="note">
        You sign twice in your wallet: to deposit, and to take back what you did not use. In between, a key that lives in this page signs one
        payment per block, and it can never spend more than your deposit.
      </p>
    </>
  );
}
