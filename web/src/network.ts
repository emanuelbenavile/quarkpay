import {
  Account, Asset, BASE_FEE, Keypair, Networks, Operation, rpc, scValToNative, TransactionBuilder, xdr,
} from "@stellar/stellar-sdk";
import { toHex } from "../../protocol/hex.ts";
import { signInFor } from "../../protocol/sign-in.ts";
import { Rejected } from "./errors.ts";

export const PASSPHRASE = Networks.TESTNET;
export const USDC = new Asset("USDC", "GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5");

const server = new rpc.Server("https://soroban-testnet.stellar.org", { timeout: 30_000 });
const FEE = String(Number(BASE_FEE) * 100);
const SECONDS = 180;

/** Whoever signs: a test account kept by this page, or the visitor's own wallet. */
export interface Wallet {
  address: string;
  /** Takes and returns a transaction in base64. */
  sign(transaction: string): Promise<string>;
}

export interface Sent { tx: string; value: unknown }

export interface Watch {
  onHash?: (tx: string) => void;
  /** Gets a way to ask the wallet again while the signature is missing, and nothing once it is there. */
  onSign?: (again?: () => void) => void;
  /** Cancels while the signature is missing. After that the transaction is on its way. */
  stop?: AbortSignal;
}

export const pause = (ms: number) => new Promise<void>((done) => setTimeout(done, ms));

export function walletOf(keypair: Keypair): Wallet {
  return {
    address: keypair.publicKey(),
    sign: async (text) => {
      const transaction = TransactionBuilder.fromXDR(text, PASSPHRASE);
      transaction.sign(keypair);
      return transaction.toXDR();
    },
  };
}

function rejection(error: string): Rejected {
  const code = /Error\(Contract, #(\d+)\)/.exec(error)?.[1];
  if (code) return new Rejected(`Contract error #${code}`, Number(code));
  if (error.includes("Error(Crypto")) return new Rejected("The voucher is not signed for this channel", "signature");
  return new Rejected(error.split("\n")[0] ?? error);
}

const draft = (account: Account, operations: xdr.Operation[], data?: xdr.SorobanTransactionData) => {
  const builder = new TransactionBuilder(account, { fee: FEE, networkPassphrase: PASSPHRASE });
  operations.forEach((operation) => builder.addOperation(operation));
  if (data) builder.setSorobanData(data);
  return builder.setTimeout(SECONDS).build();
};

async function simulate(address: string, operation: xdr.Operation) {
  const result = await server.simulateTransaction(draft(new Account(address, "0"), [operation]));
  if (rpc.Api.isSimulationError(result)) throw rejection(result.error);
  return result;
}

/** What `operation` would return right now. Nothing is sent. */
export async function read(address: string, operation: xdr.Operation): Promise<unknown> {
  const value = (await simulate(address, operation)).result?.retval;
  return value && scValToNative(value);
}

// One transaction at a time per account: each one uses the next sequence number.
const queues = new Map<string, Promise<unknown>>();
const sequences = new Map<string, bigint>();

function inOrder<T>(address: string, work: () => Promise<T>): Promise<T> {
  const turn = (queues.get(address) ?? Promise.resolve()).then(work, work);
  queues.set(address, turn.catch(() => undefined));
  return turn;
}

/** The nodes behind the public RPC can be a ledger behind, so the last sequence we used also counts. */
async function accountOf(address: string): Promise<Account> {
  const seen = BigInt((await server.getAccount(address)).sequenceNumber());
  const used = sequences.get(address) ?? 0n;
  return new Account(address, String(seen > used ? seen : used));
}

/**
 * A browser can block the window of a wallet, and then the wallet never answers. Asking
 * again from a click opens it. Only the last request can fail; any of them can sign.
 */
function signature(wallet: Wallet, text: string, { onSign, stop }: Watch): Promise<string> {
  return new Promise<string>((done, fail) => {
    stop?.throwIfAborted();
    stop?.addEventListener("abort", () => fail(stop.reason), { once: true });
    let last = 0;
    const ask = () => {
      const mine = ++last;
      wallet.sign(text).then(done, (error: unknown) => { if (mine === last) fail(error); });
    };
    onSign?.(ask);
    ask();
  }).finally(() => onSign?.());
}

/**
 * Takes only the signature from what the wallet returns. Some wallets ignore the
 * account or the network they are asked for, so it is checked before sending.
 */
async function signedBy(wallet: Wallet, transaction: ReturnType<typeof draft>, watch: Watch) {
  const { signatures } = TransactionBuilder.fromXDR(await signature(wallet, transaction.toXDR(), watch), PASSPHRASE);
  const key = Keypair.fromPublicKey(wallet.address);
  const own = signatures.find(({ signature }) => key.verify(transaction.hash(), signature.value));
  if (!own) throw new Error("The wallet signed with another account or for another network. Choose the account you connected, on Testnet, and try again.");
  transaction.addDecoratedSignature(own);
  return transaction;
}

/** After this, a node that still does not answer will not say how the transaction ended. */
const SILENT_MS = 60_000;

/**
 * How a transaction ended. A lost connection says nothing about it, so it is asked for again.
 * Until `expiry` it can still enter a ledger, and from then on "not found" is final.
 */
export async function outcome<T extends { status: string }>(look: () => Promise<T>, expiry: number): Promise<T> {
  for (;;) {
    const found = await look().catch(() => undefined);
    if (found && (found.status !== "NOT_FOUND" || Date.now() > expiry)) return found;
    if (Date.now() > expiry + SILENT_MS) throw new Error("Stellar did not answer");
    await pause(1_000);
  }
}

/** Proves who has the account with a signature that can never be sent, so it costs nothing and moves nothing. */
export async function prove(wallet: Wallet, watch: Watch = {}): Promise<string> {
  const transaction = TransactionBuilder.fromXDR(signInFor(wallet.address, PASSPHRASE), PASSPHRASE) as ReturnType<typeof draft>;
  return (await signedBy(wallet, transaction, watch)).toXDR();
}

async function submit(
  wallet: Wallet, transaction: ReturnType<typeof draft>, cosigners: Keypair[], watch: Watch = {},
): Promise<Sent> {
  const signed = await signedBy(wallet, transaction, watch);
  if (cosigners.length) signed.sign(...cosigners);
  watch.stop?.throwIfAborted();
  // Without an answer it may have arrived anyway, so it counts as sent and the network decides.
  const send = () => server.sendTransaction(signed).catch(() => ({ status: "PENDING" as const, hash: toHex(signed.hash()) }));
  let sent = await send();
  for (let tries = 0; sent.status === "TRY_AGAIN_LATER" && tries < 5; tries++) {
    await pause(2_000);
    sent = await send();
  }
  if (sent.status !== "PENDING" && sent.status !== "DUPLICATE") {
    sequences.delete(wallet.address);
    throw new Rejected(`Stellar did not take the transaction (${sent.status})`);
  }
  watch.onHash?.(sent.hash);
  sequences.set(wallet.address, BigInt(signed.sequence));
  const expiry = (Number(signed.timeBounds!.maxTime) + 10) * 1_000;
  const done = await outcome(() => server.getTransaction(sent.hash), expiry);
  if (done.status === "SUCCESS") {
    return { tx: sent.hash, value: done.returnValue && scValToNative(done.returnValue) };
  }
  if (done.status === "NOT_FOUND") sequences.delete(wallet.address);
  throw new Rejected(`The transaction ended as ${done.status}`, undefined, sent.hash);
}

/** Signs and sends one contract call, and waits until it is in a ledger. */
export function call(wallet: Wallet, operation: xdr.Operation, watch?: Watch): Promise<Sent> {
  return inOrder(wallet.address, async () => {
    const result = await simulate(wallet.address, operation);
    const account = await accountOf(wallet.address);
    return submit(wallet, rpc.assembleTransaction(draft(account, [operation]), result).build(), [], watch);
  });
}

/** What a call needs to run. Taken from a call that is valid. */
export async function footprintOf(address: string, operation: xdr.Operation): Promise<xdr.SorobanTransactionData> {
  return (await simulate(address, operation)).transactionData.build();
}

/**
 * Sends a call that is known to fail, so that the refusal is written in the
 * ledger. The simulation stops these calls, so the resources come from a valid one.
 */
export function insist(wallet: Wallet, operation: xdr.Operation, resources: xdr.SorobanTransactionData): Promise<Sent> {
  return inOrder(wallet.address, async () =>
    submit(wallet, draft(await accountOf(wallet.address), [operation], resources), []));
}

/**
 * One entry of the ledger, or undefined when it does not exist. The SDK's own
 * getAccount and getAssetBalance also say "not found" when the network fails.
 */
async function entryOf(key: xdr.LedgerKey): Promise<xdr.LedgerEntryData | undefined> {
  return (await server.getLedgerEntries(key)).entries[0]?.val;
}

/** Units of USDC, with 7 decimals. Undefined when the account cannot hold it yet. */
export async function usdcOf(address: string): Promise<bigint | undefined> {
  const entry = await entryOf(xdr.LedgerKey.trustline(new xdr.LedgerKeyTrustLine({
    accountId: Keypair.fromPublicKey(address).xdrAccountId(),
    asset: USDC.toTrustLineXdrObject(),
  })));
  return entry?.type === "trustline" ? BigInt(entry.value.balance.toString()) : undefined;
}

export async function exists(address: string): Promise<boolean> {
  const accountId = Keypair.fromPublicKey(address).xdrAccountId();
  return (await entryOf(xdr.LedgerKey.account(new xdr.LedgerKeyAccount({ accountId })))) !== undefined;
}

/** Test XLM from the network's own faucet. */
export async function fund(address: string): Promise<void> {
  await server.fundAddress(address).catch(async (error: unknown) => {
    // The faucet also fails when the account was already created.
    if (!(await exists(address))) throw error;
  });
}

/** Buys one test USDC with test XLM. `helper` is a second test account to create on the way. */
export function getUsdc(wallet: Wallet, helper?: Keypair): Promise<Sent> {
  const operations = [
    Operation.changeTrust({ asset: USDC }),
    Operation.pathPaymentStrictReceive({
      sendAsset: Asset.native(), sendMax: "50", destination: wallet.address, destAsset: USDC, destAmount: "1", path: [],
    }),
  ];
  if (helper) {
    const source = helper.publicKey();
    operations.push(
      Operation.createAccount({ destination: source, startingBalance: "10" }),
      Operation.changeTrust({ asset: USDC, source }),
    );
  }
  return inOrder(wallet.address, async () =>
    submit(wallet, draft(await accountOf(wallet.address), operations), helper ? [helper] : []));
}
