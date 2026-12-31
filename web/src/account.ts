import { Keypair } from "@stellar/stellar-sdk";
import { exists, fund, getUsdc, usdcOf, walletOf, type Wallet } from "./network.ts";

/** Two test accounts of this browser: the visitor's, and a provider that cheats on purpose. */
export interface TestAccounts { buyer: Wallet; cheater: Wallet }

const KEY = "quarkpay/test-accounts";
const ENOUGH = 2_000_000n;

let ready: Promise<TestAccounts> | undefined;
let current: TestAccounts | undefined;

/** Making them takes about 20 seconds, so the pages say which of the two steps is running. */
export type Step = "account" | "money" | undefined;
let step: Step;
const watchers = new Set<() => void>();
const goTo = (next: Step) => { step = next; watchers.forEach((watcher) => watcher()); };
export const stepNow = () => step;
export const watchStep = (watcher: () => void) => { watchers.add(watcher); return () => { watchers.delete(watcher); }; };

function saved(): [Keypair, Keypair] | undefined {
  try {
    const [buyer, cheater] = JSON.parse(localStorage.getItem(KEY) ?? "[]") as string[];
    return buyer && cheater ? [Keypair.fromSecret(buyer), Keypair.fromSecret(cheater)] : undefined;
  } catch {
    return undefined;
  }
}

async function prepare(): Promise<TestAccounts> {
  const kept = saved();
  const [buyer, cheater] = kept ?? [Keypair.random(), Keypair.random()];
  const accounts = { buyer: walletOf(buyer), cheater: walletOf(cheater) };
  // The network is wiped from time to time, and these accounts with it.
  const alive = kept !== undefined && (await exists(cheater.publicKey()));
  if (!alive) {
    goTo("account");
    await fund(buyer.publicKey());
    goTo("money");
    await getUsdc(accounts.buyer, cheater);
    try {
      localStorage.setItem(KEY, JSON.stringify([buyer.secret(), cheater.secret()]));
    } catch {
      // Without storage, the accounts last as long as this page.
    }
  } else if (((await usdcOf(buyer.publicKey())) ?? 0n) < ENOUGH) {
    goTo("money");
    await getUsdc(accounts.buyer);
  }
  return (current = accounts);
}

/** Creates them the first time, and gives back the same ones after that. */
export function testAccounts(): Promise<TestAccounts> {
  return (ready ??= prepare().catch((error: unknown) => {
    ready = undefined;
    throw error;
  }).finally(() => goTo(undefined)));
}

/** The visitor's account, if this browser already has one. It does not create it. */
export function currentBuyer(): Wallet | undefined {
  if (current) return current.buyer;
  const kept = saved();
  return kept && walletOf(kept[0]);
}

/** The visitor's account with at least `needed`, which it gets again when it runs out. */
export async function readyToPay(needed: bigint): Promise<{ wallet: Wallet; balance: bigint }> {
  const { buyer: wallet } = await testAccounts();
  let balance = (await usdcOf(wallet.address)) ?? 0n;
  if (balance < needed) {
    goTo("money");
    try {
      await getUsdc(wallet);
    } finally {
      goTo(undefined);
    }
    balance = (await usdcOf(wallet.address)) ?? 0n;
  }
  return { wallet, balance };
}
