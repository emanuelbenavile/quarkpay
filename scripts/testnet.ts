// What the testnet scripts share: accounts, sending, reading and balances.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { setTimeout as sleep } from "node:timers/promises";
import {
  Account, Asset, BASE_FEE, Keypair, Networks, Operation, rpc, scValToNative, type Transaction, TransactionBuilder,
  type xdr,
} from "@stellar/stellar-sdk";

export const USDC = new Asset("USDC", "GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5");
export const passphrase = Networks.TESTNET;
const deployment = new URL("../deployments/testnet.json", import.meta.url);
export const contractId: string = JSON.parse(await readFile(deployment, "utf8")).contract;
const server = withRetries(new rpc.Server("https://soroban-testnet.stellar.org"));

export interface Party {
  name: string;
  keys: Keypair;
  account: Account;
}

export interface Sent {
  hash: string;
  ledger: number;
  value: unknown;
}

let lastLedger = 0;

/**
 * Repeats a call when the connection drops, never when the network answers.
 * Sending the same signed transaction twice is safe: it can only enter once.
 */
function withRetries(target: rpc.Server): rpc.Server {
  return new Proxy(target, {
    get(object, name, proxy) {
      const member: unknown = Reflect.get(object, name, proxy);
      if (typeof member !== "function") return member;
      return async (...args: unknown[]) => {
        for (let attempt = 1; ; attempt++) {
          try {
            return await member.apply(object, args);
          } catch (error) {
            const dropped = error instanceof Error && /fetch failed|timeout|terminated/i.test(error.message);
            if (!dropped || attempt === 6) throw error;
            await sleep(attempt * 500);
          }
        }
      };
    },
  });
}

export async function newParty(name: string): Promise<Party> {
  const keys = Keypair.random();
  await server.fundAddress(keys.publicKey()).catch(async (error: unknown) => {
    // A repeated request fails if the first one did create the account.
    await server.getAccount(keys.publicKey()).catch(() => { throw error; });
  });
  return { name, keys, account: await server.getAccount(keys.publicKey()) };
}

export function build(from: Party, ...operations: xdr.Operation[]): Transaction {
  const builder = new TransactionBuilder(from.account, { fee: String(Number(BASE_FEE) * 100), networkPassphrase: passphrase });
  for (const operation of operations) builder.addOperation(operation);
  return builder.setTimeout(60).build();
}

/** Signs, sends and waits. Says whether the network accepted it or not. */
export async function submit(from: Party, tx: Transaction): Promise<Sent & { ok: boolean }> {
  tx.sign(from.keys);
  let sent = await server.sendTransaction(tx);
  for (let i = 0; sent.status === "TRY_AGAIN_LATER" && i < 5; i++) {
    await sleep(2_000);
    sent = await server.sendTransaction(tx);
  }
  assert.ok(sent.status === "PENDING" || sent.status === "DUPLICATE", `${from.name}: not sent, ${sent.status}`);
  const done = await server.pollTransaction(sent.hash, { attempts: 40, sleepStrategy: () => 1_000 });
  assert.notEqual(done.status, rpc.Api.GetTransactionStatus.NOT_FOUND, `${from.name}: ${sent.hash} never arrived`);
  if (done.status === rpc.Api.GetTransactionStatus.NOT_FOUND) throw new Error("unreachable");
  lastLedger = Math.max(lastLedger, done.ledger);
  const ok = done.status === rpc.Api.GetTransactionStatus.SUCCESS;
  const value = ok && done.returnValue ? scValToNative(done.returnValue) : undefined;
  return { ok, hash: sent.hash, ledger: done.ledger, value };
}

async function classic(from: Party, ...operations: xdr.Operation[]): Promise<Sent> {
  const sent = await submit(from, build(from, ...operations));
  assert.ok(sent.ok, `${from.name}: ${link(sent.hash)} failed`);
  return sent;
}

/** Simulates without touching the sequence number of the account. */
export async function simulate(from: Party, operation: xdr.Operation) {
  const copy = { ...from, account: new Account(from.keys.publicKey(), from.account.sequenceNumber()) };
  return server.simulateTransaction(build(copy, operation));
}

export async function read(from: Party, operation: xdr.Operation): Promise<unknown> {
  const simulation = await simulate(from, operation);
  assert.ok(rpc.Api.isSimulationSuccess(simulation) && simulation.result, `read failed: ${errorOf(simulation)}`);
  return scValToNative(simulation.result.retval);
}

/** Simulates a call and returns it ready to sign. */
export async function prepare(from: Party, operation: xdr.Operation): Promise<Transaction> {
  const simulation = await simulate(from, operation);
  assert.ok(rpc.Api.isSimulationSuccess(simulation), `${from.name}: rejected, ${errorOf(simulation)}`);
  return rpc.assembleTransaction(build(from, operation), simulation).build();
}

export async function invoke(from: Party, operation: xdr.Operation): Promise<Sent> {
  const sent = await submit(from, await prepare(from, operation));
  assert.ok(sent.ok, `${from.name}: ${link(sent.hash)} failed`);
  return sent;
}

export function errorOf(simulation: rpc.Api.SimulateTransactionResponse): string {
  if (!rpc.Api.isSimulationError(simulation)) return "";
  const code = /Error\(Contract, #(\d+)\)/.exec(simulation.error)?.[1];
  if (code) return `#${code}`;
  return simulation.error.includes("Error(Crypto") ? "bad signature" : simulation.error.slice(0, 300);
}

export const link = (hash: string) => `https://stellar.expert/explorer/testnet/tx/${hash}`;
export const usdc = (units: bigint) => `${units / 10_000_000n}.${String(units % 10_000_000n).padStart(7, "0")}`;

export async function balanceOf(address: string): Promise<bigint> {
  // The public RPC has several nodes: wait for one that saw our last transaction.
  for (let i = 0; i < 20; i++) {
    const answer = await server.getAssetBalance(address, USDC, passphrase);
    if (answer.latestLedger >= lastLedger && answer.balanceEntry) return BigInt(answer.balanceEntry.amount);
    await sleep(1_000);
  }
  throw new Error(`no up to date balance for ${address}`);
}

export const balance = (party: Party) => balanceOf(party.keys.publicKey());

export const trustUsdc = (party: Party) => classic(party, Operation.changeTrust({ asset: USDC }));

/** Buys 1 test USDC with test XLM. */
export const buyUsdc = (party: Party) => classic(
  party,
  Operation.changeTrust({ asset: USDC }),
  Operation.pathPaymentStrictReceive({
    sendAsset: Asset.native(), sendMax: "50", destination: party.keys.publicKey(), destAsset: USDC, destAmount: "1", path: [],
  }),
);
