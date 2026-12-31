import { hash, scValToNative, TransactionBuilder } from "@stellar/stellar-sdk";
import deployment from "../../deployments/testnet.json" with { type: "json" };
import { calls, type Channel, ContractError, type Terms } from "../../protocol/channel.ts";
import { fromHex, toHex } from "../../protocol/hex.ts";
import { hashTimes } from "../../protocol/keychain.ts";
import { contractAccepts } from "../../protocol/signature.ts";
import { voucherMessage } from "../../protocol/voucher.ts";
import { getJson } from "./data.ts";
import { Rejected } from "./errors.ts";
import { PASSPHRASE, read } from "./network.ts";

// The server that got paid also writes the record of the payment, so nothing here
// trusts it: the contract comes from this repository and the terms from Stellar.

/** What `GET /payments/<channel>` returns. Bytes are in hex. */
export interface PaymentRecord {
  channel: string;
  provider: string;
  model: string;
  price_per_block: string;
  max_blocks: number;
  deposit: string;
  anchor: string;
  deadline: number;
  blocks: { block: number; signature: string; key: string }[];
}

const HORIZON = "https://horizon-testnet.stellar.org";
/** Reading needs a source account, but it does not have to exist. */
const NOBODY = "GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF";

/**
 * What the buyer agreed to when the channel was opened. The contract deletes a
 * channel when the rest is recovered, and then `openTx` still has its terms.
 */
export async function termsOf(channel: string, openTx?: string): Promise<Terms> {
  try {
    return ((await read(NOBODY, calls.get(deployment.contract, fromHex(channel, 32)!))) as Channel).terms;
  } catch (error) {
    if (!(error instanceof Rejected && error.code === ContractError.ChannelNotFound && openTx)) throw error;
  }
  const { envelope_xdr } = await getJson<{ envelope_xdr: string }>(`${HORIZON}/transactions/${openTx}`);
  return termsIn(envelope_xdr, channel);
}

/** The id of a channel is the hash of its terms, so other terms cannot pass for these. */
export function termsIn(envelope: string, channel: string): Terms {
  const transaction = TransactionBuilder.fromXDR(envelope, PASSPHRASE);
  const { operations } = "innerTransaction" in transaction ? transaction.innerTransaction : transaction;
  for (const operation of operations) {
    if (operation.type !== "invokeHostFunction" || operation.func.type !== "hostFunctionTypeInvokeContract") continue;
    const terms = operation.func.invokeContract.args[0];
    if (terms && toHex(hash(terms.toXDR())) === channel) return scValToNative(terms) as Terms;
  }
  throw new Error("That transaction did not open this channel");
}

export interface Checked {
  /** One per block: hashed as many times as its number, the key gives the anchor. */
  keys: boolean[];
  /** One per block: the contract would accept the signature. */
  signatures: boolean[];
  /** The price and the size are the ones in the contract. */
  terms: boolean;
}

export async function checkPayment(record: PaymentRecord, terms: Terms, channel: string): Promise<Checked> {
  const anchor = toHex(terms.anchor);
  const id = fromHex(channel, 32)!;
  return {
    keys: record.blocks.map(({ block, key }) => {
      const bytes = fromHex(key, 32);
      return bytes !== undefined && block >= 1 && block <= terms.max_blocks && toHex(hashTimes(bytes, block)) === anchor;
    }),
    signatures: await Promise.all(record.blocks.map(async ({ block, signature }) => {
      const bytes = fromHex(signature, 64);
      return bytes !== undefined && contractAccepts(voucherMessage(PASSPHRASE, deployment.contract, id, block), bytes, terms.session_key);
    })),
    terms: BigInt(record.price_per_block) === terms.price_per_block && record.max_blocks === terms.max_blocks
      && record.provider === terms.provider && record.anchor === anchor,
  };
}
