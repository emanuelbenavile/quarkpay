import { Address, hash, type Keypair } from "@stellar/stellar-sdk";
import { concat, uint32 } from "./bytes.ts";

const TAG = new TextEncoder().encode("quarkpay/voucher/v1");

/** The same bytes as `voucher_message` in the contract. */
export function voucherMessage(
  networkPassphrase: string,
  contractId: string,
  channelId: Uint8Array,
  blocks: number,
): Uint8Array {
  const network = hash(new TextEncoder().encode(networkPassphrase));
  const contract = Address.fromString(contractId).toScVal().toXDR();
  return concat(TAG, network, contract, channelId, uint32(blocks));
}

/** Signs "I pay for the first `blocks` blocks of this channel". */
export function signVoucher(
  sessionKey: Keypair,
  networkPassphrase: string,
  contractId: string,
  channelId: Uint8Array,
  blocks: number,
): Uint8Array {
  return sessionKey.sign(voucherMessage(networkPassphrase, contractId, channelId, blocks));
}
