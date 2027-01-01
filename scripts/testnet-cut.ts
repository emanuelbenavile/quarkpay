// Cuts the connection of an app in the middle of a paid answer, on testnet, and asks again with
// the same Idempotency-Key. Then it counts the vouchers signed: the answer has to be paid once.
// It uses the live provider. Set WORKER_URL for another one.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { createInterface } from "node:readline";
import { setTimeout as sleep } from "node:timers/promises";

const provider = process.env.WORKER_URL ?? "https://quarkpay.emanuel-benavides.workers.dev";
const PORT = 4_120;

const program = spawn(process.execPath, ["proxy/index.ts", "--port", String(PORT), "--cap", "0.5", "--server", provider], {
  cwd: new URL("..", import.meta.url), stdio: ["ignore", "pipe", "inherit"],
});
process.on("exit", () => program.kill());
const printed: string[] = [];
let started = () => {};
let ended = (_: Error) => {};
const ready = new Promise<void>((done, fail) => { started = done; ended = fail; });
createInterface(program.stdout).on("line", (line) => {
  printed.push(line);
  if (line) console.log(`  | ${line}`);
  if (line.includes("Models")) started();
});
program.on("exit", (code) => ended(new Error(`The local endpoint ended with ${code}`)));
await ready;

/** Blocks signed so far, from what the endpoint prints when an answer ends. */
const signed = () => printed.reduce((total, line) => total + Number(/: (\d+) blocks?,/.exec(line)?.[1] ?? 0), 0);

interface Chunk { choices: { delta: { content?: string } }[]; quarkpay?: { channel: string; blocks: number } }

/** Asks for a long answer and reads it. With `cutAfter`, the connection is cut after that many blocks. */
async function ask(key: string, cutAfter = Infinity): Promise<{ blocks: string[]; details?: Chunk["quarkpay"] }> {
  const response = await fetch(`http://127.0.0.1:${PORT}/v1/chat/completions`, {
    method: "POST",
    headers: { "content-type": "application/json", "idempotency-key": key },
    body: JSON.stringify({
      model: "granite-4-micro", stream: true, max_tokens: 600,
      messages: [{ role: "user", content: "Write 300 words about how a lighthouse works." }],
    }),
  });
  assert.equal(response.status, 200, response.ok ? "" : await response.text());
  const blocks: string[] = [];
  let details: Chunk["quarkpay"];
  let rest = "";
  for await (const text of response.body!.pipeThrough(new TextDecoderStream())) {
    const found = (rest + text).split("\n\n");
    rest = found.pop()!;
    for (const event of found) {
      if (!event.startsWith("data: {")) continue;
      const chunk = JSON.parse(event.slice("data: ".length)) as Chunk;
      const content = chunk.choices?.[0]?.delta.content;
      if (content) blocks.push(content);
      details = chunk.quarkpay ?? details;
    }
    // Leaving the loop closes the connection.
    if (blocks.length >= cutAfter) break;
  }
  return { blocks, ...(details && { details }) };
}

const key = randomUUID();
console.log("\n1. The app asks, gets one block and loses the connection");
const cut = await ask(key, 1);
await sleep(1_000);
console.log("\n2. It asks again with the same Idempotency-Key");
const again = await ask(key);
await sleep(1_000);

const paid = signed();
console.log(`
Channel               ${again.details?.channel}
Before the cut        ${cut.blocks.length} block
After asking again    ${again.blocks.length} blocks, the whole answer
Vouchers signed       ${paid}`);
program.kill();
assert.equal(again.blocks[0], cut.blocks[0], "it is another answer");
assert.equal(paid, again.blocks.length, "the app paid for blocks that it did not get");
console.log("\nPaid once.");
process.exit();
