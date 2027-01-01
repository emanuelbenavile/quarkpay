import { DurableObject } from "cloudflare:workers";
import { models } from "./models.ts";

const MAX_PROJECTS = 20;
const MAX_NAME = 40;
/** One per computer where the project runs. */
const MAX_ACCOUNTS = 10;
const WAYS = ["agent", "javascript", "python", "curl"];

export interface Plan {
  name: string;
  /** How its owner adds it: with a coding agent or in a language. */
  way: string;
  model: string;
  /** The most that one run can spend, in USDC. */
  cap: string;
}

export interface Project extends Plan {
  id: string;
  /** Unix time in seconds. */
  created: number;
  /** The accounts that pay for it. They say which payments are of this project. */
  accounts: string[];
}

export function parsePlan(body: Record<string, unknown> | undefined): Plan | undefined {
  const { name, way, model, cap } = body ?? {};
  if (typeof name !== "string" || typeof way !== "string" || typeof cap !== "string") return undefined;
  const clean = name.replace(/\s+/g, " ").trim();
  if (!clean || clean.length > MAX_NAME || !WAYS.includes(way)) return undefined;
  if (!/^\d{1,3}(\.\d{1,7})?$/.test(cap) || Number(cap) === 0) return undefined;
  const sold = models.find(({ id }) => id === model);
  return sold && { name: clean, way, model: sold.id, cap };
}

/** The projects of one account. Only the account that proved who it is gets here. */
export class Projects extends DurableObject<Env> {
  #store = this.ctx.storage.kv;

  list(): Project[] {
    return [...this.#store.list<Project>({ prefix: "project:" })].map(([, project]) => project).sort((a, b) => b.created - a.created);
  }

  /** Undefined when there is no room for another one. */
  add({ name, way, model, cap }: Plan): Project | undefined {
    if (this.list().length >= MAX_PROJECTS) return undefined;
    const id = crypto.randomUUID().replaceAll("-", "").slice(0, 16);
    const project = { id, name, way, model, cap, created: Math.floor(Date.now() / 1_000), accounts: [] };
    this.#store.put(`project:${id}`, project);
    return project;
  }

  /** What was chosen can change. The accounts and their payments stay. */
  change(id: string, { name, way, model, cap }: Plan): Project | undefined {
    const project = this.#store.get<Project>(`project:${id}`);
    if (!project) return undefined;
    const next = { ...project, name, way, model, cap };
    this.#store.put(`project:${id}`, next);
    return next;
  }

  /** Adds an account that pays for the project. The newest ones stay. */
  addAccount(id: string, account: string): Project | undefined {
    const project = this.#store.get<Project>(`project:${id}`);
    if (!project || project.accounts.includes(account)) return project;
    const next = { ...project, accounts: [account, ...project.accounts].slice(0, MAX_ACCOUNTS) };
    this.#store.put(`project:${id}`, next);
    return next;
  }

  remove(id: string): boolean {
    return this.#store.delete(`project:${id}`);
  }
}
