import { DurableObject } from "cloudflare:workers";
import { ContractError } from "../../protocol/channel.ts";
import { Rejected, sendClaim } from "./stellar.ts";

/**
 * Time reserved for one claim, and the most it can take. 40 claims in a row on testnet
 * took 5.0 s in the median and 6.1 s at most, so this covers one that misses a ledger.
 */
export const SLOT_MS = 10_000;
/** Kept free before every deadline: one claim that has to be sent again, and 10 s of clock differences. */
export const MARGIN_MS = SLOT_MS + 10_000;
/** A claim that fails at once waits for this, counted from its start, so its retry still fits in the margin. */
const RETRY_MS = 5_000;
/**
 * A claim with others before it leaves earlier than it has to: this much for each of them, up
 * to the maximum. So a queue does not run with only the margin left, and one channel alone is
 * still collected once, at the end.
 */
const EARLY_MS = 5_000;
const MAX_EARLY_MS = 30_000;

/** The time kept for the next claim of one channel. */
interface Slot {
  /** In milliseconds, as every time here. */
  deadline: number;
  /** From here on the channel may be quiet, so it is worth asking. */
  quietAt: number;
  /** Claims that failed since it was reserved. */
  failures?: number;
}
interface Running extends Slot {
  anchor: string;
  startedAt: number;
}

/**
 * Sends the provider's claims one at a time. Stellar numbers the transactions of
 * an account, so two claims sent at once would take the same number and one would
 * be lost. There is a single instance, because there is a single account.
 *
 * Each channel reserves its turn before its key is given. A turn is granted only if every
 * reserved claim still fits before its own deadline, one after the other in order of
 * deadline. A claim leaves when its channel is quiet, or when waiting more would put the
 * claims behind it at risk.
 */
export class ClaimQueue extends DurableObject<Env> {
  #store = this.ctx.storage.kv;

  /** Keeps a turn for the next claim of a channel. It never waits for a claim. */
  async reserve(anchor: string, deadline: number, quietAt: number): Promise<boolean> {
    const name = slotName(anchor);
    if (!this.#store.get<Slot>(name) && !this.#fits(deadline)) return false;
    this.#store.put<Slot>(name, { deadline, quietAt });
    await this.#schedule();
    return true;
  }

  /** Whether a claim with this deadline would get a turn now. It keeps nothing. */
  hasRoom(deadline: number): boolean {
    return this.#fits(deadline);
  }

  /** One claim each time, so each one has its own limits of time and requests. */
  override async alarm(): Promise<void> {
    // Alarms never overlap, so this one was cut by a restart. If it was paid, the contract says so.
    const cut = this.#store.get<Running>("running");
    if (cut) this.#putBack(cut);
    for (const [anchor, { deadline }] of this.#slots()) if (deadline <= Date.now()) this.#store.delete(slotName(anchor));

    const next = this.#next(Date.now());
    let notBefore = 0;
    if (next) {
      const [anchor, slot, urgent] = next;
      const running: Running = { anchor, ...slot, startedAt: Date.now() };
      this.#store.put<Running>("running", running);
      this.#store.delete(slotName(anchor));
      try {
        const later = await this.#collect(running, urgent);
        if (later) this.#putBack({ ...running, quietAt: later });
      } catch (error) {
        // An alarm that throws is only repeated six times, so it never throws.
        console.log(JSON.stringify({ answer: anchor, event: "claim failed, trying again", error: textOf(error) }));
        this.#putBack({ ...running, failures: (running.failures ?? 0) + 1 });
        notBefore = running.startedAt + RETRY_MS;
      }
      this.#store.delete("running");
    }
    await this.#schedule(notBefore);
  }

  /** Collects the newest voucher of a channel. If it is still being used, returns when to ask again. */
  async #collect({ anchor, deadline, startedAt }: Running, urgent: boolean): Promise<number | undefined> {
    const answer = this.env.ANSWER.getByName(anchor);
    const taken = await answer.takeVoucher(urgent);
    if (!taken) return undefined;
    if ("later" in taken) return taken.later;
    const { claim, to } = taken;
    let hash: string | undefined;
    try {
      const until = Math.min(startedAt + SLOT_MS, deadline);
      hash = await before(until, sendClaim(this.env, claim, until, to));
    } catch (error) {
      if (!(error instanceof Rejected)) throw error;
      // "Nothing to claim" means that an earlier try was paid and its reply got lost.
      if (error.code !== ContractError.NothingToClaim) {
        // The contract would say the same again, and the others would wait for nothing.
        console.error(JSON.stringify({ answer: anchor, event: "claim rejected", blocks: claim.blocks, error: error.message }));
        return undefined;
      }
    }
    await answer.claimed(claim.blocks, hash);
    return undefined;
  }

  /** The claim to send now, and whether it cannot wait for its channel to be quiet. */
  #next(now: number): [string, Slot, boolean] | undefined {
    const slots = this.#slots();
    const [first] = slots;
    if (!first) return undefined;
    if (goodStart(slots) <= now) return [...first, true];
    const quiet = slots.find(([, { quietAt }]) => quietAt <= now);
    if (!quiet) return undefined;
    // It can go before others with an earlier deadline only if they still fit after it.
    const others = slots.filter((slot) => slot !== quiet);
    return latestStart(others) >= now + SLOT_MS ? [...quiet, false] : [...first, true];
  }

  /** A new claim delays the ones with a later deadline, so all of those have to fit too. */
  #fits(deadline: number): boolean {
    const slots = this.#slots();
    const after = slots.findIndex(([, slot]) => slot.deadline > deadline);
    const place = after < 0 ? slots.length : after;
    const all: [string, Slot][] = [...slots.slice(0, place), ["", { deadline, quietAt: 0 }], ...slots.slice(place)];
    const running = this.#store.get<Running>("running");
    return Math.max(Date.now(), running ? running.startedAt + SLOT_MS : 0) <= latestStart(all, place);
  }

  /** In order of deadline. With the same one, a claim that failed or a channel still in use lets the others go first. */
  #slots(): [string, Slot][] {
    return [...this.#store.list<Slot>({ prefix: "slot:" })]
      .map(([name, slot]): [string, Slot] => [name.slice("slot:".length), slot])
      .sort(([, a], [, b]) => a.deadline - b.deadline || (a.failures ?? 0) - (b.failures ?? 0) || a.quietAt - b.quietAt);
  }

  /** If the channel reserved again in the meantime, one turn is enough: a claim takes the newest voucher. */
  #putBack({ anchor, startedAt: _, ...slot }: Running): void {
    this.#store.put<Slot>(slotName(anchor), slot);
    this.#store.delete("running");
  }

  async #schedule(notBefore = 0): Promise<void> {
    const slots = this.#slots();
    if (slots.length === 0) return;
    const next = Math.min(goodStart(slots), ...slots.map(([, { quietAt }]) => quietAt));
    await this.ctx.storage.setAlarm(Math.max(next, notBefore, Date.now()));
  }
}

const slotName = (anchor: string) => `slot:${anchor}`;

/** The last moment to start so that every claim from `place` on ends in time, one after the other. */
const latestStart = (slots: [string, Slot][], place = 0) => Math.min(
  ...slots.map(([, { deadline }], index) => (index < place ? Infinity : deadline - MARGIN_MS - (index + 1) * SLOT_MS)),
);

/** When to start if nothing else decides it: before `latestStart`, and more so with more claims in line. */
const goodStart = (slots: [string, Slot][]) => Math.min(
  ...slots.map((_, index) => latestStart(slots.slice(0, index + 1), index) - Math.min(MAX_EARLY_MS, index * EARLY_MS)),
);

/** The RPC client also throws plain objects. */
const textOf = (error: unknown) => (error instanceof Error ? String(error) : JSON.stringify(error));

/** Stops waiting at `until`, so a request that hangs never takes the turn of the next claim. */
async function before<T>(until: number, work: Promise<T>): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error("the claim took too long")), Math.max(0, until - Date.now()));
  });
  try {
    return await Promise.race([work, timeout]);
  } finally {
    clearTimeout(timer);
  }
}
