import { type ReactNode, useSyncExternalStore } from "react";
import { type File, type Tab, Tabs } from "./code.tsx";
import type { Model } from "./catalog.ts";
import { amount, type Provider } from "./data.ts";
import { Link } from "./router.tsx";
import type { How, Plan } from "./session.ts";
import { agent, commandOf, curl, ENDPOINT, javascript, python } from "./snippets.ts";

/** What someone chose, here or in the docs. With an `id` it is one of their projects. */
export type Choices = Partial<Plan> & { id?: string };

const KEY = "quarkpay/setup";

/** It survives a trip to Google to sign in. */
export function recall<T>(key: string): T | undefined {
  try {
    return (JSON.parse(sessionStorage.getItem(key) ?? "null") as T | null) ?? undefined;
  } catch {
    return undefined;
  }
}

export function remember(key: string, value?: unknown) {
  try {
    if (value === undefined) sessionStorage.removeItem(key);
    else sessionStorage.setItem(key, JSON.stringify(value));
  } catch { /* The browser can refuse storage. Then it lasts until the page closes. */ }
}

let choices = recall<Choices>(KEY) ?? {};
const listeners = new Set<() => void>();

export function choose(next: Choices): void {
  choices = next;
  remember(KEY, next);
  listeners.forEach((listener) => listener());
}

export const useChoices = () => useSyncExternalStore(
  (listener) => { listeners.add(listener); return () => listeners.delete(listener); },
  () => choices,
);

export const CAPS = ["0.1", "0.5", "1"];
export const WAYS: (Tab<How> & { mark: string; about: string })[] = [
  { value: "agent", title: "Coding agent", mark: "AI", about: "Claude Code, Cursor or Codex does it" },
  { value: "javascript", title: "JavaScript", mark: "JS", about: "With the OpenAI client" },
  { value: "python", title: "Python", mark: "Py", about: "With the OpenAI client" },
  { value: "curl", title: "curl", mark: "$", about: "From your terminal" },
];

export const priceOf = (model: Model) => BigInt(model.price_per_block);
export const blocksFor = (cap: string, model: Model) => Math.floor((Number(cap) * 1e7) / Number(model.price_per_block));
export const count = (value: number) => value.toLocaleString("en-US");

/** Nothing is missing from it, so every example can be run as it is. */
export type Setup = Pick<Plan, "way" | "cap"> & { name?: string; id?: string; model: Model };

export function setupOf({ name, id, way = "javascript", cap = "0.5", model }: Choices, { models }: Provider): Setup {
  const cheapest = models.reduce((least, one) => (priceOf(one) < priceOf(least) ? one : least));
  return { name, id, way, cap, model: models.find((one) => one.id === model) ?? cheapest };
}

/** The name of the project, ready for the name of a file. */
const fileOf = (name: string | undefined, end: string) => `${(name ?? "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "my-agent"}.${end}`;

/** What to do with each file, in order. */
export function stepsOf({ name, id, way, cap, model }: Setup, copy = true): { title: string; file: File }[] {
  const command = commandOf({ model: model.id, cap, id });
  const lines = command.split("\n");
  if (way === "agent") return [{ title: "Paste this in your coding agent", file: { name: "Message for your agent", text: agent(model.id, command), prose: true, copy } }];
  const start = { title: `Start it with a cap of ${cap} USDC`, file: { name: "Terminal", text: command, changed: lines.length > 1 ? [lines.at(-1)!] : undefined, copy } };
  if (way === "curl") return [start, { title: `Ask ${model.name}`, file: { name: "Another terminal", text: curl(model.id), copy } }];
  return [start, {
    title: "Point your OpenAI client to it",
    file: { name: fileOf(name, way === "python" ? "py" : "js"), text: (way === "python" ? python : javascript)(model.id), changed: [ENDPOINT], copy },
  }];
}

/** Everything that the examples of a page depend on, in one place. */
export function SetupPanel({ setup, provider, onChange, status, children }: {
  setup: Setup; provider: Provider; onChange: (next: Pick<Plan, "way" | "model" | "cap">) => void;
  /** Of what was just chosen. */
  status?: string; children?: ReactNode;
}) {
  const { way, cap, model } = setup;
  const blocks = blocksFor(cap, model);
  const set = (next: Partial<Plan>) => onChange({ way, cap, model: model.id, ...next });
  return (
    <section className="setup" aria-labelledby="setup">
      <div className="setup-head"><h2 id="setup">Setup</h2><span role="status">{status}</span></div>
      {children}
      <div><span>Language</span><Tabs label="Language" tabs={WAYS} value={way} onChange={(next) => set({ way: next })} /></div>
      <label><span>Model</span>
        <select value={model.id} onChange={({ target }) => set({ model: target.value })}>
          {provider.models.map((one) => <option key={one.id} value={one.id}>{one.name}</option>)}
        </select>
      </label>
      <div><span>Cap per run, USDC</span><Tabs label="Cap per run, in USDC" tabs={CAPS.map((value) => ({ value, title: value }))} value={cap} onChange={(next) => set({ cap: next })} /></div>
      <dl>
        <div><dt>Per block</dt><dd>{amount(priceOf(model), 7)} USDC</dd></div>
        <div><dt>Blocks, at most</dt><dd>{count(blocks)}</dd></div>
        <div><dt>Tokens, at most</dt><dd>{count(blocks * provider.tokens_per_block)}</dd></div>
      </dl>
    </section>
  );
}

/** The project that the examples of the docs belong to. */
export const SetupProject = ({ name, id }: Choices) => (
  <div><span>Project</span>{id ? <Link href={`/console/api/${id}`}>{name}</Link> : <Link href="/console/api">Create one</Link>}</div>
);
