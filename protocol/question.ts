import { Address, hash, type Keypair } from "@stellar/stellar-sdk";
import { concat, uint32 } from "./bytes.ts";

const TAG = new TextEncoder().encode("quarkpay/question/v1");

/** One question in a channel. The blocks of its answer start at `first`. */
export interface Question {
  /** Goes up with every question of the channel, so an old one cannot be sent again. */
  number: number;
  first: number;
  /** Most blocks the answer can have. */
  blocks: number;
  /** What `contentHash` returns. */
  content: Uint8Array;
}

/** Ties the signature to the text without having to keep the text. */
export function contentHash(model: string, messages: { role: string; content: string }[], temperature: number): Uint8Array {
  const content = JSON.stringify([model, messages.map(({ role, content }) => [role, content]), temperature]);
  return hash(new TextEncoder().encode(content));
}

/** Starts with another tag than a voucher, so neither signature is good for the other. */
export function questionMessage(
  networkPassphrase: string,
  contractId: string,
  channelId: Uint8Array,
  { number, first, blocks, content }: Question,
): Uint8Array {
  const network = hash(new TextEncoder().encode(networkPassphrase));
  const contract = Address.fromString(contractId).toScVal().toXDR();
  return concat(TAG, network, contract, channelId, uint32(number), uint32(first), uint32(blocks), content);
}

/** Signs "the owner of this channel asks this". The channel and its anchor are public, the key is not. */
export function signQuestion(
  sessionKey: Keypair,
  networkPassphrase: string,
  contractId: string,
  channelId: Uint8Array,
  question: Question,
): Uint8Array {
  return sessionKey.sign(questionMessage(networkPassphrase, contractId, channelId, question));
}
