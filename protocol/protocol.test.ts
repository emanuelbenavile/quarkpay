import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { test } from "node:test";
import { Keypair, Networks, verify } from "@stellar/stellar-sdk";
import { anchorOf, keyOf, newLastKey } from "./keychain.ts";
import { signVoucher, voucherMessage } from "./voucher.ts";

const CONTRACT = "CD777B3XHTAO7BJ5LYIZQAQO66T246622YCBIK535ZRTWN4URK2IAFLK";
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
  // stellar contract invoke ... -- voucher_message --id 7 --blocks 2
  const fromContract =
    "717561726b7061792f766f75636865722f7631cee0302d59844d32bdca915c8203dd44b33fbb7edc19051ea37abedf28ecd472" +
    "0000001200000001ffff87773cc0ef853d5e1198020ef7a7ae7bdad604142bbbee633b37948ab480" +
    "000000000000000700000002";
  const local = voucherMessage(Networks.TESTNET, CONTRACT, 7n, 2);
  assert.equal(Buffer.from(local).toString("hex"), fromContract);
});

test("a voucher only verifies for its own channel, blocks and network", () => {
  const session = Keypair.random();
  const signature = signVoucher(session, Networks.TESTNET, CONTRACT, 7n, 2);
  const valid = (passphrase: string, id: bigint, blocks: number) =>
    verify(voucherMessage(passphrase, CONTRACT, id, blocks), signature, session.rawPublicKey());
  assert.equal(valid(Networks.TESTNET, 7n, 2), true);
  assert.equal(valid(Networks.TESTNET, 8n, 2), false);
  assert.equal(valid(Networks.TESTNET, 7n, 3), false);
  assert.equal(valid(Networks.PUBLIC, 7n, 2), false);
});
