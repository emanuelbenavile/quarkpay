// Pays and cheats on testnet with the deployed contract, and compares USDC
// balances after every step. It creates new accounts on each run and stops
// with an error if any number is off.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { setTimeout as sleep } from "node:timers/promises";
import {
  Account, Address, Asset, BASE_FEE, Keypair, Networks, Operation, rpc, scValToNative, type Transaction,
  TransactionBuilder, xdr,
} from "@stellar/stellar-sdk";
import { type Channel, type Claim, calls, claimArgs, ContractError, type Terms } from "../protocol/channel.ts";
import { anchorOf, hashTimes, keyOf, newLastKey } from "../protocol/keychain.ts";
import { signVoucher, voucherMessage } from "../protocol/voucher.ts";

const USDC = new Asset("USDC", "GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5");
const passphrase = Networks.TESTNET;
const server = withRetries(new rpc.Server("https://soroban-testnet.stellar.org"));
const deployment = new URL("../deployments/testnet.json", import.meta.url);
const contractId: string = JSON.parse(await readFile(deployment, "utf8")).contract;

/** How long the channels stay open: enough for every claim, short enough to wait for. */
const OPEN_SECONDS = 60;

interface Party {
  name: string;
  keys: Keypair;
  account: Account;
}

interface Sent {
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

// ---------------------------------------------------------------- sending

function build(from: Party, ...operations: xdr.Operation[]): Transaction {
  const builder = new TransactionBuilder(from.account, { fee: String(Number(BASE_FEE) * 100), networkPassphrase: passphrase });
  for (const operation of operations) builder.addOperation(operation);
  return builder.setTimeout(60).build();
}

/** Signs, sends and waits. Says whether the network accepted it or not. */
async function submit(from: Party, tx: Transaction): Promise<Sent & { ok: boolean }> {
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
async function simulate(from: Party, operation: xdr.Operation) {
  const copy = { ...from, account: new Account(from.keys.publicKey(), from.account.sequenceNumber()) };
  return server.simulateTransaction(build(copy, operation));
}

async function read(from: Party, operation: xdr.Operation): Promise<unknown> {
  const simulation = await simulate(from, operation);
  assert.ok(rpc.Api.isSimulationSuccess(simulation) && simulation.result, `read failed: ${errorOf(simulation)}`);
  return scValToNative(simulation.result.retval);
}

async function invoke(from: Party, operation: xdr.Operation): Promise<Sent> {
  const simulation = await simulate(from, operation);
  assert.ok(rpc.Api.isSimulationSuccess(simulation), `${from.name}: rejected, ${errorOf(simulation)}`);
  const sent = await submit(from, rpc.assembleTransaction(build(from, operation), simulation).build());
  assert.ok(sent.ok, `${from.name}: ${link(sent.hash)} failed`);
  return sent;
}

/**
 * Sends a claim that the simulator rejects, as a cheater with their own tools
 * would. It borrows the resources of an honest claim, so the transaction
 * reaches the contract and it is the contract that says no.
 */
async function cheat(from: Party, claim: Claim, honest: rpc.Api.SimulateTransactionSuccessResponse): Promise<Sent> {
  const call = new xdr.InvokeContractArgs({
    contractAddress: Address.fromString(contractId).toScAddress(),
    functionName: "claim",
    args: claimArgs(claim),
  });
  const auth = new xdr.SorobanAuthorizationEntry({
    credentials: xdr.SorobanCredentials.sorobanCredentialsSourceAccount(),
    rootInvocation: new xdr.SorobanAuthorizedInvocation({
      function: xdr.SorobanAuthorizedFunction.sorobanAuthorizedFunctionTypeContractFn(call),
      subInvocations: [],
    }),
  });
  const operation = Operation.invokeContractFunction({
    contract: contractId, function: "claim", args: claimArgs(claim), auth: [auth],
  });
  const sent = await submit(from, rpc.assembleTransaction(build(from, operation), honest).build());
  assert.equal(sent.ok, false, `the network accepted a cheat: ${link(sent.hash)}`);
  return sent;
}

async function honestSimulation(from: Party, claim: Claim): Promise<rpc.Api.SimulateTransactionSuccessResponse> {
  const simulation = await simulate(from, calls.claim(contractId, claim));
  assert.ok(rpc.Api.isSimulationSuccess(simulation), `an honest claim was rejected: ${errorOf(simulation)}`);
  return simulation;
}

/** Why the simulator rejects a claim: "#10", or "bad signature". */
async function reason(from: Party, claim: Claim): Promise<string> {
  const simulation = await simulate(from, calls.claim(contractId, claim));
  assert.ok(rpc.Api.isSimulationError(simulation), "the simulator accepted a cheat");
  return errorOf(simulation);
}

function errorOf(simulation: rpc.Api.SimulateTransactionResponse): string {
  if (!rpc.Api.isSimulationError(simulation)) return "";
  const code = /Error\(Contract, #(\d+)\)/.exec(simulation.error)?.[1];
  if (code) return `#${code}`;
  return simulation.error.includes("Error(Crypto") ? "bad signature" : simulation.error.slice(0, 300);
}

// ---------------------------------------------------------------- balances

const link = (hash: string) => `https://stellar.expert/explorer/testnet/tx/${hash}`;
const usdc = (units: bigint) => `${units / 10_000_000n}.${String(units % 10_000_000n).padStart(7, "0")}`;

async function balance(party: Party): Promise<bigint> {
  // The public RPC has several nodes: wait for one that saw our last transaction.
  for (let i = 0; i < 20; i++) {
    const answer = await server.getAssetBalance(party.keys.publicKey(), USDC, passphrase);
    if (answer.latestLedger >= lastLedger && answer.balanceEntry) return BigInt(answer.balanceEntry.amount);
    await sleep(1_000);
  }
  throw new Error(`no up to date balance for ${party.name}`);
}

const parties: Party[] = [];
const expected = new Map<Party, bigint>();

/** Applies the changes we expect and compares with what the network says. */
async function checkBalances(step: string, changes: [Party, bigint][] = []): Promise<void> {
  for (const [party, change] of changes) expected.set(party, (expected.get(party) ?? 0n) + change);
  const actual = await Promise.all(parties.map(balance));
  parties.forEach((party, i) => assert.equal(actual[i], expected.get(party), `${step}: balance of ${party.name}`));
  console.log(`  balances match  ${parties.map((party, i) => `${party.name} ${usdc(actual[i]!)}`).join("  ")}`);
}

function log(what: string, sent: Sent): void {
  console.log(`  ${what}\n    ${link(sent.hash)}`);
}

// ---------------------------------------------------------------- the run

async function newParty(name: string): Promise<Party> {
  const keys = Keypair.random();
  await server.fundAddress(keys.publicKey()).catch(async (error: unknown) => {
    // A repeated request fails if the first one did create the account.
    await server.getAccount(keys.publicKey()).catch(() => { throw error; });
  });
  return { name, keys, account: await server.getAccount(keys.publicKey()) };
}

console.log(`Contract ${contractId}\n\n1. New accounts, with USDC bought on the testnet exchange`);
parties.push(...(await Promise.all(["buyer", "provider A", "provider B"].map(newParty))));
const [buyer, providerA, providerB] = parties as [Party, Party, Party];
const trust = Operation.changeTrust({ asset: USDC });
await Promise.all([
  classic(buyer, trust, Operation.pathPaymentStrictReceive({
    sendAsset: Asset.native(), sendMax: "50", destination: buyer.keys.publicKey(), destAsset: USDC, destAmount: "1", path: [],
  })),
  classic(providerA, trust),
  classic(providerB, trust),
]);
await checkBalances("start", [[buyer, 10_000_000n], [providerA, 0n], [providerB, 0n]]);

console.log("\n2. Two channels with different prices and anchors");
// Both use the same session key on purpose: a voucher crossed between them can
// only fail because of the channel id inside it.
const session = Keypair.random();
const token = USDC.contractId(passphrase);

async function open(provider: Party, price: bigint, maxBlocks: number) {
  const lastKey = newLastKey();
  const terms: Terms = {
    buyer: buyer.keys.publicKey(),
    provider: provider.keys.publicKey(),
    token,
    session_key: session.rawPublicKey(),
    anchor: anchorOf(lastKey, maxBlocks),
    price_per_block: price,
    max_blocks: maxBlocks,
    deadline: BigInt(Math.floor(Date.now() / 1000) + OPEN_SECONDS),
  };
  const sent = await invoke(buyer, calls.open(contractId, terms));
  const id = sent.value as bigint;
  const deposit = price * BigInt(maxBlocks);
  log(`channel ${id}: ${maxBlocks} blocks at ${usdc(price)}, deposit ${usdc(deposit)}`, sent);
  await checkBalances(`open ${id}`, [[buyer, -deposit]]);
  const claim = (blocks: number): Claim => ({
    id, blocks, key: keyOf(lastKey, maxBlocks, blocks),
    signature: signVoucher(session, passphrase, contractId, id, blocks),
  });
  return { id, terms, claim, deposit };
}

const a = await open(providerA, 100_000n, 3);
const b = await open(providerB, 250_000n, 4);
assert.notEqual(a.id, b.id);
assert.deepEqual(
  new Uint8Array((await read(buyer, calls.voucherMessage(contractId, a.id, 1))) as Uint8Array),
  voucherMessage(passphrase, contractId, a.id, 1),
  "the voucher bytes differ from the contract's",
);

console.log("\n3. Cheats before any payment");
const firstA = a.claim(1);
const firstB = b.claim(2);
const [honestA, honestB] = await Promise.all([honestSimulation(providerA, firstA), honestSimulation(providerB, firstB)]);
const wrongKey: Claim = { ...firstA, key: newLastKey() };
const crossed: Claim = { ...firstB, signature: a.claim(2).signature };
assert.equal(await reason(providerA, wrongKey), `#${ContractError.WrongKey}`);
assert.equal(await reason(providerB, crossed), "bad signature");
const [badKey, badVoucher] = await Promise.all([
  cheat(providerA, wrongKey, honestA),
  cheat(providerB, crossed, honestB),
]);
log("wrong key, rejected", badKey);
log(`voucher of channel ${a.id} used in channel ${b.id}, rejected`, badVoucher);
await checkBalances("cheats");

console.log("\n4. Honest claims");
const [paidA, paidB] = await Promise.all([
  invoke(providerA, calls.claim(contractId, firstA)),
  invoke(providerB, calls.claim(contractId, firstB)),
]);
assert.equal(paidA.value, 100_000n);
assert.equal(paidB.value, 500_000n);
log(`channel ${a.id}: block 1 for ${usdc(100_000n)}`, paidA);
log(`channel ${b.id}: blocks 1 and 2 in one claim for ${usdc(500_000n)}`, paidB);
await checkBalances("claims", [[providerA, 100_000n], [providerB, 500_000n]]);

const [channelA, channelB] = (await Promise.all(
  [a, b].map(({ id }) => read(buyer, calls.get(contractId, id))),
)) as [Channel, Channel];
for (const [channel, opened, claim] of [[channelA, a, firstA], [channelB, b, firstB]] as const) {
  assert.equal(channel.claimed_blocks, claim.blocks);
  // The key is now public, and anyone can check it against the anchor.
  assert.deepEqual(new Uint8Array(channel.last_key), claim.key);
  assert.deepEqual(hashTimes(new Uint8Array(channel.last_key), claim.blocks), opened.terms.anchor);
}
assert.notDeepEqual(channelA.last_key, channelB.last_key);

console.log("\n5. The same claim again");
assert.equal(await reason(providerA, firstA), `#${ContractError.NothingToClaim}`);
log("repeated claim, rejected", await cheat(providerA, firstA, honestA));
await checkBalances("repeated claim");

console.log("\n6. The buyer takes back what was not claimed");
const early = await simulate(buyer, calls.recover(contractId, b.id));
assert.equal(errorOf(early), `#${ContractError.NotExpired}`, "recovered before the deadline");
console.log("  before the deadline the contract says no");
const left = { a: a.deposit - 100_000n, b: b.deposit - 500_000n };

async function recoverWhenDue(id: bigint, amount: bigint): Promise<void> {
  for (let i = 0; ; i++) {
    const simulation = await simulate(buyer, calls.recover(contractId, id));
    if (rpc.Api.isSimulationSuccess(simulation)) break;
    assert.equal(errorOf(simulation), `#${ContractError.NotExpired}`);
    assert.ok(i < 120, "the deadline never came");
    await sleep(1_000);
  }
  const sent = await invoke(buyer, calls.recover(contractId, id));
  assert.equal(sent.value, amount);
  log(`channel ${id}: ${usdc(amount)} back`, sent);
  await checkBalances(`recover ${id}`, [[buyer, amount]]);
}
await recoverWhenDue(a.id, left.a);
await recoverWhenDue(b.id, left.b);

assert.equal([...expected.values()].reduce((sum, units) => sum + units, 0n), 10_000_000n);
console.log("\nEvery balance matched. What the buyer lost is what the providers were paid, to the last unit.");
