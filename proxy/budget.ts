/** What this program may still spend. Amounts are units of USDC with 7 decimals. */
export class Budget {
  readonly cap: bigint;
  /** Covered by vouchers already signed. */
  spent = 0n;
  /** The answers in progress: the most they can still cost. */
  #held = 0n;

  constructor(cap: bigint) {
    this.cap = cap;
  }

  /** How many of the blocks asked for fit under the cap. They stay held until `settle`. */
  hold(blocks: number, price: bigint): number {
    const left = this.cap - this.spent - this.#held;
    const fit = Number(left / price < BigInt(blocks) ? left / price : BigInt(blocks));
    this.#held += BigInt(fit) * price;
    return fit;
  }

  /** How many more blocks fit under the cap, without holding them. */
  fits(price: bigint): number {
    return Number((this.cap - this.spent - this.#held) / price);
  }

  settle(held: number, signed: number, price: bigint): void {
    this.#held -= BigInt(held) * price;
    this.spent += BigInt(signed) * price;
  }
}

export const UNITS = 10_000_000n;

export const usdc = (units: bigint) => `${Number(units) / Number(UNITS)} USDC`;

/** "0.5" to units. Undefined when it is not a positive amount. */
export function toUnits(text: string): bigint | undefined {
  const match = /^(\d{1,9})(?:\.(\d{1,7}))?$/.exec(text);
  if (!match) return undefined;
  const units = BigInt(match[1]!) * UNITS + BigInt((match[2] ?? "").padEnd(7, "0"));
  return units > 0n ? units : undefined;
}
