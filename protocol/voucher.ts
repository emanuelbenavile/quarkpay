import { Address, hash, type Keypair } from "@stellar/stellar-sdk";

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
  const count = new DataView(new ArrayBuffer(4));
  count.setUint32(0, blocks);
  return concat(TAG, network, contract, channelId, new Uint8Array(count.buffer));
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

function concat(...parts: Uint8Array[]): Uint8Array {
  const result = new Uint8Array(parts.reduce((size, part) => size + part.length, 0));
  let offset = 0;
  for (const part of parts) {
    result.set(part, offset);
    offset += part.length;
  }
  return result;
}
