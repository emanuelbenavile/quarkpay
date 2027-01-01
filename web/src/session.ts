import type { Wallet, Watch } from "./network.ts";

const KEY = "quarkpay/session";

/** How somebody adds it: with a coding agent or in a language. */
export type How = "agent" | "javascript" | "python" | "curl";

export interface Plan {
  name: string;
  way: How;
  model: string;
  /** The most that one run can spend, in USDC. */
  cap: string;
}

export interface Project extends Plan {
  id: string;
  /** Unix time in seconds. */
  created: number;
  /** The accounts that pay for it, each on the computer where it runs. */
  accounts: string[];
}

interface Saved { address: string; token: string; expires: number }

/** The browser can refuse storage, and then it lasts until the page closes. */
let saved: Saved | undefined = (() => {
  try {
    return (JSON.parse(localStorage.getItem(KEY) ?? "null") as Saved | null) ?? undefined;
  } catch {
    return undefined;
  }
})();

function keep(next?: Saved) {
  saved = next;
  try {
    if (next) localStorage.setItem(KEY, JSON.stringify(next));
    else localStorage.removeItem(KEY);
  } catch { /* Nothing depends on it. */ }
}

export const forgetSession = () => keep();

/** Only for the account that signed it. */
export const tokenOf = (address: string): string | undefined =>
  saved?.address === address && saved.expires * 1_000 > Date.now() ? saved.token : undefined;

/** The server does not take the session any more, so the wallet has to sign again. */
export class SignedOut extends Error {}

async function ask<T>(path: string, method: string, token?: string, body?: unknown): Promise<T> {
  const response = await fetch(path, {
    method,
    headers: { ...(token && { authorization: `Bearer ${token}` }), ...(body !== undefined && { "content-type": "application/json" }) },
    ...(body !== undefined && { body: JSON.stringify(body) }),
  });
  const answer = (await response.json().catch(() => undefined)) as (T & { error?: string }) | undefined;
  if (response.status === 401 && token) {
    forgetSession();
    throw new SignedOut("Your session ended. Sign again to see your projects.");
  }
  if (!response.ok || !answer) throw new Error(answer?.error ? `It did not work: ${answer.error}.` : `The server answered ${response.status}`);
  return answer;
}

// It brings the whole Stellar SDK. Asking for it early keeps the window of the wallet next to the click.
export const network = () => import("./network.ts");

/** The wallet signs once, and this browser can use the projects of that account for 30 days. */
export async function signIn(wallet: Wallet, watch: Watch): Promise<string> {
  const transaction = await (await network()).prove(wallet, watch);
  const session = await ask<Saved>("/sessions", "POST", undefined, { transaction });
  keep(session);
  return session.token;
}

export const listProjects = async (token: string) => (await ask<{ projects: Project[] }>("/projects", "GET", token)).projects;
export const addProject = (token: string, plan: Plan) => ask<Project>("/projects", "POST", token, plan);
export const changeProject = (token: string, id: string, plan: Plan) => ask<Project>(`/projects/${id}`, "PUT", token, plan);
export const addAccount = (token: string, id: string, account: string) => ask<Project>(`/projects/${id}/accounts`, "POST", token, { account });
export const removeProject = (token: string, id: string) => ask<unknown>(`/projects/${id}`, "DELETE", token);
