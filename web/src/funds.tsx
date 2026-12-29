import { type ReactNode, useCallback, useEffect, useRef, useState } from "react";
import { amount } from "./data.ts";
import { explain } from "./errors.ts";
import type { Wallet } from "./network.ts";

// It brings the whole Stellar SDK, and most of the console only reads.
const network = () => import("./network.ts");

/** Undefined while it is read, null when the account cannot hold USDC yet. */
export interface Money { balance: bigint | null | undefined; look: () => Promise<void> }

interface FundsProps {
  wallet: Wallet;
  /** The wallet signs without asking, so a new account gets ready by itself. */
  silent: boolean;
  /** Show the balance also when nothing is missing. */
  always: boolean;
  children: (money: Money) => ReactNode;
}

/** Gets an account ready to pay: test XLM, the USDC trustline and 1 test USDC. */
export function Funds({ wallet, silent, always, children }: FundsProps) {
  const [balance, setBalance] = useState<bigint | null>();
  const [step, setStep] = useState<string>();
  const [error, setError] = useState<string>();
  const [unread, setUnread] = useState(false);
  const started = useRef(false);

  const look = useCallback(async () => {
    try {
      setBalance((await (await network()).usdcOf(wallet.address)) ?? null);
      setUnread(false);
    } catch {
      setUnread(true);
    }
  }, [wallet]);
  useEffect(() => { void look(); }, [look]);

  const prepare = useCallback(async () => {
    setError(undefined);
    let failed = "Stellar could not be reached.";
    try {
      setStep("Looking at your account");
      const { exists, fund, getUsdc } = await network();
      if (!(await exists(wallet.address))) {
        failed = "The testnet faucet did not create your account.";
        setStep("Step 1 of 2: creating your account");
        await fund(wallet.address);
      }
      failed = "The exchange of test XLM for test USDC did not go through.";
      setStep(silent ? "Step 2 of 2: adding 1 test USDC" : "Sign it in your wallet");
      await getUsdc(wallet);
    } catch (error) {
      setError(`${failed} ${explain(error, "en")}`);
    }
    await look();
    setStep(undefined);
  }, [wallet, silent, look]);

  useEffect(() => {
    if (!silent || balance !== null || started.current) return;
    started.current = true;
    void prepare();
  }, [silent, balance, prepare]);

  const missing = balance === null;
  const title = balance === undefined ? (unread ? "Balance unknown" : "Reading your balance")
    : !missing ? `${amount(balance)} USDC`
    : step ? "Getting your account ready" : "Your account needs test money";
  return (
    <>
      {(always || missing || step || error) && (
        <section className="panel funds" aria-busy={step !== undefined}>
          <div>
            <h2>{title}</h2>
            <p className="note">
              {!missing ? "Test money in your account. The button buys 1 test USDC with free test XLM."
                : silent ? "It is free and has no real value. Nothing to sign and nothing to buy."
                : "It is free and has no real value. You sign once, to receive 1 test USDC."}
            </p>
            {error && <p className="note" role="alert">{error}</p>}
            {unread && <p className="note" role="alert">Your balance could not be read from Stellar. Reload the page to try again.</p>}
          </div>
          {silent && step
            ? <p className="progress" data-busy role="status">{step}</p>
            : <button type="button" className={`button ${missing ? "dark" : "second"}`} disabled={step !== undefined || balance === undefined} onClick={prepare}>
                {step ?? (error ? "Try again" : "Get test money")}
              </button>}
        </section>
      )}
      {children({ balance, look })}
    </>
  );
}
