import { DurableObject } from "cloudflare:workers";

const DAY_MS = 86_400_000;

/** What the buyer reads when the free quota is gone. */
export const QUOTA_USED_UP = "the free quota of today is used up, it comes back at 00:00 UTC";

/** Workers AI answers this when the 10,000 free neurons of the day are gone. */
export const isQuotaError = (error: unknown) => /daily free allocation|\b3036:/i.test(String(error));

/**
 * Remembers that the model has no free quota left, so the provider stops quoting
 * and nobody makes a deposit for an answer that cannot be written.
 */
export class FreeQuota extends DurableObject<Env> {
  #store = this.ctx.storage.kv;

  markUsedUp(): void {
    this.#store.put("used up on", today());
  }

  isUsedUp(): boolean {
    return this.#store.get<number>("used up on") === today();
  }
}

/** The number of the day in UTC, which is when Cloudflare gives the quota back. */
const today = () => Math.floor(Date.now() / DAY_MS);
