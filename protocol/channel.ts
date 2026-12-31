import { Contract, hash, nativeToScVal, type xdr } from "@stellar/stellar-sdk";

// The calls are encoded by hand instead of reading the contract's interface
// from the network, so a server can build them with very little CPU.

export interface Terms {
  buyer: string;
  provider: string;
  token: string;
  session_key: Uint8Array;
  anchor: Uint8Array;
  price_per_block: bigint;
  max_blocks: number;
  /** Unix time in seconds. */
  deadline: bigint;
}

/** What `get` returns once decoded with `scValToNative`. */
export interface Channel {
  terms: Terms;
  last_key: Uint8Array;
  claimed_blocks: number;
}

export interface Claim {
  /** 32 bytes, as `open` returns them. */
  id: Uint8Array;
  blocks: number;
  signature: Uint8Array;
  key: Uint8Array;
}

/** The numbers in `Error(Contract, #n)`. */
export const ContractError = {
  ChannelNotFound: 1,
  InvalidPrice: 2,
  InvalidBlocks: 3,
  InvalidDeadline: 4,
  DepositOverflow: 5,
  NothingToClaim: 6,
  OverCap: 7,
  Expired: 8,
  NotExpired: 9,
  WrongKey: 10,
  ChannelExists: 11,
} as const;

const u32 = (value: number) => nativeToScVal(value, { type: "u32" });
const bytes = (value: Uint8Array) => nativeToScVal(value, { type: "bytes" });

function termsArg(terms: Terms): xdr.ScVal {
  return nativeToScVal(terms, {
    type: {
      buyer: ["symbol", "address"],
      provider: ["symbol", "address"],
      token: ["symbol", "address"],
      session_key: ["symbol", "bytes"],
      anchor: ["symbol", "bytes"],
      price_per_block: ["symbol", "i128"],
      max_blocks: ["symbol", "u32"],
      deadline: ["symbol", "u64"],
    },
  });
}

/** The id that `open` gives a channel with these terms, known before it is sent. */
export const channelId = (terms: Terms): Uint8Array => new Uint8Array(hash(termsArg(terms).toXDR()));

export function claimArgs(claim: Claim): xdr.ScVal[] {
  return [bytes(claim.id), u32(claim.blocks), bytes(claim.signature), bytes(claim.key)];
}

export const calls = {
  open: (contractId: string, terms: Terms): xdr.Operation =>
    new Contract(contractId).call("open", termsArg(terms)),
  claim: (contractId: string, claim: Claim): xdr.Operation =>
    new Contract(contractId).call("claim", ...claimArgs(claim)),
  recover: (contractId: string, id: Uint8Array): xdr.Operation =>
    new Contract(contractId).call("recover", bytes(id)),
  get: (contractId: string, id: Uint8Array): xdr.Operation =>
    new Contract(contractId).call("get", bytes(id)),
  voucherMessage: (contractId: string, id: Uint8Array, blocks: number): xdr.Operation =>
    new Contract(contractId).call("voucher_message", bytes(id), u32(blocks)),
};
