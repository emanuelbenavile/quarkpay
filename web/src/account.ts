import { Keypair } from "@stellar/stellar-sdk";
import { exists, fund, getUsdc, usdcOf, walletOf, type Wallet } from "./network.ts";

/** Two test accounts of this browser: the visitor's, and a provider that cheats on purpose. */
export interface TestAccounts { buyer: Wallet; cheater: Wallet }

const KEY = "quarkpay/test-accounts";
const ENOUGH = 2_000_000n;

let ready: Promise<TestAccounts> | undefined;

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
    await fund(buyer.publicKey());
    await getUsdc(accounts.buyer, cheater);
    try {
      localStorage.setItem(KEY, JSON.stringify([buyer.secret(), cheater.secret()]));
    } catch {
      // Without storage, the accounts last as long as this page.
    }
  } else if (((await usdcOf(buyer.publicKey())) ?? 0n) < ENOUGH) {
    await getUsdc(accounts.buyer);
  }
  return accounts;
}

/** Creates them the first time, and gives back the same ones after that. */
export function testAccounts(): Promise<TestAccounts> {
  return (ready ??= prepare().catch((error: unknown) => {
    ready = undefined;
    throw error;
  }));
}
