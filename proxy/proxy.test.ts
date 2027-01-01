import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { bytesOf, readCall } from "./call.ts";
import { Budget, toUnits } from "./budget.ts";
import { ChatError, finishReason, readAsk } from "./chat.ts";
import { Prices } from "./prices.ts";

const provider = {
  tokens_per_block: 100, max_blocks: 20,
  models: [{ id: "a", name: "A", price_per_block: "100000" }, { id: "b", name: "B", price_per_block: "50000" }],
};
const hello = [{ role: "user", content: "Hello" }];
const read = (part: object, only?: string) => readAsk({ model: "a", messages: hello, ...part }, provider, only);
const refused = (part: object, status = 400) =>
  assert.throws(() => read(part), (error) => error instanceof ChatError && error.status === status);

test("the npm package asks for the versions that are tested here", () => {
  const read = (path: string) => JSON.parse(readFileSync(new URL(path, import.meta.url), "utf8")) as { dependencies: Record<string, string> };
  const root = read("../package.json").dependencies;
  for (const [name, version] of Object.entries(read("./package.json").dependencies)) assert.equal(version, root[name], name);
});

test("a plain request is read as it is", () => {
  assert.deepEqual(read({ temperature: 0.2, stream: true }), {
    model: "a", messages: hello, maxBlocks: 20, temperature: 0.2, stream: true,
  });
});

test("tokens become blocks, within what the provider sells", () => {
  assert.equal(read({ max_tokens: 1 }).maxBlocks, 1);
  assert.equal(read({ max_tokens: 101 }).maxBlocks, 2);
  assert.equal(read({ max_completion_tokens: 300, max_tokens: 100 }).maxBlocks, 3);
  assert.equal(read({ max_tokens: 100_000 }).maxBlocks, 20);
  for (const max_tokens of [0, -1, 1.5, "100"]) refused({ max_tokens });
});

test("text parts are joined and developer messages are system ones", () => {
  const messages = [
    { role: "developer", content: "Be brief" },
    { role: "user", content: [{ type: "text", text: "one" }, { type: "text", text: "two" }] },
  ];
  assert.deepEqual(read({ messages }).messages, [
    { role: "system", content: "Be brief" }, { role: "user", content: "one\ntwo" },
  ]);
});

test("what cannot be answered is refused before paying", () => {
  refused({ model: "gpt" }, 404);
  refused({ messages: [] });
  refused({ messages: [{ role: "user", content: "" }] });
  refused({ messages: [{ role: "tool", content: "x" }] });
  refused({ messages: [{ role: "user", content: [{ type: "image_url", image_url: {} }] }] });
  refused({ messages: [{ role: "user", content: "x".repeat(8_001) }] });
  refused({ messages: [{ role: "user", content: "語".repeat(7_000) }] });
  refused({ tools: [{}] });
  refused({ n: 2 });
  refused({ stop: "." });
  refused({ temperature: 3 });
  refused({ response_format: { type: "json_object" } });
  assert.equal(read({ tools: [], n: 1, stop: null, response_format: { type: "text" } }).model, "a");
});

test("one model can answer for all", () => {
  assert.equal(read({ model: "gpt" }, "b").model, "b");
});

test("the budget never lets more than the cap be signed", () => {
  const budget = new Budget(10n);
  assert.equal(budget.hold(2, 3n), 2);
  assert.equal(budget.hold(2, 3n), 1, "what another answer holds is not free");
  assert.equal(budget.hold(1, 3n), 0);
  budget.settle(2, 1, 3n);
  assert.equal(budget.spent, 3n);
  assert.equal(budget.hold(5, 3n), 1);
});

test("a deposit only counts what no other answer can still spend", () => {
  const budget = new Budget(10n);
  const held = budget.hold(3, 2n);
  assert.equal(budget.fits(2n), 2);
  assert.equal(budget.fits(2n), 2, "asking does not hold anything");
  budget.settle(held, 1, 2n);
  assert.equal(budget.fits(2n), 4);
  assert.equal(budget.fits(3n), 2, "part of a block does not count");
});

test("amounts are read exactly", () => {
  assert.equal(toUnits("1"), 10_000_000n);
  assert.equal(toUnits("0.0000001"), 1n);
  for (const text of ["0", "-1", "1e3", "", "0.00000001", "1,5"]) assert.equal(toUnits(text), undefined);
});

test("an answer is cut only when the last block allowed is full", () => {
  const full = "x".repeat(400);
  assert.equal(finishReason([full, full], 2, 100), "length");
  assert.equal(finishReason([full, "Bye."], 2, 100), "stop");
  assert.equal(finishReason([full], 2, 100), "stop");
});

test("a price over the limit is refused and one that goes up is told once", () => {
  const free = new Prices();
  free.note("a", 100_000n);
  assert.equal(free.accept("a", 100_000n), undefined);
  assert.match(free.accept("a", 200_000n)!, /from 0.01 USDC to 0.02 USDC per block. Use --max-price/);
  assert.equal(free.accept("a", 200_000n), undefined, "only the first time");
  assert.equal(free.accept("a", 100_000n), undefined, "a lower price is not a warning");

  const limited = new Prices(150_000n);
  limited.note("a", 100_000n);
  assert.match(limited.accept("a", 150_000n)!, /went up/);
  assert.throws(() => limited.accept("a", 150_001n), (error) => error instanceof ChatError && error.status === 402);
});

test("only the id that the console gives can name the account of a project", () => {
  for (const id of ["../account", "my-agent", "998789954B624A32"]) {
    const { status, stderr, stdout } = spawnSync(process.execPath, [new URL("./index.ts", import.meta.url).pathname, "--project", id], { encoding: "utf8", timeout: 20_000 });
    assert.notEqual(status, 0);
    assert.match(stderr + stdout, /--project has to be the id/);
  }
});

const translate = {
  id: "m2m100", fields: [
    { name: "text", label: "Text", example: "Hi", max: 10 },
    { name: "to", label: "To", example: "spanish", max: 20, options: ["spanish", "french"] },
  ],
};

test("a call takes the fields of its service and nothing else", () => {
  assert.deepEqual(readCall({ to: "french", text: "Hello" }, translate), { text: "Hello", to: "french" });
  for (const [body, reason] of [
    [[], /JSON object/],
    [{ text: "Hello" }, /"to" is missing/],
    [{ text: 1, to: "french" }, /"text" is missing/],
    [{ text: "Hello", to: "klingon" }, /one of: spanish, french/],
    [{ text: "Hello, world", to: "french" }, /up to 10/],
    [{ text: "Hello", to: "french", tone: "calm" }, /does not take "tone"/],
  ] as const) assert.throws(() => readCall(body, translate), (error: ChatError) => error.status === 400 && reason.test(error.message));
});

test("the app gets the bytes that the service sent", () => {
  assert.equal(bytesOf({ type: "text/plain", body: "Hola ñ" }).toString("utf8"), "Hola ñ");
  assert.deepEqual([...bytesOf({ type: "image/jpeg", body: "/9j/" })], [0xff, 0xd8, 0xff]);
});
