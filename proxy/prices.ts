import { usdc } from "./budget.ts";
import { ChatError } from "./chat.ts";

/** What each model costs per block, to notice when the provider raises it. */
export class Prices {
  readonly max: bigint | undefined;
  #last = new Map<string, bigint>();

  constructor(max?: bigint) {
    this.max = max;
  }

  allows(price: bigint): boolean {
    return this.max === undefined || price <= this.max;
  }

  note(model: string, price: bigint): void {
    this.#last.set(model, price);
  }

  /** Throws if the price is over the limit. If it went up within it, says so once. */
  accept(model: string, price: bigint): string | undefined {
    if (!this.allows(price)) {
      throw new ChatError(402, "price_too_high", `${model} costs ${usdc(price)} per block and your --max-price is ${usdc(this.max!)}. Nothing was paid`);
    }
    const before = this.#last.get(model);
    this.note(model, price);
    if (before === undefined || price <= before) return undefined;
    return `The price of ${model} went up from ${usdc(before)} to ${usdc(price)} per block${this.max === undefined ? ". Use --max-price to set a limit" : ""}`;
  }
}
