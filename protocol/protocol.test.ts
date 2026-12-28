import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { test } from "node:test";
import { Keypair, Networks, verify } from "@stellar/stellar-sdk";
import { anchorOf, keyOf, newLastKey } from "./keychain.ts";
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

test("a voucher only verifies for its own channel, blocks and network", () => {
  const session = Keypair.random();
  const signature = signVoucher(session, Networks.TESTNET, CONTRACT, channel(7), 2);
  const valid = (passphrase: string, id: Uint8Array, blocks: number) =>
    verify(voucherMessage(passphrase, CONTRACT, id, blocks), signature, session.rawPublicKey());
  assert.equal(valid(Networks.TESTNET, channel(7), 2), true);
  assert.equal(valid(Networks.TESTNET, channel(8), 2), false);
  assert.equal(valid(Networks.TESTNET, channel(7), 3), false);
  assert.equal(valid(Networks.PUBLIC, channel(7), 2), false);
});
