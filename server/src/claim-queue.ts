import { DurableObject } from "cloudflare:workers";
import type { Claim } from "../../protocol/channel.ts";
import { Rejected, sendClaim } from "./stellar.ts";

// An error loses its class on the way back to the caller, so a claim that the
// contract rejects comes back as a value.
export type Outcome = { hash: string } | { error: string; code: number | undefined };

/**
 * Sends the provider's claims one at a time. Stellar numbers the transactions of
 * an account, so two claims sent at once would take the same number and one would
 * be lost. There is a single instance, because there is a single account.
 */
export class ClaimQueue extends DurableObject<Env> {
  #turn: Promise<unknown> = Promise.resolve();

  /** Returns a hash only when the payment is in a ledger. */
  claim(claim: Claim): Promise<Outcome> {
    const outcome = this.#turn.then(() => this.#send(claim));
    this.#turn = outcome.catch(() => {});
    return outcome;
  }

  async #send(claim: Claim): Promise<Outcome> {
    try {
      return { hash: await sendClaim(this.env, claim) };
    } catch (error) {
      if (error instanceof Rejected) return { error: error.message, code: error.code };
      throw error;
    }
  }
}
