import { DurableObject } from "cloudflare:workers";
import { rpc, scValToNative } from "@stellar/stellar-sdk";
import type { ChannelEvent, Synced } from "../../protocol/events.ts";
import { toHex } from "../../protocol/hex.ts";
import { contractId } from "./stellar.ts";

const FRESH_MS = 5_000;
const NEWEST = 2_000;
// The free plan allows 50 requests per call: these two stay under it.
const PAGES_PER_SYNC = 15;
const FEES_PER_SYNC = 30;

/**
 * Keeps the contract's events, because the network's RPC forgets them after about
 * seven days. It only copies what the network says: every row has the hash of its
 * transaction, so anybody can check it somewhere else.
 */
export class History extends DurableObject<Env> {
  #syncing: Promise<void> | undefined;
  #syncedAt = 0;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    ctx.storage.sql.exec(`
      CREATE TABLE IF NOT EXISTS events (
        id TEXT PRIMARY KEY, type TEXT NOT NULL, channel TEXT NOT NULL,
        at INTEGER NOT NULL, tx TEXT NOT NULL, data TEXT NOT NULL
      ) WITHOUT ROWID;
      CREATE TABLE IF NOT EXISTS fees (tx TEXT PRIMARY KEY, fee INTEGER NOT NULL) WITHOUT ROWID;
      CREATE TABLE IF NOT EXISTS sales (channel TEXT PRIMARY KEY, product TEXT NOT NULL) WITHOUT ROWID;
    `);
  }

  async read(): Promise<Synced> {
    if (Date.now() - this.#syncedAt > FRESH_MS) {
      await this.sync().catch((error: unknown) => {
        // `as_of` tells the reader how old this copy is.
        if (!this.ctx.storage.kv.get("as_of")) throw error;
        console.error("history was not synced", error);
      });
    }
    const rows = this.ctx.storage.sql
      .exec<{ type: string; channel: string; at: number; tx: string; fee: number | null; data: string }>(
        "SELECT type, channel, at, events.tx, fee, data FROM events LEFT JOIN fees ON fees.tx = events.tx ORDER BY id DESC LIMIT ?",
        NEWEST,
      )
      .toArray();
    const events = rows.map((row) => ({ ...row, data: JSON.parse(row.data) }) as ChannelEvent);
    return { as_of: this.ctx.storage.kv.get<number>("as_of") ?? 0, events, sold: this.#sold() };
  }

  /** What a channel buys. The contract does not know it, so this is the word of the server. */
  sold(channel: string, product: string): void {
    this.ctx.storage.sql.exec("INSERT OR IGNORE INTO sales VALUES (?, ?)", channel, product);
  }

  #sold(): Record<string, string> {
    const rows = this.ctx.storage.sql
      .exec<{ channel: string; product: string }>(
        "SELECT channel, product FROM sales WHERE channel IN (SELECT channel FROM events ORDER BY id DESC LIMIT ?)", NEWEST,
      )
      .toArray();
    return Object.fromEntries(rows.map(({ channel, product }) => [channel, product]));
  }

  /** The anchor that a channel was opened with, even if the contract already deleted it. */
  async anchorOf(channel: string): Promise<string | undefined> {
    const find = () => this.ctx.storage.sql
      .exec<{ data: string }>("SELECT data FROM events WHERE channel = ? AND type = 'opened'", channel)
      .toArray()[0];
    let opened = find();
    if (!opened && Date.now() - this.#syncedAt > FRESH_MS) {
      await this.sync();
      opened = find();
    }
    return opened && (JSON.parse(opened.data) as { anchor: string }).anchor;
  }

  /** Visitors who arrive together share one read of the network. */
  sync(): Promise<void> {
    this.#syncing ??= this.#copyEvents()
      .then(() => this.#copyFees())
      .then(() => { this.#syncedAt = Date.now(); })
      .finally(() => { this.#syncing = undefined; });
    return this.#syncing;
  }

  async #copyEvents(): Promise<void> {
    const server = new rpc.Server(this.env.RPC_URL);
    const filters: rpc.Api.EventFilter[] = [{ type: "contract", contractIds: [contractId] }];
    const { oldestLedger } = await server.getHealth();
    let cursor = this.ctx.storage.kv.get<string>("cursor");
    // The oldest ledger may be gone by the next request, so it starts a little later.
    const startLedger = oldestLedger + 20;
    if (cursor && ledgerOf(cursor) < startLedger) cursor = undefined;

    for (let page = 0; page < PAGES_PER_SYNC; page++) {
      const found = await server.getEvents(
        cursor ? { filters, cursor, limit: 200 } : { filters, startLedger, limit: 200 },
      );
      this.ctx.storage.transactionSync(() => {
        for (const event of found.events) this.#keep(event);
        this.ctx.storage.kv.put("cursor", found.cursor);
        this.ctx.storage.kv.put("as_of", Number(found.latestLedgerCloseTime));
      });
      cursor = found.cursor;
      if (ledgerOf(cursor) >= found.latestLedger - 1) return;
    }
  }

  #keep(event: rpc.Api.EventResponse): void {
    const [type, id, buyer, provider] = event.topic.map((topic) => scValToNative(topic) as unknown);
    const data: Record<string, unknown> = { ...(scValToNative(event.value) as object) };
    if (type === "opened") Object.assign(data, { buyer, provider });
    const plain = JSON.stringify(data, (_, item: unknown) => {
      if (typeof item === "bigint") return item.toString();
      return item instanceof Uint8Array ? toHex(item) : item;
    });
    this.ctx.storage.sql.exec(
      "INSERT OR IGNORE INTO events VALUES (?, ?, ?, ?, ?, ?)",
      event.id, String(type), toHex(id as Uint8Array), Date.parse(event.ledgerClosedAt) / 1_000, event.txHash, plain,
    );
  }

  async #copyFees(): Promise<void> {
    const missing = this.ctx.storage.sql
      .exec<{ tx: string }>(
        "SELECT DISTINCT tx FROM events WHERE tx NOT IN (SELECT tx FROM fees) ORDER BY id DESC LIMIT ?", FEES_PER_SYNC,
      )
      .toArray();
    await Promise.all(missing.map(async ({ tx }) => {
      const response = await fetch(`${this.env.HORIZON_URL}/transactions/${tx}`);
      // A fee that cannot be read stays empty and is asked for again next time.
      if (!response.ok) return void (await response.body?.cancel());
      const { fee_charged } = await response.json<{ fee_charged: string }>();
      this.ctx.storage.sql.exec("INSERT OR IGNORE INTO fees VALUES (?, ?)", tx, Number(fee_charged));
    }));
  }
}

/** The first half of a cursor is the ledger, shifted 32 bits. */
const ledgerOf = (cursor: string) => Number(BigInt(cursor.split("-")[0] ?? 0) >> 32n);
