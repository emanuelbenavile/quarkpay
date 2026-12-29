import { Networks, StellarWalletsKit, SwkAppLightTheme } from "@creit-tech/stellar-wallets-kit";
import { AlbedoModule } from "@creit-tech/stellar-wallets-kit/modules/albedo";
import { BitgetModule } from "@creit-tech/stellar-wallets-kit/modules/bitget";
import { HanaModule } from "@creit-tech/stellar-wallets-kit/modules/hana";
import { KleverModule } from "@creit-tech/stellar-wallets-kit/modules/klever";
import { LobstrModule } from "@creit-tech/stellar-wallets-kit/modules/lobstr";
import { OneKeyModule } from "@creit-tech/stellar-wallets-kit/modules/onekey";
import { RabetModule } from "@creit-tech/stellar-wallets-kit/modules/rabet";
import { VarialModule } from "@creit-tech/stellar-wallets-kit/modules/varial";
import { xBullModule } from "@creit-tech/stellar-wallets-kit/modules/xbull";

// The kit is heavy, so nothing but wallet.ts imports this file, and only when somebody connects.
// Each wallet is listed by hand: the kit's own list brings in other networks and hardware wallets.
const wallets = [
  new VarialModule(), new xBullModule(), new LobstrModule(), new AlbedoModule(), new RabetModule(),
  new HanaModule(), new KleverModule(), new OneKeyModule(), new BitgetModule(),
];

StellarWalletsKit.init({
  modules: wallets,
  network: Networks.TESTNET,
  theme: {
    ...SwkAppLightTheme,
    "background-secondary": "#f8f5fa",
    "foreground-strong": "#000",
    foreground: "#000",
    "foreground-secondary": "#5d5866",
    primary: "#61177c",
    border: "#e8e3ec",
    "border-radius": "14px",
    "font-family": '"Funnel Sans", sans-serif',
  },
});

export interface Connected { id: string; name: string; address: string }

/** The kit rejects with plain objects, not with errors. */
const reason = (error: unknown) => String((error as { message?: unknown } | undefined)?.message ?? "no answer");

/** Whether the wallet is on testnet. Most of them do not say, and then nobody is warned. */
async function onTestnet(id: string): Promise<boolean> {
  try {
    const { networkPassphrase } = await walletOf(id).getNetwork();
    return !networkPassphrase || networkPassphrase === Networks.TESTNET;
  } catch {
    return true;
  }
}

function walletOf(id: string) {
  const wallet = wallets.find(({ productId }) => productId === id);
  if (!wallet) throw new Error("That wallet is not available any more. Sign out and connect again.");
  return wallet;
}

/** Shows every wallet and returns the one the person chose, or nothing if they closed the list. */
export async function choose(): Promise<(Connected & { testnet: boolean }) | undefined> {
  let address: string;
  try {
    ({ address } = await StellarWalletsKit.authModal());
  } catch (error) {
    if (/closed the modal/i.test(reason(error))) return undefined;
    throw new Error(`The wallet did not share your address: ${reason(error)}`);
  }
  const { productId: id, productName: name } = StellarWalletsKit.selectedModule;
  if (!address) throw new Error(`${name} did not share your address. Accept the connection there to continue.`);
  return { id, name, address, testnet: await onTestnet(id) };
}

/** The wallet shows the transaction and the person decides. Nothing is sent from here. */
export async function sign({ id, name, address }: Connected, transaction: string): Promise<string> {
  if (!(await onTestnet(id))) throw new Error(`${name} is on another network. Switch it to Testnet and try again.`);
  try {
    const { signedTxXdr } = await walletOf(id).signTransaction(transaction, { address, networkPassphrase: Networks.TESTNET });
    if (!signedTxXdr) throw new Error("no answer");
    return signedTxXdr;
  } catch (error) {
    if ((error as { code?: number }).code === -4 || /reject|denied|declin|cancel|closed/i.test(reason(error))) {
      throw new Error(`You did not sign it in ${name}, so nothing was sent.`);
    }
    throw new Error(`${name} could not sign it: ${reason(error)}`);
  }
}

/**
 * Calls back with the account and the network every three seconds. Only Varial
 * answers without opening a window; with the rest, the signature gives away a change of account.
 */
export function watch(id: string, onChange: (now: { address: string; testnet: boolean }) => void): () => void {
  if (id !== "varial") return () => {};
  const look = async () => {
    try {
      const { address } = await walletOf(id).getAddress({ skipRequestAccess: true });
      // A locked wallet answers with nothing. That is not a change of account.
      if (address) onChange({ address, testnet: await onTestnet(id) });
    } catch { /* It may be locked or starting. */ }
  };
  void look();
  const timer = setInterval(look, 3_000);
  return () => clearInterval(timer);
}

export const forget = () => StellarWalletsKit.disconnect();
