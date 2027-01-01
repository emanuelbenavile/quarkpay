import assert from "node:assert/strict";
import { test } from "node:test";
import { Account, Keypair, Networks, Operation, TransactionBuilder } from "@stellar/stellar-sdk";
import { signInFor } from "../protocol/sign-in.ts";
import { PASSPHRASE, World } from "./simulated.ts";

const DAY = 24 * 60 * 60 * 1_000;

function signed(keys: Keypair, text = signInFor(keys.publicKey(), PASSPHRASE), passphrase: string = PASSPHRASE): string {
  const transaction = TransactionBuilder.fromXDR(text, passphrase);
  transaction.sign(keys);
  return transaction.toXDR();
}

const signIn = (world: World, transaction: unknown) =>
  world.fetch("/sessions", { method: "POST", body: JSON.stringify({ transaction }) });

async function visitor(world: World, keys = Keypair.random()) {
  const { token } = (await (await signIn(world, signed(keys))).json()) as { token: string };
  return async (method: string, path: string, body?: unknown, used = token) => {
    const response = await world.fetch(path, {
      method, headers: { authorization: `Bearer ${used}` }, ...(body !== undefined && { body: JSON.stringify(body) }),
    });
    return { status: response.status, body: (await response.json()) as any, token };
  };
}

async function plan(world: World, changes = {}) {
  const [model] = (await world.provider()).models;
  return { name: "my-agent", way: "javascript", model: model!.id, cap: "0.5", ...changes };
}

test("only a fresh signature of the account itself signs in", async () => {
  const world = new World();
  const keys = Keypair.random();
  const address = keys.publicKey();
  const statusOf = async (transaction: unknown) => (await signIn(world, transaction)).status;
  const other = (change: (builder: TransactionBuilder) => TransactionBuilder, sequence = "-1") => change(
    new TransactionBuilder(new Account(address, sequence), { fee: "100", networkPassphrase: PASSPHRASE }),
  ).build().toXDR();
  const purpose = Operation.manageData({ name: "QuarkPay projects", value: "sign in" });

  const old = signed(keys);
  assert.equal(await statusOf(old), 201);
  assert.equal(await statusOf(signInFor(address, PASSPHRASE)), 401, "without a signature");
  assert.equal(await statusOf(signed(Keypair.random(), signInFor(address, PASSPHRASE))), 401, "signed by another account");
  assert.equal(await statusOf(signed(keys, signInFor(address, Networks.PUBLIC), Networks.PUBLIC)), 401, "for another network");
  assert.equal(await statusOf(signed(keys, other((one) => one.addOperation(purpose).setTimeout(60), "5"))), 401, "one that could be sent");
  assert.equal(await statusOf(signed(keys, other((one) => one.addOperation(purpose).setTimeout(0)))), 401, "one that never expires");
  assert.equal(await statusOf(signed(keys, other((one) => one.addOperation(Operation.bumpSequence({ bumpTo: "1" })).setTimeout(60)))), 401, "for something else");
  for (const nothing of [undefined, 7, "", "AAAA"]) assert.equal(await statusOf(nothing), 401);
  world.pass(6 * 60 * 1_000);
  assert.equal(await statusOf(old), 401, "an old one");
});

test("a project keeps what was chosen and the accounts that pay for it", async () => {
  const world = new World();
  const call = await visitor(world);
  const made = await call("POST", "/projects", await plan(world, { name: "  my   agent " }));
  assert.equal(made.status, 201);
  assert.deepEqual([made.body.name, made.body.cap, made.body.accounts], ["my agent", "0.5", []]);

  const [one, two] = [Keypair.random().publicKey(), Keypair.random().publicKey()];
  for (const account of [one, two, one]) assert.equal((await call("POST", `/projects/${made.body.id}/accounts`, { account })).status, 200);
  assert.equal((await call("POST", `/projects/${made.body.id}/accounts`, { account: "GABC" })).status, 400);
  world.restart();
  assert.deepEqual((await call("GET", "/projects")).body.projects, [{ ...made.body, accounts: [two, one] }]);

  const changed = await call("PUT", `/projects/${made.body.id}`, await plan(world, { name: "other", cap: "1" }));
  assert.deepEqual(changed.body, { ...made.body, name: "other", cap: "1", accounts: [two, one] });
  assert.equal((await call("PUT", `/projects/${made.body.id}`, await plan(world, { cap: "0" }))).status, 400);

  assert.equal((await call("DELETE", `/projects/${made.body.id}`)).status, 200);
  assert.deepEqual((await call("GET", "/projects")).body.projects, []);
  assert.equal((await call("DELETE", `/projects/${made.body.id}`)).status, 404);
});

test("nobody reaches the projects of another account", async () => {
  const world = new World();
  const mine = await visitor(world);
  const { body: { id }, token } = await mine("POST", "/projects", await plan(world));
  const theirs = await visitor(world);
  assert.deepEqual((await theirs("GET", "/projects")).body.projects, []);
  assert.equal((await theirs("POST", `/projects/${id}/accounts`, { account: Keypair.random().publicKey() })).status, 404);
  assert.equal((await theirs("PUT", `/projects/${id}`, await plan(world, { name: "taken" }))).status, 404);
  assert.equal((await theirs("DELETE", `/projects/${id}`)).status, 404);

  const [address, expires, proof] = token.split(".");
  const stranger = Keypair.random().publicKey();
  const forged = ["", `${stranger}.${expires}.${proof}`, `${address}.${Number(expires) + 1}.${proof}`, `${address}.${expires}.${"0".repeat(64)}`];
  for (const used of forged) assert.equal((await mine("GET", "/projects", undefined, used)).status, 401);
  assert.equal((await mine("GET", "/projects")).body.projects.length, 1);
  world.pass(31 * DAY);
  assert.equal((await mine("GET", "/projects")).status, 401, "a session that ended");
});

test("a project that makes no sense is refused, and there is a limit", async () => {
  const world = new World();
  const call = await visitor(world);
  const wrong = [{ name: " " }, { name: "a".repeat(41) }, { name: 7 }, { way: "cobol" }, { model: "gpt-4o" }, { cap: "0" }, { cap: "0.0" }, { cap: "1; rm" }, { cap: 1 }];
  for (const changes of wrong) assert.equal((await call("POST", "/projects", await plan(world, changes))).status, 400, JSON.stringify(changes));
  for (let made = 0; made < 20; made++) assert.equal((await call("POST", "/projects", await plan(world))).status, 201);
  assert.equal((await call("POST", "/projects", await plan(world))).status, 409);
});
