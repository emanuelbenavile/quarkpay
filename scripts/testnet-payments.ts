// Pays and cheats on testnet with the deployed contract, and compares USDC
// balances after every step. It creates new accounts on each run and stops
// with an error if any number is off.
import assert from "node:assert/strict";
import { setTimeout as sleep } from "node:timers/promises";
import { Address, Keypair, Operation, rpc, xdr } from "@stellar/stellar-sdk";
import { type Channel, type Claim, calls, claimArgs, ContractError, type Terms } from "../protocol/channel.ts";
import { anchorOf, hashTimes, keyOf, newLastKey } from "../protocol/keychain.ts";
import { signVoucher, voucherMessage } from "../protocol/voucher.ts";
import {
  balance, build, buyUsdc, contractId, errorOf, invoke, link, newParty, type Party, passphrase, prepare, read, type Sent,
  simulate, submit, trustUsdc, USDC, usdc,
} from "./testnet.ts";

/** How long the channels stay open: enough for every claim, short enough to wait for. */
const OPEN_SECONDS = 60;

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

// ---------------------------------------------------------------- balances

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

console.log(`Contract ${contractId}\n\n1. New accounts, with USDC bought on the testnet exchange`);
parties.push(...(await Promise.all(["buyer A", "buyer B", "provider A", "provider B"].map(newParty))));
const [buyerA, buyerB, providerA, providerB] = parties as [Party, Party, Party, Party];
await Promise.all([buyUsdc(buyerA), buyUsdc(buyerB), trustUsdc(providerA), trustUsdc(providerB)]);
await checkBalances("start", [[buyerA, 10_000_000n], [buyerB, 10_000_000n], [providerA, 0n], [providerB, 0n]]);

console.log("\n2. Two buyers open at the same moment, with different prices and anchors");
// Both use the same session key on purpose: a voucher crossed between them can
// only fail because of the channel id inside it.
const session = Keypair.random();
const token = USDC.contractId(passphrase);

async function prepareOpen(name: string, buyer: Party, provider: Party, price: bigint, maxBlocks: number) {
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
  const deposit = price * BigInt(maxBlocks);
  const tx = await prepare(buyer, calls.open(contractId, terms));
  return async () => {
    const sent = await submit(buyer, tx);
    assert.ok(sent.ok, `${buyer.name}: ${link(sent.hash)} failed`);
    const id = new Uint8Array(sent.value as Uint8Array);
    log(`channel ${name}: ${maxBlocks} blocks at ${usdc(price)}, deposit ${usdc(deposit)}, ledger ${sent.ledger}`, sent);
    const claim = (blocks: number): Claim => ({
      id, blocks, key: keyOf(lastKey, maxBlocks, blocks),
      signature: signVoucher(session, passphrase, contractId, id, blocks),
    });
    return { name, buyer, id, terms, claim, deposit };
  };
}

// Both are simulated before either is sent, so neither knows about the other.
const [openA, openB] = await Promise.all([
  prepareOpen("A", buyerA, providerA, 100_000n, 3),
  prepareOpen("B", buyerB, providerB, 250_000n, 4),
]);
const [a, b] = await Promise.all([openA(), openB()]);
assert.notDeepEqual(a.id, b.id);
await checkBalances("open", [[buyerA, -a.deposit], [buyerB, -b.deposit]]);
const again = await simulate(buyerA, calls.open(contractId, a.terms));
assert.equal(errorOf(again), `#${ContractError.ChannelExists}`, "the same terms opened twice");
console.log("  opening again with the same terms: the contract says no");
assert.deepEqual(
  new Uint8Array((await read(buyerA, calls.voucherMessage(contractId, a.id, 1))) as Uint8Array),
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
log(`voucher of channel ${a.name} used in channel ${b.name}, rejected`, badVoucher);
await checkBalances("cheats");

console.log("\n4. Honest claims");
const [paidA, paidB] = await Promise.all([
  invoke(providerA, calls.claim(contractId, firstA)),
  invoke(providerB, calls.claim(contractId, firstB)),
]);
assert.equal(paidA.value, 100_000n);
assert.equal(paidB.value, 500_000n);
log(`channel ${a.name}: block 1 for ${usdc(100_000n)}`, paidA);
log(`channel ${b.name}: blocks 1 and 2 in one claim for ${usdc(500_000n)}`, paidB);
await checkBalances("claims", [[providerA, 100_000n], [providerB, 500_000n]]);

const [channelA, channelB] = (await Promise.all(
  [a, b].map(({ id }) => read(buyerA, calls.get(contractId, id))),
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

console.log("\n6. Each buyer takes back what was not claimed");
const early = await simulate(buyerB, calls.recover(contractId, b.id));
assert.equal(errorOf(early), `#${ContractError.NotExpired}`, "recovered before the deadline");
console.log("  before the deadline the contract says no");

async function recoverWhenDue({ name, buyer, id }: typeof a, amount: bigint): Promise<void> {
  for (let i = 0; ; i++) {
    const simulation = await simulate(buyer, calls.recover(contractId, id));
    if (rpc.Api.isSimulationSuccess(simulation)) break;
    assert.equal(errorOf(simulation), `#${ContractError.NotExpired}`);
    assert.ok(i < 120, "the deadline never came");
    await sleep(1_000);
  }
  const sent = await invoke(buyer, calls.recover(contractId, id));
  assert.equal(sent.value, amount);
  log(`channel ${name}: ${usdc(amount)} back`, sent);
}
const leftA = a.deposit - 100_000n;
const leftB = b.deposit - 500_000n;
await Promise.all([recoverWhenDue(a, leftA), recoverWhenDue(b, leftB)]);
await checkBalances("recover", [[buyerA, leftA], [buyerB, leftB]]);

assert.equal([...expected.values()].reduce((sum, units) => sum + units, 0n), 20_000_000n);
console.log("\nEvery balance matched. What the buyers lost is what the providers were paid, to the last unit.");
