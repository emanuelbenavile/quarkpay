import {
  Account, BASE_FEE, Keypair, nativeToScVal, rpc, scValToNative, SorobanDataBuilder, type Transaction, TransactionBuilder,
} from "@stellar/stellar-sdk";
import deployment from "../../deployments/testnet.json";
import { type Channel, type Claim, calls, ContractError } from "../../protocol/channel.ts";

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

export async function readChannel(env: Env, id: Uint8Array): Promise<Channel> {
  const tx = new TransactionBuilder(new Account(NOBODY, "0"), options(env.NETWORK_PASSPHRASE))
    .addOperation(calls.get(contractId, id))
    .setTimeout(60)
    .build();
  const simulation = await simulate(new rpc.Server(env.RPC_URL), tx);
  if (!simulation.result) throw new Error("the simulation returned nothing");
  return scValToNative(simulation.result.retval) as Channel;
}

/**
 * Claims with the provider's account and returns the hash without waiting for
 * the ledger. A claim that the contract would reject is never sent.
 */
export async function sendClaim(env: Env, claim: Claim): Promise<string> {
  const server = new rpc.Server(env.RPC_URL);
  const provider = Keypair.fromSecret(env.PROVIDER_SECRET);
  const account = await server.getAccount(provider.publicKey());
  const tx = new TransactionBuilder(account, options(env.NETWORK_PASSPHRASE))
    .addOperation(calls.claim(contractId, claim))
    .setTimeout(60)
    .build();
  const ready = rpc.assembleTransaction(tx, await simulate(server, tx)).build();
  ready.sign(provider);
  const sent = await server.sendTransaction(ready);
  if (sent.status !== "PENDING") throw new Error(`the network did not take the claim: ${sent.status}`);
  return sent.hash;
}

/** Waits until a transaction is in a ledger, or until it is too late for it to get in. */
export async function waitForLedger(env: Env, hash: string): Promise<void> {
  await new rpc.Server(env.RPC_URL).pollTransaction(hash, { attempts: 60, sleepStrategy: () => 1_000 });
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
