// An app that loses the connection and asks again pays once.
import assert from "node:assert/strict";
import { beforeEach, mock, test } from "node:test";
import { Answer, Answers, COMES_BACK_MS, KEPT_MS } from "./answers.ts";
import { ChatError } from "./chat.ts";

const settle = async () => { for (let turn = 0; turn < 20; turn++) await new Promise((done) => setImmediate(done)); };
beforeEach(() => {
  mock.timers.reset();
  mock.timers.enable({ apis: ["setTimeout"] });
});

/** Buys `blocks` blocks, each one only when an app wants it. */
function buying(blocks: number) {
  const answer = new Answer({});
  let paid = 0;
  const text = async function* () {
    for (let block = 1; block <= blocks; block++) {
      await answer.wanted();
      if (answer.left.aborted) return;
      paid++;
      yield `[${block}]`;
      await settle();
    }
  };
  return { answer, bought: answer.keep(text()).then(() => paid > 0), paid: () => paid };
}

/** An app that reads until the end, or until its connection is cut after `cutAfter` blocks. */
async function app(answer: Answer<object>, cutAfter = Infinity, comesBack = true): Promise<string> {
  const connection = new AbortController();
  let text = "";
  let blocks = 0;
  for await (const part of answer.follow(connection.signal, () => comesBack)) {
    text += part;
    if (++blocks === cutAfter) connection.abort();
  }
  return text;
}

test("after a cut the app gets the same answer from its start, and each block is paid once", async () => {
  const { answer, paid } = buying(4);
  assert.equal(await app(answer, 2), "[1][2]");
  assert.equal(await app(answer), "[1][2][3][4]");
  assert.equal(paid(), 4);
});

test("nothing is paid while nobody is reading", async () => {
  const { answer, paid } = buying(6);
  await app(answer, 1);
  await settle();
  const before = paid();
  assert.ok(before <= 2, "at most the block that was on its way");
  mock.timers.tick(COMES_BACK_MS - 1);
  await settle();
  assert.equal(paid(), before);
  assert.equal(answer.left.aborted, false);
});

test("an app that does not come back ends the answer", async () => {
  const { answer, bought, paid } = buying(6);
  await app(answer, 1);
  mock.timers.tick(COMES_BACK_MS);
  assert.equal(await bought, true);
  assert.ok(paid() <= 2);
});

test("an app that will not come back ends it at once", async () => {
  const { answer, bought } = buying(6);
  await app(answer, 1, false);
  mock.timers.tick(0);
  await bought;
  assert.equal(answer.left.aborted, true);
});

test("two apps can read the same answer, and one can leave", async () => {
  const { answer, paid } = buying(3);
  assert.deepEqual(await Promise.all([app(answer), app(answer, 1, false)]), ["[1][2][3]", "[1]"]);
  assert.equal(paid(), 3);
});

test("an error is told again and not tried again", async () => {
  const answer = new Answer({});
  let tries = 0;
  await answer.keep((async function* () { tries++; yield "[1]"; throw new Error("no key"); })());
  await assert.rejects(app(answer), /no key/);
  await assert.rejects(app(answer), /no key/);
  assert.equal(tries, 1);
});

const paid = Promise.resolve(true);

test("a request has its answer by its key, and another request cannot use that key", () => {
  const answers = new Answers<object>();
  const answer = new Answer({});
  answers.add("a", "key", answer, paid);
  assert.equal(answers.find("a", "key", false), answer);
  assert.equal(answers.find("a", "other", true), undefined);
  assert.equal(answers.find("a", undefined, true), undefined);
  assert.throws(() => answers.find("b", "key", true), (error) => error instanceof ChatError && error.status === 422);
});

test("without a key only a repeated request gets an answer that exists", () => {
  const answers = new Answers<object>();
  const answer = new Answer({});
  answers.add("a", undefined, answer, paid);
  assert.equal(answers.find("a", undefined, false), undefined, "the same question asked twice is two questions");
  assert.equal(answers.find("a", undefined, true), answer);
  assert.equal(answers.find("b", undefined, true), undefined);
});

test("of two equal requests, the one that lost its app is the one that comes back", () => {
  const answers = new Answers<object>();
  const lost = new Answer({});
  const read = new Answer({});
  answers.add("a", undefined, lost, paid);
  answers.add("a", undefined, read, paid);
  void read.follow(new AbortController().signal, () => true).next();
  assert.equal(answers.find("a", undefined, true), lost);
});

test("an answer is kept for a while, and not at all if nothing was paid", async () => {
  const answers = new Answers<object>();
  answers.add("a", "paid", new Answer({}), paid);
  answers.add("a", "free", new Answer({}), Promise.resolve(false));
  await settle();
  assert.equal(answers.find("a", "free", false), undefined);
  assert.ok(answers.find("a", "paid", false));
  mock.timers.tick(KEPT_MS);
  assert.equal(answers.find("a", "paid", false), undefined);
});
