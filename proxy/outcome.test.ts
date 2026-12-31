// A deposit that was sent is on Stellar or not, whatever happens to the connection.
import assert from "node:assert/strict";
import { mock, test } from "node:test";
import { outcome } from "../web/src/network.ts";

const lost = new Error("fetch failed");

/** Looks with these results in order, a second apart. The last one repeats. */
async function look(expiry: number, ...results: (Error | string)[]) {
  mock.timers.reset();
  mock.timers.enable({ apis: ["setTimeout", "Date"], now: 0 });
  let looks = 0;
  let over = false;
  const ending = outcome(async () => {
    const result = results[Math.min(looks++, results.length - 1)]!;
    if (result instanceof Error) throw result;
    return { status: result };
  }, expiry).finally(() => { over = true; });
  ending.catch(() => undefined);
  while (!over) {
    for (let turn = 0; turn < 5; turn++) await new Promise((done) => setImmediate(done));
    if (!over) mock.timers.tick(1_000);
  }
  return ending;
}

test("a lost connection does not make a deposit that landed look failed", async () => {
  assert.equal((await look(180_000, lost, lost, "NOT_FOUND", lost, "SUCCESS")).status, "SUCCESS");
  assert.equal((await look(180_000, lost, "FAILED")).status, "FAILED");
});

test("not found is final only when the transaction expired", async () => {
  assert.equal((await look(5_000, "NOT_FOUND", "NOT_FOUND", "SUCCESS")).status, "SUCCESS");
  assert.equal((await look(5_000, "NOT_FOUND")).status, "NOT_FOUND");
});

test("without any answer it says that it does not know", async () => {
  await assert.rejects(look(5_000, lost), /Stellar did not answer/);
});
