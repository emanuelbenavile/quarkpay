// Asks the same five questions twice on testnet: all in one channel, and each in its own.
// The third answer is stopped half way in both. Prints every transaction, its fee and how
// long the first text took. Start the Worker first, `npm run server`.
import "../proxy/http1.ts";
import assert from "node:assert/strict";
import { setTimeout as sleep } from "node:timers/promises";
import { rpc, scValToNative } from "@stellar/stellar-sdk";
import { calls, type Channel } from "../protocol/channel.ts";
import { fromHex, toHex } from "../protocol/hex.ts";
import { buy, type OpenChannel, type Purchase, recover } from "../web/src/buyer.ts";
import type { Provider } from "../web/src/data.ts";
import { walletOf } from "../web/src/network.ts";
import { balance, buyUsdc, contractId, newParty, type Party, read, usdc } from "./testnet.ts";

const worker = process.env.WORKER_URL ?? "http://localhost:8787";
const network = new rpc.Server("https://soroban-testnet.stellar.org");
const QUESTIONS = [
  "Explain in 100 words what a payment channel is.",
  "Explain in 100 words how a vending machine works.",
  "Write a 300 word story about a lighthouse.",
  "Explain in 100 words why the sky is blue.",
  "Explain in 100 words how bread rises.",
];
const STOPPED = 2; // the position of the question that is stopped, after two blocks
const BLOCKS = 4; // the longest answer

const provider: Provider = await (await fetch(`${worker}/provider`)).json();
const model = provider.models[0]!;
const { sequence: startLedger } = await network.getLatestLedger();

interface Asked extends Purchase { firstTextMs: number }

async function askAll(name: string, party: Party, seconds: number, channelBlocks: number, shared?: OpenChannel[]): Promise<Asked[]> {
  const asked: Asked[] = [];
  for (const [index, content] of QUESTIONS.entries()) {
    const stop = new AbortController();
    const started = performance.now();
    let purchase!: Purchase;
    let firstTextMs = 0;
    await buy(
      {
        wallet: walletOf(party.keys), provider, server: worker, model: model.id, maxBlocks: BLOCKS, channelBlocks, seconds,
        messages: [{ role: "user", content }],
      },
      stop.signal,
      (next) => {
        purchase = next;
        if (next.opened === 1) firstTextMs ||= performance.now() - started;
        if (index === STOPPED && next.opened === 2) stop.abort();
      },
      shared ?? [],
    );
    if (purchase.stage !== "finished") throw purchase.error;
    assert.equal(purchase.stopped, index === STOPPED);
    console.log(
      `${name} ${index + 1}: first text in ${(firstTextMs / 1_000).toFixed(1)} s, ${purchase.opened} blocks read, ` +
      `${purchase.signed} paid${purchase.reused ? ", no transaction" : ""}${purchase.stopped ? ", stopped" : ""}`,
    );
    asked.push({ ...purchase, firstTextMs });
  }
  return asked;
}

/** Waits for the claims, brings the rest back at each deadline and adds up what the network charged. */
async function settle(party: Party, before: bigint, asked: Asked[]) {
  const channels = new Map(asked.map(({ channel, deadline }) => [channel!, deadline!]));
  const paid = asked.reduce((sum, { signed }) => sum + signed, 0);
  let claimed = 0;
  await Promise.all([...channels].map(async ([channel, deadline]) => {
    await sleep(Math.max(0, deadline * 1_000 - Date.now()));
    claimed += ((await read(party, calls.get(contractId, fromHex(channel, 32)!))) as Channel).claimed_blocks;
    await recover(walletOf(party.keys), contractId, channel);
  }));
  assert.equal(claimed, paid, "the provider collected something else than what was signed");
  assert.equal(before - (await balance(party)), BigInt(model.price_per_block) * BigInt(paid));

  const transactions: { type: string; hash: string; fee: number }[] = [];
  let cursor: string | undefined;
  for (;;) {
    const filters: rpc.Api.EventFilter[] = [{ type: "contract", contractIds: [contractId] }];
    const page = await network.getEvents(cursor ? { filters, cursor, limit: 200 } : { filters, startLedger, limit: 200 });
    for (const { topic, txHash } of page.events) {
      const [type, id] = topic.map((one) => scValToNative(one) as unknown);
      if (!channels.has(toHex(id as Uint8Array))) continue;
      const found = await network.getTransaction(txHash);
      assert.equal(found.status, "SUCCESS");
      transactions.push({ type: String(type), hash: txHash, fee: Number((found as rpc.Api.GetSuccessfulTransactionResponse).resultXdr.feeCharged) });
    }
    if (page.events.length < 200) break;
    cursor = page.cursor;
  }
  return { paid, transactions };
}

const [one, many] = [await newParty("one channel"), await newParty("five channels")] as const;
await Promise.all([buyUsdc(one), buyUsdc(many)]);
const before = [await balance(one), await balance(many)] as const;
console.log(`Testnet, ${model.name}, contract ${contractId}\n`);
const channels: OpenChannel[] = [];
const asked = await Promise.all([
  askAll("One channel  ", one, 240, 40, channels),
  askAll("Five channels", many, 120, BLOCKS),
]);
assert.equal(new Set(asked[0].map(({ channel }) => channel)).size, 1);
assert.equal(new Set(asked[1].map(({ channel }) => channel)).size, QUESTIONS.length);
console.log("\nWaiting for the claims and the deadlines");

const settled = await Promise.all([settle(one, before[0], asked[0]), settle(many, before[1], asked[1])]);
for (const [index, name] of ["One channel", "Five channels"].entries()) {
  const { paid, transactions } = settled[index]!;
  const later = asked[index]!.slice(1).map(({ firstTextMs }) => firstTextMs / 1_000);
  const fee = transactions.reduce((sum, one) => sum + one.fee, 0);
  console.log(`\n${name}: ${transactions.length} transactions, ${(fee / 1e7).toFixed(7)} XLM in fees, ` +
    `${usdc(BigInt(model.price_per_block) * BigInt(paid))} USDC for ${paid} blocks`);
  console.log(`  first text: ${(asked[index]![0]!.firstTextMs / 1_000).toFixed(1)} s, then ${later.map((s) => s.toFixed(1)).join(", ")} s`);
  for (const { type, hash, fee } of transactions) console.log(`  ${type.padEnd(12)} ${(fee / 1e7).toFixed(7)} XLM  ${hash}`);
}
