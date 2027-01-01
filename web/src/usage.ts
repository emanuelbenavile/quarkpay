import type { Bar, Series } from "./chart.tsx";
import { type Channel, modelOf, type Provider, type Snapshot, sum } from "./data.ts";

export const PERIODS = { "24h": "24 hours", "7d": "7 days", "30d": "30 days" } as const;
export type Period = keyof typeof PERIODS;

const COLORS = ["#8A2BAB", "#0E8F83"];
const CALLS = { name: "Calls to services", color: "#D08A2E" };
const OTHER = { name: "Other providers", color: "#A39CA9" };

export interface View {
  channels: Channel[];
  provider: Provider;
  events: Snapshot["events"];
  from: number;
  period: Period;
}

/** What happened in the period, in all the channels or only in `mine`. */
export function viewOf(snapshot: Snapshot, period: Period, mine?: Set<string>): View {
  const start = new Date();
  if (period === "24h") start.setHours(start.getHours() - 23, 0, 0, 0);
  else {
    start.setHours(0, 0, 0, 0);
    start.setDate(start.getDate() - (period === "7d" ? 6 : 29));
  }
  const from = start.getTime() / 1_000;
  return {
    provider: snapshot.provider,
    channels: mine ? snapshot.channels.filter(({ id }) => mine.has(id)) : snapshot.channels,
    events: snapshot.events.filter(({ at, channel }) => at >= from && (!mine || mine.has(channel))),
    from,
    period,
  };
}

/** Every payment with the blocks that it added: the contract reports the running total. */
export function salesOf(channels: Channel[]) {
  return channels.flatMap((channel) => {
    let before = 0;
    return channel.claims.map(({ blocks, paid, at }) => {
      const sale = { channel, at, paid, blocks: blocks - before };
      before = blocks;
      return sale;
    });
  });
}

export function totalsOf(view: View) {
  const sales = salesOf(view.channels).filter(({ at }) => at >= view.from);
  const returned = view.events.filter(({ type }) => type === "recovered");
  return {
    sales,
    paid: sum(sales, ({ paid }) => paid),
    blocks: sales.reduce((total, { blocks }) => total + blocks, 0),
    returned: sum(returned, ({ data }) => BigInt(data["amount"] ?? 0)),
    waiting: sum(view.channels.filter(({ state }) => state === "refundable"), ({ deposit, paid }) => deposit - paid),
    fees: view.events.reduce((total, { fee }) => total + (fee ?? 0), 0),
  };
}

export function chartOf(view: View): { series: Series[]; bars: Bar[] } {
  const { models } = view.provider;
  // One color for all the services: there can be many, and their own table tells them apart.
  const series: Series[] = [...models.map(({ name }, i) => ({ name, color: COLORS[i] ?? OTHER.color })), CALLS, OTHER];
  const hourly = view.period === "24h";
  const starts = Array.from({ length: { "24h": 24, "7d": 7, "30d": 30 }[view.period] }, (_, i) => {
    const date = new Date(view.from * 1_000);
    if (hourly) date.setHours(date.getHours() + i);
    else date.setDate(date.getDate() + i);
    return date;
  });
  const bars: Bar[] = starts.map((date) => ({
    label: date.toLocaleString("en-US", hourly ? { hour: "numeric" } : { month: "short", day: "numeric" }),
    title: date.toLocaleString("en-US", hourly ? { month: "short", day: "numeric", hour: "numeric" } : { weekday: "short", month: "short", day: "numeric" }),
    values: series.map(() => 0),
  }));
  for (const { channel, at, blocks } of salesOf(view.channels)) {
    const bar = bars[starts.findLastIndex((date) => date.getTime() / 1_000 <= at)];
    if (!bar) continue;
    const model = modelOf(channel, view.provider);
    const index = model ? models.findIndex(({ id }) => id === model.id) : series.length - 1;
    bar.values[index < 0 ? models.length : index]! += blocks;
  }
  // The last two are only there when something of them was sold.
  const shown = series.map((_, i) => i < models.length || bars.some(({ values }) => values[i]));
  return { series: series.filter((_, i) => shown[i]), bars: bars.map((bar) => ({ ...bar, values: bar.values.filter((_, i) => shown[i]) })) };
}
