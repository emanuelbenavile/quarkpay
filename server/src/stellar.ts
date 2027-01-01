import {
  Account, Address, BASE_FEE, Contract, Keypair, nativeToScVal, rpc, scValToNative, SorobanDataBuilder, type Transaction, TransactionBuilder, type xdr,
} from "@stellar/stellar-sdk";
import deployment from "../../deployments/testnet.json";
import { type Channel, type Claim, calls, ContractError } from "../../protocol/channel.ts";
import { toHex } from "../../protocol/hex.ts";
import { FEE_BPS, type PayoutTerms, payoutTerms, sameTerms } from "../../protocol/payout.ts";

export const contractId = deployment.contract;

// Simulating a read needs a source account, but not one that exists.
const NOBODY = "GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF";

/** The contract said no. `code` is the number in `ContractError`. */
export class Rejected extends Error {
  readonly code: number | undefined;

  constructor(code: number | undefined) {
    const name = Object.entries(ContractError).find(([, value]) => value === code)?.[0];
    super(name ?? "Rejected");
    this.code = code;
  }
}

export const providerAddress = (env: Env) => Keypair.fromSecret(env.PROVIDER_SECRET).publicKey();

export const readChannel = (env: Env, id: Uint8Array) => read<Channel>(env, calls.get(contractId, id));

async function read<T>(env: Env, operation: xdr.Operation): Promise<T> {
  const tx = new TransactionBuilder(new Account(NOBODY, "0"), options(env.NETWORK_PASSPHRASE))
    .addOperation(operation)
    .setTimeout(60)
    .build();
  const simulation = await simulate(new rpc.Server(env.RPC_URL), tx);
  if (!simulation.result) throw new Error("the simulation returned nothing");
  return scValToNative(simulation.result.retval) as T;
}

/** The code of every payout contract. Another code could reject a claim, or say one thing and pay another. */
export const payoutWasm = deployment.payout_wasm_sha256;

/** Why a provider cannot be paid through this contract, or nothing if it can. */
export async function payoutProblem(env: Env, payout: string, owner: string): Promise<string | undefined> {
  const { entries } = await new rpc.Server(env.RPC_URL).getLedgerEntries(new Contract(payout).getFootprint());
  const entry = entries[0]?.val;
  const instance = entry?.type === "contractData" && entry.contractData.val.type === "scvContractInstance" ? entry.contractData.val.instance : undefined;
  const code = instance?.executable.type === "contractExecutableWasm" ? toHex(instance.executable.wasmHash.value) : undefined;
  if (code !== payoutWasm) return "that is not a payout contract of QuarkPay";
  const expected: PayoutTerms = {
    owner, channel: contractId, token: env.TOKEN, fee_to: providerAddress(env), fee_bps: FEE_BPS,
  };
  if (!sameTerms(await read<PayoutTerms>(env, payoutTerms(payout)), expected)) return "that payout contract has other terms";
  try {
    await read(env, new Contract(env.TOKEN).call("balance", new Address(owner).toScVal()));
  } catch (error) {
    if (error instanceof Rejected) return "your account cannot receive USDC yet";
    throw error;
  }
  return undefined;
}

/**
 * How long a transaction can still enter a ledger. Testnet refuses one that has less than
 * about 10 s left (`txTooLate`), so this is not the time that the queue waits for it.
 */
const VALID_MS = 30_000;

/**
 * Claims with the provider's account and returns the hash once the payment is in a
 * ledger. A claim that the contract would reject is never sent. It waits until `until`, in
 * milliseconds. After that the payment can still arrive, and then the next try is told that
 * there is nothing to claim. `to` is the channel contract, or the payout contract of whoever
 * is paid: its `claim` takes the same arguments and shares the money in the same transaction.
 */
export async function sendClaim(env: Env, claim: Claim, until: number, to = contractId): Promise<string> {
  const server = new rpc.Server(env.RPC_URL);
  const provider = Keypair.fromSecret(env.PROVIDER_SECRET);
  const account = await server.getAccount(provider.publicKey());
  const timebounds = { minTime: 0, maxTime: Math.ceil((Date.now() + VALID_MS) / 1_000) };
  const tx = new TransactionBuilder(account, { ...options(env.NETWORK_PASSPHRASE), timebounds })
    .addOperation(calls.claim(to, claim))
    .build();
  const ready = rpc.assembleTransaction(tx, await simulate(server, tx)).build();
  ready.sign(provider);
  const sent = await server.sendTransaction(ready);
  if (sent.status !== "PENDING") {
    const reason = sent.errorResult?.result.type ?? "";
    throw new Error(`the network did not take the claim: ${sent.status} ${reason}`.trim());
  }
  const attempts = Math.max(1, Math.ceil((until - Date.now()) / 1_000));
  const { status } = await server.pollTransaction(sent.hash, { attempts, sleepStrategy: () => 1_000 });
  if (status !== rpc.Api.GetTransactionStatus.SUCCESS) throw new Error(`the claim ${sent.hash} ended as ${status}`);
  return sent.hash;
}

const options = (networkPassphrase: string) => ({ fee: String(Number(BASE_FEE) * 100), networkPassphrase });

async function simulate(server: rpc.Server, tx: Transaction): Promise<rpc.Api.SimulateTransactionSuccessResponse> {
  const simulation = await server.simulateTransaction(tx);
  if (rpc.Api.isSimulationSuccess(simulation)) return simulation;
  const code = /Error\(Contract, #(\d+)\)/.exec(simulation.error)?.[1];
  if (code || simulation.error.includes("Error(Crypto")) throw new Rejected(code ? Number(code) : undefined);
  throw new Error(`simulation failed: ${simulation.error.slice(0, 300)}`);
}

// The SDK builds its tables the first time it is used, which costs more CPU than
// the 10 ms a request gets on the free plan. Starting up has its own budget of one
// second, so the first use happens here, with a key and a claim worth nothing.
function warmUp(): void {
  const keys = Keypair.fromRawEd25519Seed(new Uint8Array(32));
  const claim: Claim = { id: new Uint8Array(32), blocks: 1, signature: new Uint8Array(64), key: new Uint8Array(32) };
  const tx = new TransactionBuilder(new Account(keys.publicKey(), "0"), options("warm up"))
    .addOperation(calls.claim(contractId, claim))
    .setTimeout(60)
    .build();
  const ready = rpc.assembleTransaction(tx, {
    id: "", latestLedger: 0, minResourceFee: "0", events: [],
    transactionData: new SorobanDataBuilder().build().toXDR("base64"),
    results: [{ auth: [], xdr: nativeToScVal({ terms: {} }).toXDR("base64") }],
  }).build();
  ready.sign(keys);
  ready.toXDR();
  scValToNative(nativeToScVal({ terms: { anchor: claim.key, deadline: 0n } }));
}
warmUp();
