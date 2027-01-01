import { Address, Contract, nativeToScVal, Operation, type xdr } from "@stellar/stellar-sdk";

/** What a payout contract is created with. It never changes after that. */
export interface PayoutTerms {
  /** Who gets the money of every claim. */
  owner: string;
  channel: string;
  token: string;
  fee_to: string;
  /** Hundredths of a percent. */
  fee_bps: number;
}

/** What QuarkPay keeps of every sale of somebody else's service: 2%. */
export const FEE_BPS = 200;

const termsArg = (terms: PayoutTerms): xdr.ScVal => nativeToScVal(terms, {
  type: {
    owner: ["symbol", "address"],
    channel: ["symbol", "address"],
    token: ["symbol", "address"],
    fee_to: ["symbol", "address"],
    fee_bps: ["symbol", "u32"],
  },
});

/** Creates the payout contract of a provider. The provider signs it, so nobody else holds a key to it. */
export const createPayout = (wasmHash: Uint8Array, terms: PayoutTerms): xdr.Operation =>
  Operation.createCustomContract({
    address: Address.fromString(terms.owner),
    wasmHash,
    constructorArgs: [termsArg(terms)],
    salt: crypto.getRandomValues(new Uint8Array(32)),
  });

export const payoutTerms = (payout: string): xdr.Operation => new Contract(payout).call("terms");

export const sameTerms = (a: PayoutTerms, b: PayoutTerms): boolean =>
  a.owner === b.owner && a.channel === b.channel && a.token === b.token && a.fee_to === b.fee_to && a.fee_bps === b.fee_bps;
