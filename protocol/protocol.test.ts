import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { test } from "node:test";
import { Keypair, Networks, verify } from "@stellar/stellar-sdk";
import { openBlock, sealBlock } from "./block.ts";
import { channelId } from "./channel.ts";
import { forgeries, oddButPaid } from "./forge.ts";
import { fromHex, toHex } from "./hex.ts";
import { anchorOf, keyOf, newLastKey } from "./keychain.ts";
import { contentHash, questionMessage, signQuestion } from "./question.ts";
import { contractAccepts } from "./signature.ts";
import { signVoucher, voucherMessage } from "./voucher.ts";

const CONTRACT = "CCDLDOG35XVFCRT7VRJ5FXYG54U7MZSZ42Z3YTGZS3KUAP67RMEZL3NC";
const channel = (byte: number) => new Uint8Array(32).fill(byte);
const sha256 = (value: Uint8Array) => new Uint8Array(createHash("sha256").update(value).digest());

test("each key hashes to the one before it, down to the anchor", () => {
  const last = newLastKey();
  assert.deepEqual(keyOf(last, 3, 3), last);
  assert.deepEqual(sha256(keyOf(last, 3, 3)), keyOf(last, 3, 2));
  assert.deepEqual(sha256(keyOf(last, 3, 2)), keyOf(last, 3, 1));
  assert.deepEqual(sha256(keyOf(last, 3, 1)), anchorOf(last, 3));
});

test("there is no key outside the channel", () => {
  for (const block of [0, 4, 1.5]) assert.throws(() => keyOf(newLastKey(), 3, block), RangeError);
});

test("the voucher bytes are the ones the contract on testnet returned", () => {
  // stellar contract invoke ... -- voucher_message --id 0707...07 --blocks 2
  const fromContract =
    "717561726b7061792f766f75636865722f7631cee0302d59844d32bdca915c8203dd44b33fbb7edc19051ea37abedf28ecd472" +
    "000000120000000186b1b8dbedea51467fac53d2df06ef29f66659e6b3bc4cd996d5403fdf8b0995" +
    "070707070707070707070707070707070707070707070707070707070707070700000002";
  const local = voucherMessage(Networks.TESTNET, CONTRACT, channel(7), 2);
  assert.equal(Buffer.from(local).toString("hex"), fromContract);
});

test("a voucher only verifies for its own channel, blocks and network", async () => {
  const session = Keypair.random();
  const signature = signVoucher(session, Networks.TESTNET, CONTRACT, channel(7), 2);
  const valid = (passphrase: string, id: Uint8Array, blocks: number) =>
    contractAccepts(voucherMessage(passphrase, CONTRACT, id, blocks), signature, session.rawPublicKey());
  assert.equal(await valid(Networks.TESTNET, channel(7), 2), true);
  assert.equal(await valid(Networks.TESTNET, channel(8), 2), false);
  assert.equal(await valid(Networks.TESTNET, channel(7), 3), false);
  assert.equal(await valid(Networks.PUBLIC, channel(7), 2), false);
});

test("a signature counts only when the contract would pay it", async () => {
  // The expected answers are the ones of `ed25519_verify` in the Soroban host.
  const message = voucherMessage(Networks.TESTNET, CONTRACT, channel(7), 2);
  for (const [cases, paid] of [[forgeries, false], [oddButPaid, true]] as const) {
    for (const [name, forge] of Object.entries(cases)) {
      const { key, signature } = forge(message);
      assert.equal(await contractAccepts(message, signature, key), paid, name);
    }
  }
});

test("a broken signature or key is refused without throwing", async () => {
  const session = Keypair.random();
  const message = voucherMessage(Networks.TESTNET, CONTRACT, channel(7), 2);
  const signature = session.sign(message);
  const key = session.rawPublicKey();
  assert.equal(await contractAccepts(message, signature, key), true);
  assert.equal(await contractAccepts(message, signature.slice(1), key), false);
  assert.equal(await contractAccepts(message, signature, key.slice(1)), false);
  assert.equal(await contractAccepts(message, new Uint8Array(64).fill(255), key), false);
  const notAPoint = new Uint8Array(32).fill(2, 0, 1);
  assert.equal(await contractAccepts(message, signature, notAPoint), false);
});

test("a block only opens with its own key, and only if nothing changed", async () => {
  const last = newLastKey();
  const anchor = anchorOf(last, 3);
  const sealed = await sealBlock(keyOf(last, 3, 2), anchor, 2, "pay per token ✓");
  assert.equal(await openBlock(keyOf(last, 3, 2), anchor, 2, sealed), "pay per token ✓");

  // What the buyer has before paying: the anchor and the key of block 1.
  await assert.rejects(openBlock(anchor, anchor, 2, sealed));
  await assert.rejects(openBlock(keyOf(last, 3, 1), anchor, 2, sealed));
  await assert.rejects(openBlock(keyOf(last, 3, 2), anchor, 1, sealed));
  await assert.rejects(openBlock(keyOf(last, 3, 2), channel(7), 2, sealed));
  await assert.rejects(openBlock(keyOf(last, 3, 2), anchor, 2, sealed.with(20, sealed[20]! ^ 1)));
});

test("the key of the previous block is not the secret that locks this one", async () => {
  const last = newLastKey();
  const anchor = anchorOf(last, 2);
  const sealed = await sealBlock(keyOf(last, 2, 2), anchor, 2, "secret");
  const previous = await crypto.subtle.importKey("raw", keyOf(last, 2, 1).slice(), "AES-GCM", false, ["decrypt"]);
  await assert.rejects(crypto.subtle.decrypt({ name: "AES-GCM", iv: sealed.slice(0, 12) }, previous, sealed.slice(12)));
});

test("a question is signed with everything that identifies it", () => {
  const content = contentHash("a", [{ role: "user", content: "hi" }], 0);
  const question = { number: 2, first: 9, blocks: 8, content };
  const session = Keypair.random();
  const signature = signQuestion(session, Networks.TESTNET, CONTRACT, channel(1), question);
  const accepts = (message: Uint8Array) => verify(message, signature, session.rawPublicKey());
  const message = (changes = {}, id = channel(1), network: string = Networks.TESTNET) =>
    questionMessage(network, CONTRACT, id, { ...question, ...changes });

  assert.ok(accepts(message()));
  for (const changes of [{ number: 3 }, { first: 10 }, { blocks: 9 }, { content: channel(0) }]) {
    assert.ok(!accepts(message(changes)), JSON.stringify(Object.keys(changes)));
  }
  assert.ok(!accepts(message({}, channel(2))));
  assert.ok(!accepts(message({}, channel(1), Networks.PUBLIC)));
  for (const blocks of [2, 8, 9]) {
    assert.ok(!accepts(voucherMessage(Networks.TESTNET, CONTRACT, channel(1), blocks)), "it is not a voucher");
  }
});

test("the hash of a question changes with its model, text, role and temperature", () => {
  const hashes = [
    contentHash("a", [{ role: "user", content: "hi" }], 0),
    contentHash("b", [{ role: "user", content: "hi" }], 0),
    contentHash("a", [{ role: "user", content: "ho" }], 0),
    contentHash("a", [{ role: "system", content: "hi" }], 0),
    contentHash("a", [{ role: "user", content: "hi" }], 1),
  ].map((hash) => Buffer.from(hash).toString("hex"));
  assert.equal(new Set(hashes).size, hashes.length);
});

test("a channel id is the one that the contract gave on testnet", () => {
  assert.equal(toHex(channelId({
    buyer: "GCMIG5TNCS2ZN5FL5OVVV5PMECAWDZG5AE2LSRNZ5FY4LSEJ623O3LXG",
    provider: "GDNNW2PZPD6TTUBCP4MRFITILCYXVWKTTWBLZRSFZKG4VSIHVY346666",
    token: "CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA",
    session_key: fromHex("aee1bbdd2a160062118bb55bb3348d9366583f69ea4572b67286d9c87498bcdf", 32)!,
    anchor: fromHex("c4f5006ac62fef188eda7d709ae7d04367b29e01f8eab1381b369493d55b03a8", 32)!,
    price_per_block: 50_000n,
    max_blocks: 40,
    deadline: 1_798_757_035n,
  })), "14c24d252bde3e91e1afe8eb8522a0d95124f0e8ed6339aef73bf70e9d65ecc3");
});
