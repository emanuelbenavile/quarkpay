import { useSyncExternalStore } from "react";

/** What only the buyer's side can know about an answer. It stays in this browser. */
export interface Run {
  channel: string;
  /** Its number, when the channel has several. */
  question?: number;
  /** What was asked. The link to a payment never shows it. */
  text?: string;
  model: string;
  at: number;
  /** From asking to the first locked block. */
  firstBlockMs?: number;
  /** From sending each voucher to opening its block. */
  keyMs: number[];
  /** An attempt to cheat that was stopped, and what stopped it. */
  cheat?: { name: string; reason: string };
  useful?: boolean;
}

const KEY = "quarkpay/runs";
const NEWEST = 200;
const listeners = new Set<() => void>();
let runs: Run[] = load();
// Another tab can have asked something.
window.addEventListener("storage", ({ key }) => {
  if (key !== KEY) return;
  runs = load();
  listeners.forEach((listener) => listener());
});

function load(): Run[] {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(KEY) ?? "[]");
    return Array.isArray(saved) ? (saved as Run[]) : [];
  } catch {
    return [];
  }
}

/** Adds the run, or updates the one of the same question. */
export function saveRun(run: Run): void {
  const same = ({ channel, question }: Run) => channel === run.channel && question === run.question;
  runs = [{ ...runs.find(same), ...run }, ...runs.filter((one) => !same(one))].slice(0, NEWEST);
  try {
    localStorage.setItem(KEY, JSON.stringify(runs));
  } catch {
    // A browser that does not keep data still shows this visit.
  }
  listeners.forEach((listener) => listener());
}

export function useRuns(): Run[] {
  return useSyncExternalStore(
    (listener) => { listeners.add(listener); return () => listeners.delete(listener); },
    () => runs,
  );
}

export function median(values: number[]): number | undefined {
  const sorted = values.toSorted((a, b) => a - b);
  const middle = sorted.length >> 1;
  return sorted.length % 2 ? sorted[middle] : sorted.length ? (sorted[middle - 1]! + sorted[middle]!) / 2 : undefined;
}
