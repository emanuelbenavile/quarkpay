// Runs the real `pay` of the server in Node, with a Map as its storage.
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { test } from "node:test";
import { Keypair, Networks, verify } from "@stellar/stellar-sdk";
import { type Forged, forgeries } from "../protocol/forge.ts";
import { toHex } from "../protocol/hex.ts";
import { hashTimes } from "../protocol/keychain.ts";
import { signVoucher, voucherMessage } from "../protocol/voucher.ts";
import deployment from "../deployments/testnet.json" with { type: "json" };

// What Cloudflare gives the server and Node does not have.
const worker = "export class DurableObject { constructor(ctx, env) { this.ctx = ctx; this.env = env; } }";
registerHooks({
  resolve(name, context, next) {
    if (name === "cloudflare:workers") {
      return { url: `data:text/javascript,${encodeURIComponent(worker)}`, shortCircuit: true };
    }
    const found = next(name, context);
    return name.endsWith(".json") ? { ...found, importAttributes: { type: "json" } } : found;
  },
});
// Not a literal, because the types of the server clash with the ones of Node.
const { Answer } = await import(new URL("./src/answer.ts", import.meta.url).href);

const channel = new Uint8Array(32).fill(7);
const message = (blocks: number) => voucherMessage(Networks.TESTNET, deployment.contract, channel, blocks);

/** An answer with two blocks written, for a channel that was opened with `sessionKey`. */
function answerFor(sessionKey: Uint8Array, reserve = async () => true) {
  const stored = new Map<string, any>([["block:0001", new Uint8Array(1)], ["block:0002", new Uint8Array(1)]]);
  stored.set("sale", {
    quote: { id: "00", model: "m", price_per_block: "1", max_blocks: 2, deadline: Math.floor(Date.now() / 1_000) + 900 },
    channel, sessionKey,
  });
  const kv = {
    get: (name: string) => stored.get(name),
    put: (name: string, value: unknown) => void stored.set(name, value),
    list: ({ prefix }: { prefix: string }) => [...stored].filter(([name]) => name.startsWith(prefix)),
  };
  const ctx = { id: { name: "anchor" }, storage: { kv, setAlarm: async () => {} } };
  const answer = new Answer(ctx, { NETWORK_PASSPHRASE: Networks.TESTNET, QUOTE_SECRET: "test", CLAIM_QUEUE: { getByName: () => ({ reserve }) } });
  return { answer, stored };
}

test("an honest voucher gets its key and is kept to be claimed", async () => {
  const session = Keypair.random();
  const { answer, stored } = answerFor(session.rawPublicKey());
  const keys: Uint8Array[] = [];
  for (const blocks of [1, 2]) {
    const signature = signVoucher(session, Networks.TESTNET, deployment.contract, channel, blocks);
    const { key, error } = await answer.pay(blocks, signature);
    assert.equal(error, undefined);
    keys.push(Buffer.from(key, "hex"));
    assert.deepEqual(stored.get("voucher").signature, signature);
  }
  assert.equal(toHex(hashTimes(keys[1]!, 1)), toHex(keys[0]!));
});

test("without a turn to collect there is no key and nothing is kept", async () => {
  const session = Keypair.random();
  const { answer, stored } = answerFor(session.rawPublicKey(), async () => false);
  const signature = signVoucher(session, Networks.TESTNET, deployment.contract, channel, 1);
  assert.deepEqual(await answer.pay(1, signature), { error: "no time left to collect this payment before the deadline", status: 409 });
  assert.deepEqual([stored.has("voucher"), stored.has("reserved")], [false, false]);
});

test("a deadline that comes while the turn is reserved gives no key", async () => {
  const session = Keypair.random();
  const { answer, stored } = answerFor(session.rawPublicKey(), async () => {
    stored.clear();
    return true;
  });
  const signature = signVoucher(session, Networks.TESTNET, deployment.contract, channel, 1);
  assert.deepEqual(await answer.pay(1, signature), { error: "this answer has not started", status: 409 });
  assert.equal(stored.size, 0);
});

for (const [name, forge] of Object.entries(forgeries)) {
  test(`no key for a signature that the contract rejects: ${name}`, async () => {
    for (const blocks of [1, 2]) {
      const { key, signature }: Forged = forge(message(blocks));
      assert.equal(verify(message(blocks), signature, key), true, "the SDK alone does not notice it");
      const { answer, stored } = answerFor(key);
      assert.deepEqual(await answer.pay(blocks, signature), { error: "the voucher is not valid", status: 422 });
      assert.equal(stored.has("voucher"), false);
    }
  });
}
