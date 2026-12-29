import { DurableObject } from "cloudflare:workers";
import type { Claim } from "../../protocol/channel.ts";
import { Rejected, sendClaim, waitForLedger } from "./stellar.ts";

// An error loses its class on the way back to the Worker, so a claim that the
// contract rejects comes back as a value.
export type Outcome = { hash: string } | { error: string; code: number | undefined };

/**
 * Sends the provider's claims one at a time. Stellar numbers the transactions of
 * an account, so two claims sent at once would take the same number and one would
 * be lost. There is a single instance, because there is a single account.
 *
 * It also keeps claims inside the free plan: signing one takes more than the 10 ms
 * of CPU that a Worker gets per request, and a Durable Object gets 30 seconds.
 */
export class ClaimQueue extends DurableObject<Env> {
  #turn: Promise<unknown> = Promise.resolve();
  #sent: string | undefined;

  claim(claim: Claim): Promise<Outcome> {
    const outcome = this.#turn.then(() => this.#send(claim));
    this.#turn = outcome.catch(() => {});
    return outcome;
  }

  async #send(claim: Claim): Promise<Outcome> {
    if (this.#sent) await waitForLedger(this.env, this.#sent);
    this.#sent = undefined;
    try {
      this.#sent = await sendClaim(this.env, claim);
      return { hash: this.#sent };
    } catch (error) {
      if (error instanceof Rejected) return { error: error.message, code: error.code };
      throw error;
    }
  }
}
