import { chmodSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { Keypair } from "@stellar/stellar-sdk";
import { ContractError } from "../protocol/channel.ts";
import { recover } from "../web/src/buyer.ts";
import { Rejected } from "../web/src/errors.ts";
import { exists, fund, getUsdc, usdcOf, type Wallet, walletOf } from "../web/src/network.ts";

/** A deposit that still has money to bring back. `deadline` is in Unix seconds. */
interface Deposit { channel: string; contract: string; deadline: number }

/** Ignored by git. The key only holds test money, and only this user can read it. */
const FILE = join(import.meta.dirname, "..", ".quarkpay", "account.json");

interface Saved { secret: string; deposits: Deposit[] }

const read = () => JSON.parse(readFileSync(FILE, "utf8")) as Saved;

/** Written to another file first, so stopping the program halfway does not lose the key. */
function save(saved: Saved): Saved {
  mkdirSync(dirname(FILE), { recursive: true, mode: 0o700 });
  const next = `${FILE}.next`;
  writeFileSync(next, JSON.stringify(saved, null, 2), { mode: 0o600 });
  chmodSync(next, 0o600);
  renameSync(next, FILE);
  return saved;
}

/** The buyer's testnet account and its deposits, kept between runs. */
export class Account {
  readonly wallet: Wallet;
  readonly #secret: string;
  /** One purchase at a time checks the balance, so two do not count the same money. */
  #turn: Promise<unknown> = Promise.resolve();

  private constructor(secret: string) {
    this.#secret = secret;
    this.wallet = walletOf(Keypair.fromSecret(secret));
  }

  static open(): Account {
    try {
      return new Account(read().secret);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
      const { secret } = save({ secret: Keypair.random().secret(), deposits: [] });
      return new Account(secret);
    }
  }

  /** From the file every time: another run of this program may have changed it. */
  get #deposits(): Deposit[] {
    return read().deposits;
  }

  set #deposits(deposits: Deposit[]) {
    save({ secret: this.#secret, deposits });
  }

  /** Gets test money when there is less than `units` of USDC. */
  ready(units: bigint): Promise<void> {
    const turn = this.#turn.then(async () => {
      const { address } = this.wallet;
      let balance = await usdcOf(address);
      if (balance === undefined && !(await exists(address))) await fund(address);
      while (balance === undefined || balance < units) {
        await getUsdc(this.wallet);
        balance = await usdcOf(address);
      }
    });
    this.#turn = turn.catch(() => undefined);
    return turn;
  }

  /** Brings back what was not used of the deposits left by earlier runs. */
  resume(said: (text: string) => void): void {
    for (const deposit of this.#deposits) this.#bringBack(deposit, said);
  }

  /** Remembers a deposit until its deadline, and then brings back what was not used. */
  watch(deposit: Deposit, said: (text: string) => void): void {
    this.#deposits = [...this.#deposits, deposit];
    this.#bringBack(deposit, said);
  }

  /** Every block was paid, so there is nothing to bring back. */
  forget(channel: string): void {
    this.#deposits = this.#deposits.filter((deposit) => deposit.channel !== channel);
  }

  #bringBack({ channel, contract, deadline }: Deposit, said: (text: string) => void): void {
    setTimeout(async () => {
      if (!this.#deposits.some((deposit) => deposit.channel === channel)) return;
      try {
        await recover(this.wallet, contract, channel);
        said(`Brought back what was left of deposit ${channel.slice(0, 8)}`);
      } catch (error) {
        const gone = error instanceof Rejected && error.code === ContractError.ChannelNotFound;
        if (!gone) return said(`Could not bring back deposit ${channel.slice(0, 8)} yet. It is safe on Stellar: this program tries again the next time it starts`);
      }
      this.forget(channel);
    }, Math.max(0, (deadline + 5) * 1_000 - Date.now()));
  }
}
