import { DurableObject } from "cloudflare:workers";
import { StrKey } from "@stellar/stellar-sdk";
import { toHex } from "../../protocol/hex.ts";
import { type Delivery, type Field, type Input, isText, type Kind, KINDS } from "../../protocol/request.ts";
import { callOutside, MAX_BYTES, NotDelivered, publicUrl } from "./outside.ts";
import type { Service } from "./services.ts";
import { payoutProblem } from "./stellar.ts";

/** What a provider says about a service. */
export interface Listing {
  name: string;
  kind: Kind;
  about: string;
  url: string;
  method: "GET" | "POST";
  fields: Field[];
  /** Of one call, in units of USDC with 7 decimals. */
  price: string;
  /** Where to look in the JSON of an answer, such as `result.source`, to know that it is a good one. */
  check?: { field: string; value?: string };
}

/** What only its owner sees. */
export interface Offer extends Listing {
  id: string;
  /** Goes in every call, so the API of the provider can refuse the ones that did not pay. */
  token: string;
  /** Unix time in seconds. */
  created: number;
  /** Answered well since the last change. */
  tested: boolean;
  published: boolean;
  pay_to?: string;
}
interface Stored extends Offer { owner: string }

const MAX_OFFERS = 10;
const MAX_FIELDS = 6;
const MIN_PRICE = 1_000n;
const MAX_PRICE = 10_000_000n;
const PROOF = "/.well-known/quarkpay.json";

const words = (value: unknown, max: number): string | undefined => {
  const clean = typeof value === "string" ? value.replace(/\s+/g, " ").trim() : "";
  return clean && clean.length <= max ? clean : undefined;
};

/** What is wrong with it, in words that its provider can act on, or the listing. */
export function parseListing(body: Record<string, unknown> | undefined, local: boolean): Listing | string {
  const name = words(body?.["name"], 40);
  const about = words(body?.["about"], 140);
  const kind = KINDS.find((one) => one === body?.["kind"]);
  const url = publicUrl(body?.["url"], local);
  const method = body?.["method"];
  const price = body?.["price"];
  if (!name) return "expected a name of up to 40 characters";
  if (!about) return "expected a description of up to 140 characters";
  if (!kind) return `expected a kind: ${KINDS.join(", ")}`;
  if (!url || url.hash) return "expected an https address with a domain";
  if (method !== "GET" && method !== "POST") return "expected GET or POST";
  if (typeof price !== "string" || !/^\d{1,9}$/.test(price) || BigInt(price) < MIN_PRICE || BigInt(price) > MAX_PRICE) {
    return "expected a price between 0.0001 and 1 USDC";
  }
  const given = body?.["fields"];
  if (!Array.isArray(given) || given.length < 1 || given.length > MAX_FIELDS) return `expected 1 to ${MAX_FIELDS} fields`;
  const fields: Field[] = [];
  for (const one of given as unknown[]) {
    const { name, label, example } = (one ?? {}) as Record<string, unknown>;
    if (typeof name !== "string" || !/^[a-z_][a-z0-9_-]{0,39}$/i.test(name) || name === "__proto__") {
      return "the name of a field has letters, numbers, - and _";
    }
    if (fields.some((other) => other.name === name) || url.searchParams.has(name)) return `the field ${name} is twice`;
    if (typeof example !== "string" || !example.trim() || example.length > 500) return `the field ${name} needs an example to test it`;
    fields.push({ name, label: words(label, 40) ?? name, example: example.trim(), max: 2_000 });
  }
  const listing: Listing = { name, kind, about, url: url.href, method, fields, price };
  const check = body?.["check"] as Record<string, unknown> | undefined;
  if (!check) return listing;
  const { field, value } = check;
  if (typeof field !== "string" || !/^[\w-]+(\.[\w-]+){0,9}$/.test(field) || field.length > 100) return "expected a field such as result.source to check";
  if (value !== undefined && (typeof value !== "string" || !value || value.length > 100)) return "expected a value of up to 100 characters to check";
  return { ...listing, check: { field, ...(typeof value === "string" && { value }) } };
}

/** Calls the API of a provider. Whatever is not a good answer is a `NotDelivered`, which nobody pays for. */
export async function callListing({ url, method, check }: Listing, token: string, input: Input): Promise<Delivery> {
  const address = new URL(url);
  const headers: Record<string, string> = { accept: "application/json, text/plain", "x-quarkpay-token": token };
  if (method === "GET") for (const [name, value] of Object.entries(input)) address.searchParams.set(name, value);
  else headers["content-type"] = "application/json";
  const reply = await callOutside(address, { method, headers, ...(method === "POST" && { body: JSON.stringify(input) }) }, { who: "The API" });
  const type = reply.type.endsWith("+json") ? "application/json" : reply.type;
  if (!isText(type)) throw new NotDelivered("The API did not answer with text or JSON");
  if (!reply.text.trim()) throw new NotDelivered("The API answered with nothing");
  if (type !== "application/json" && !check) return { type: "text/plain", body: reply.text };
  let value: unknown;
  try {
    value = JSON.parse(reply.text);
  } catch {
    throw new NotDelivered("The API did not answer with good JSON");
  }
  if (!passes(value, check)) throw new NotDelivered("The API answered without what it sells");
  return { type: "application/json", body: reply.text };
}

function passes(value: unknown, check: Listing["check"]): boolean {
  if (!check) return !isEmpty(value);
  let found: unknown = value;
  for (const name of check.field.split(".")) {
    if (typeof found !== "object" || found === null || !Object.hasOwn(found, name)) return false;
    found = (found as Record<string, unknown>)[name];
  }
  return check.value === undefined ? !isEmpty(found) : typeof found !== "object" && String(found) === check.value;
}

const isEmpty = (value: unknown) => value === null || value === undefined || value === "" || value === false
  || (typeof value === "object" && Object.keys(value).length === 0);

/** Every service that somebody else sells here. There is one instance, so the catalogue is one read. */
export class Market extends DurableObject<Env> {
  #store = this.ctx.storage.kv;
  #local = this.env.LOCAL_APIS === "yes";

  /** What can be bought, without the address or the token of any API. */
  forSale(): Service[] {
    return this.#all().filter((offer) => this.#isForSale(offer)).map(shown);
  }

  find(id: string): Service | undefined {
    const offer = this.#store.get<Stored>(nameOf(id));
    return offer && this.#isForSale(offer) ? shown(offer) : undefined;
  }

  /** One call for a buyer. An error loses its class on the way out of here, so a failure comes back as words. */
  async call(id: string, input: Input): Promise<{ delivery: Delivery } | { error: string }> {
    const offer = this.#store.get<Stored>(nameOf(id));
    if (!offer || !this.#isForSale(offer)) return { error: "this service is not sold anymore" };
    return attempt(offer, input);
  }

  mine(owner: string): Offer[] {
    return this.#all().filter((offer) => offer.owner === owner).map(ownView);
  }

  add(owner: string, listing: Listing): Offer | { error: string } {
    if (this.mine(owner).length >= MAX_OFFERS) return { error: "you have too many services, remove one first" };
    const slug = listing.name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "service";
    const offer: Stored = {
      ...listing, owner, id: `${slug}-${random(3)}`, token: random(24), created: Math.floor(Date.now() / 1_000), tested: false, published: false,
    };
    this.#store.put(nameOf(offer.id), offer);
    return ownView(offer);
  }

  /** Any change takes it out of the catalogue until it is tested and published again. */
  change(owner: string, id: string, listing: Listing): Offer | undefined {
    const offer = this.#of(owner, id);
    if (!offer) return undefined;
    const { token, created, pay_to } = offer;
    const next: Stored = { ...listing, owner, id, token, created, tested: false, published: false, ...(pay_to && { pay_to }) };
    this.#store.put(nameOf(id), next);
    return ownView(next);
  }

  remove(owner: string, id: string): boolean {
    return this.#of(owner, id) ? this.#store.delete(nameOf(id)) : false;
  }

  /** Calls it with its own examples. Nothing is called before its domain says that it is theirs. */
  async test(owner: string, id: string): Promise<{ delivery: Delivery; offer: Offer } | { error: string } | undefined> {
    const offer = this.#of(owner, id);
    if (!offer) return undefined;
    const problem = await this.#domainProblem(offer);
    if (problem) return { error: problem };
    const result = await attempt(offer, Object.fromEntries(offer.fields.map(({ name, example }) => [name, example])));
    const now = this.#of(owner, id);
    if ("error" in result) return result;
    // It may have changed while its API answered.
    if (!now || JSON.stringify(now) !== JSON.stringify(offer)) return { error: "the service changed during the test, test it again" };
    const next = { ...now, tested: true };
    this.#store.put(nameOf(id), next);
    return { delivery: result.delivery, offer: ownView(next) };
  }

  /** Puts it in the catalogue. The money of every sale goes to `payTo`, which only its owner could create. */
  async publish(owner: string, id: string, payTo: string): Promise<Offer | { error: string } | undefined> {
    const offer = this.#of(owner, id);
    if (!offer) return undefined;
    if (!offer.tested) return { error: "test the service first" };
    if (!StrKey.isValidContract(payTo)) return { error: "expected the payout contract" };
    const problem = (await this.#domainProblem(offer)) ?? (await payoutProblem(this.env, payTo, owner));
    if (problem) return { error: problem };
    const now = this.#of(owner, id);
    if (!now || JSON.stringify(now) !== JSON.stringify(offer)) return { error: "the service changed, test it again" };
    const next = { ...now, pay_to: payTo, published: true };
    this.#store.put(nameOf(id), next);
    return ownView(next);
  }

  async #domainProblem({ url, owner }: Stored): Promise<string | undefined> {
    const proof = new URL(PROOF, url);
    try {
      const { text } = await callOutside(proof, { headers: { accept: "application/json" } }, { who: proof.host, maxBytes: 10_000 });
      const { account } = JSON.parse(text) as { account?: unknown };
      if (account === owner) return undefined;
    } catch {
      // Whatever went wrong, its owner has to look at the same file.
    }
    return `${proof.href} has to answer {"account":"${owner}"}`;
  }

  #isForSale({ id, published, url }: Stored): boolean {
    const hidden = this.env.HIDDEN_SERVICES.split(",").map((one) => one.trim());
    return published && !hidden.includes(id) && publicUrl(url, this.#local) !== undefined;
  }

  #of(owner: string, id: string): Stored | undefined {
    const offer = this.#store.get<Stored>(nameOf(id));
    return offer?.owner === owner ? offer : undefined;
  }

  #all(): Stored[] {
    return [...this.#store.list<Stored>({ prefix: "offer:" })].map(([, offer]) => offer).sort((a, b) => b.created - a.created);
  }
}

const nameOf = (id: string) => `offer:${id}`;
const random = (bytes: number) => toHex(crypto.getRandomValues(new Uint8Array(bytes)));
const ownView = ({ owner: _, ...offer }: Stored): Offer => offer;
const shown = ({ id, name, kind, about, price, fields, pay_to, url }: Stored): Service =>
  ({ id, name, kind, about, price_per_block: BigInt(price), fields, pay_to: pay_to!, by: new URL(url).host });

async function attempt(offer: Offer, input: Input): Promise<{ delivery: Delivery } | { error: string }> {
  try {
    return { delivery: await callListing(offer, offer.token, input) };
  } catch (error) {
    if (error instanceof NotDelivered) return { error: error.message };
    throw error;
  }
}
