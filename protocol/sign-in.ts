import { Account, BASE_FEE, Keypair, Operation, StrKey, Transaction, TransactionBuilder } from "@stellar/stellar-sdk";

/**
 * Signing this transaction proves who has an account. It can never be sent: no account
 * on Stellar is at sequence number -1, so the network refuses number 0. SEP-10 does the same.
 */
const PURPOSE = "QuarkPay projects";
const VALID = "sign in";
const SECONDS = 300;
/** The clock of a computer can be a bit ahead of the one of the server. */
const SKEW = 60;

export const signInFor = (address: string, passphrase: string, now = Date.now()): string =>
  new TransactionBuilder(new Account(address, "-1"), {
    fee: BASE_FEE, networkPassphrase: passphrase, timebounds: { minTime: 0, maxTime: Math.floor(now / 1_000) + SECONDS },
  }).addOperation(Operation.manageData({ name: PURPOSE, value: VALID })).build().toXDR();

/** The address that signed it, or undefined when it does not prove anything. */
export function signedInBy(text: string, passphrase: string, now = Date.now()): string | undefined {
  try {
    const transaction = TransactionBuilder.fromXDR(text, passphrase);
    if (!(transaction instanceof Transaction) || !StrKey.isValidEd25519PublicKey(transaction.source)) return undefined;
    const [operation, ...more] = transaction.operations;
    if (transaction.sequence !== "0" || more.length || operation?.type !== "manageData" || operation.source) return undefined;
    if (operation.name !== PURPOSE || new TextDecoder().decode(operation.value) !== VALID) return undefined;
    const left = Number(transaction.timeBounds?.maxTime) - now / 1_000;
    if (!(left > 0 && left <= SECONDS + SKEW)) return undefined;
    const key = Keypair.fromPublicKey(transaction.source);
    return transaction.signatures.some(({ signature }) => key.verify(transaction.hash(), signature.value)) ? transaction.source : undefined;
  } catch {
    return undefined;
  }
}
