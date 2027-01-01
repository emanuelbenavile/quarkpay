import { useEffect, useState } from "react";
import type { ChannelEvent, Synced } from "../../protocol/events.ts";
import { type Model, productOf, type Service } from "./catalog.ts";

export interface Provider {
  contract: string;
  provider: string;
  token: string;
  tokens_per_block: number;
  /** Of one answer. */
  max_blocks: number;
  /** Of one channel, which can have several answers. */
  max_channel_blocks: number;
  models: Model[];
  services: Service[];
  /** What somebody needs to sell a service here, and what QuarkPay keeps of each sale. */
  payout: { wasm_hash: string; fee_bps: number };
}

export interface Claim { blocks: number; paid: bigint; key: string; at: number; tx: string }

export type State = "open" | "refundable" | "returned" | "used";

/** A channel put together from its events. Amounts have 7 decimals. */
export interface Channel {
  id: string;
  buyer: string;
  provider: string;
  price: bigint;
  maxBlocks: number;
  deadline: number;
  openedAt: number;
  openTx: string;
  claims: Claim[];
  deposit: bigint;
  paid: bigint;
  returned: bigint;
  state: State;
  /** The id of the model or service it buys, if the server saw a request. */
  product?: string;
}

export interface Snapshot {
  provider: Provider;
  channels: Channel[];
  events: ChannelEvent[];
  asOf: number;
}

export async function getJson<T>(path: string): Promise<T> {
  const response = await fetch(path);
  if (!response.ok) throw new Error(`The server answered ${response.status}`);
  return response.json() as Promise<T>;
}

export function toChannels(events: ChannelEvent[], now: number, sold: Synced["sold"] = {}): Channel[] {
  const channels = new Map<string, Channel>();
  // They come newest first.
  for (const { type, channel: id, at, tx, data } of events.toReversed()) {
    if (type === "opened") {
      const price = BigInt(data["price_per_block"] ?? 0);
      const maxBlocks = Number(data["max_blocks"]);
      channels.set(id, {
        id, price, maxBlocks,
        buyer: String(data["buyer"]),
        provider: String(data["provider"]),
        deadline: Number(data["deadline"]),
        openedAt: at,
        openTx: tx,
        claims: [],
        deposit: price * BigInt(maxBlocks),
        paid: 0n,
        returned: 0n,
        state: "open",
        ...(sold[id] && { product: sold[id] }),
      });
      continue;
    }
    const channel = channels.get(id);
    if (!channel) continue;
    if (type === "key_revealed") {
      const paid = BigInt(data["paid"] ?? 0);
      channel.paid += paid;
      channel.claims.push({ blocks: Number(data["blocks"]), paid, key: String(data["key"]), at, tx });
    } else {
      channel.returned += BigInt(data["amount"] ?? 0);
      channel.state = "returned";
    }
  }
  for (const channel of channels.values()) {
    if (channel.state === "returned") continue;
    if (channel.paid === channel.deposit) channel.state = "used";
    else if (channel.deadline <= now) channel.state = "refundable";
  }
  return [...channels.values()].reverse();
}

const REFRESH_MS = 15_000;

/** What the network says now, asked again every few seconds while the page is in view. */
export function useSnapshot(every = REFRESH_MS): { snapshot: Snapshot | undefined; error: unknown } {
  const [snapshot, setSnapshot] = useState<Snapshot>();
  const [error, setError] = useState<unknown>();

  useEffect(() => {
    let stopped = false;
    const load = async () => {
      if (document.hidden) return;
      try {
        const [provider, { events, as_of, sold }] = await Promise.all([
          getJson<Provider>("/provider"), getJson<Synced>("/channels"),
        ]);
        if (stopped) return;
        setSnapshot({ provider, events, channels: toChannels(events, Date.now() / 1_000, sold), asOf: as_of });
        setError(undefined);
      } catch (reason) {
        if (!stopped) setError(reason);
      }
    };
    void load();
    const timer = setInterval(load, every);
    return () => { stopped = true; clearInterval(timer); };
  }, [every]);

  return { snapshot, error };
}

/** What a channel buys. One that never got a request is told apart by its price, which no two models share. */
export function modelOf(channel: Channel, provider: Provider): Model | undefined {
  if (channel.product) return productOf(provider, channel.product);
  if (channel.provider !== provider.provider) return undefined;
  return provider.models.find(({ price_per_block }) => BigInt(price_per_block) === channel.price);
}

export const sum = <T,>(items: T[], value: (item: T) => bigint) => items.reduce((total, item) => total + value(item), 0n);

/** The transaction that collected a block. Vouchers add up, so one collects every block before it too. */
export const claimTxOf = (channel: Channel | undefined, block: number) => channel?.claims.find(({ blocks }) => blocks >= block)?.tx;

export const blocksOf = ({ claims }: Channel) => claims.reduce((most, { blocks }) => Math.max(most, blocks), 0);

/** Amounts have 7 decimals. Small ones keep the digits that make them different from zero. */
export function amount(units: bigint | number, decimals = 4): string {
  const value = Number(units) / 1e7;
  const digits = value !== 0 && Math.abs(value) < 10 ** -decimals ? 7 : decimals;
  return value.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: digits });
}

export const short = (id: string) => `${id.slice(0, 4)}…${id.slice(-4)}`;

export const when = (at: number) =>
  new Date(at * 1_000).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });

const EXPERT = "https://stellar.expert/explorer/testnet";
export const links = {
  tx: (hash: string) => `${EXPERT}/tx/${hash}`,
  account: (address: string) => `${EXPERT}/account/${address}`,
  contract: (id: string) => `${EXPERT}/contract/${id}`,
  code: "https://github.com/emanuelbenavile/quarkpay",
};
