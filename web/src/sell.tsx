import { type FormEvent, type ReactNode, useEffect, useState } from "react";
import { fromHex } from "../../protocol/hex.ts";
import type { Delivery, Kind } from "../../protocol/request.ts";
import { KIND_NAMES } from "./catalog.ts";
import { Code } from "./code.tsx";
import { amount, type Channel, type Provider, type Snapshot, sum } from "./data.ts";
import { explain } from "./errors.ts";
import type { Wallet } from "./network.ts";
import { Link } from "./router.tsx";
import {
  addService, changeService, type Listing, listServices, network, type Offer, publishService, removeService, SignedOut, signIn, testService, tokenOf,
} from "./session.ts";
import { salesOf } from "./usage.ts";

const DRAFT = "quarkpay/service";
const UNITS = 10_000_000;
const MAX_FIELDS = 6;

interface Row { name: string; example: string }
/** The form as somebody types it. */
interface Draft { name: string; kind: Kind; about: string; url: string; method: "GET" | "POST"; rows: Row[]; price: string; field: string; value: string }

const EMPTY: Draft = { name: "", kind: "data", about: "", url: "", method: "GET", rows: [{ name: "", example: "" }], price: "0.01", field: "", value: "" };

/** Signing in with Google leaves the page, and what was typed has to be there after that. */
const keptDraft = (): Draft => {
  try {
    return { ...EMPTY, ...(JSON.parse(sessionStorage.getItem(DRAFT) ?? "{}") as Partial<Draft>) };
  } catch {
    return EMPTY;
  }
};
const keepDraft = (draft?: Draft) => {
  try {
    if (draft) sessionStorage.setItem(DRAFT, JSON.stringify(draft));
    else sessionStorage.removeItem(DRAFT);
  } catch { /* Nothing depends on it. */ }
};

const draftOf = ({ name, kind, about, url, method, fields, price, check }: Offer): Draft => ({
  name, kind, about, url, method, rows: fields.map(({ name, example }) => ({ name, example })), price: amount(BigInt(price), 7),
  field: check?.field ?? "", value: check?.value ?? "",
});
const unitsOf = (price: string) => Math.round(Number(price.replace(",", ".")) * UNITS);
const listingOf = ({ rows, price, field, value, ...draft }: Draft): Listing => ({
  ...draft,
  fields: rows.map(({ name, example }) => ({ name: name.trim(), label: name.trim(), example: example.trim() })),
  price: String(unitsOf(price)),
  ...(field.trim() && { check: { field: field.trim(), ...(value.trim() && { value: value.trim() }) } }),
});

const percent = ({ payout }: Provider) => `${payout.fee_bps / 100}%`;
/** What its seller gets of `paid`, as the payout contract counts it. */
const shareOf = (paid: bigint, { payout }: Provider) => paid - (paid * BigInt(payout.fee_bps)) / 10_000n;

/** A payout is good for every service of its owner, so one that exists is used again. */
const payoutKey = (owner: string, { contract, payout }: Provider) => `quarkpay/payout/${owner}/${contract}/${payout.wasm_hash}/${payout.fee_bps}`;

async function createPayoutFor(wallet: Wallet, provider: Provider, onSign: (again?: () => void) => void): Promise<string> {
  const key = payoutKey(wallet.address, provider);
  try {
    const kept = localStorage.getItem(key);
    if (kept) return kept;
  } catch { /* Then a new one is made. */ }
  const [{ call, exists, fund, getUsdc, usdcOf }, { createPayout }] = await Promise.all([network(), import("../../protocol/payout.ts")]);
  const wasm = fromHex(provider.payout.wasm_hash, 32);
  if (!wasm) throw new Error("This provider does not say which contract splits the money.");
  // The money of each sale goes straight to this account, so it has to be able to hold USDC.
  if (!(await exists(wallet.address))) await fund(wallet.address);
  if ((await usdcOf(wallet.address)) === undefined) await getUsdc(wallet);
  const { value } = await call(wallet, createPayout(wasm, {
    owner: wallet.address, channel: provider.contract, token: provider.token, fee_to: provider.provider, fee_bps: provider.payout.fee_bps,
  }), { onSign });
  if (typeof value !== "string") throw new Error("Stellar did not say where the payout contract is.");
  try { localStorage.setItem(key, value); } catch { /* It is also kept with the service. */ }
  return value;
}

/** What other developers can buy, sold by whoever signs in and paid to their own account. */
export function Sell({ snapshot, wallet, silent, onSignIn }: {
  snapshot: Snapshot; wallet?: Wallet;
  /** This wallet signs without a window. */
  silent?: boolean;
  onSignIn?: () => void;
}) {
  const { provider, channels } = snapshot;
  const [token, setToken] = useState(() => wallet && tokenOf(wallet.address));
  const [offers, setOffers] = useState<Offer[]>();
  const [error, setError] = useState<unknown>();
  const [busy, setBusy] = useState<string>();
  const [again, setAgain] = useState<() => void>();
  const [adding, setAdding] = useState(false);

  // The window of a wallet has to open right after the click.
  useEffect(() => { if (wallet) void network(); }, [wallet]);
  useEffect(() => {
    if (!token) return;
    let stopped = false;
    listServices(token).then((found) => { if (!stopped) setOffers(found); }, (reason: unknown) => {
      if (stopped) return;
      setError(reason);
      if (reason instanceof SignedOut) setToken(undefined);
    });
    return () => { stopped = true; };
  }, [token]);

  /** Signs in first when it has to. `what` names the button that waits. */
  const act = async (what: string, work: (token: string) => Promise<void> = async () => {}) => {
    if (!wallet) return onSignIn?.();
    setBusy(what);
    setError(undefined);
    try {
      await work(tokenOf(wallet.address) ?? await signIn(wallet, { onSign: (ask) => setAgain(() => ask) }));
    } catch (reason) {
      setError(reason);
    }
    setToken(tokenOf(wallet.address));
    setAgain(undefined);
    setBusy(undefined);
  };
  const put = (next: Offer) => setOffers((all) => all?.some(({ id }) => id === next.id) ? all.map((one) => (one.id === next.id ? next : one)) : [next, ...(all ?? [])]);

  const add = (listing: Listing) => act("add", async (valid) => {
    const added = await addService(valid, listing);
    keepDraft();
    setAdding(false);
    put(added);
  });
  const publish = (offer: Offer) => act(`publish ${offer.id}`, async (valid) => {
    const before = offer.pay_to ?? offers?.find(({ pay_to }) => pay_to)?.pay_to;
    const payTo = before ?? await createPayoutFor(wallet!, provider, (ask) => setAgain(() => ask));
    put(await publishService(valid, offer.id, payTo));
  });

  const some = offers !== undefined && offers.length > 0;
  return (
    <>
      {again && !silent && busy && <p className="notice signing">{busy.startsWith("publish") ? "Sign in your wallet to create the contract that pays you." : "Sign in your wallet to show that the account is yours. Nothing is paid."}<button type="button" className="quiet" onClick={again}>Open my wallet</button></p>}
      {error !== undefined && <p className="notice" role="alert">{explain(error, "en")}</p>}
      {token && !offers && error === undefined ? <p className="notice">Opening your services…</p> : (
        <>
          {some && !adding && <p><button type="button" className="button dark" onClick={() => setAdding(true)}>Sell another API</button></p>}
          {(!some || adding) && (
            <div className="build">
              <ListingForm
                title="Your API" initial={keptDraft()} provider={provider} busy={busy === "add"} action={wallet ? "Save it" : "Sign in and save it"}
                onType={keepDraft} onSave={add} onCancel={some ? () => setAdding(false) : undefined}
              />
              <How provider={provider} />
            </div>
          )}
          {offers?.map((offer) => (
            <OfferPanel
              key={offer.id} offer={offer} owner={wallet!.address} provider={provider} busy={busy}
              channels={channels.filter(({ product }) => product === offer.id)}
              hasPayout={Boolean(offer.pay_to ?? offers.find(({ pay_to }) => pay_to))}
              onPublish={() => void publish(offer)}
              onTest={(done) => void act(`test ${offer.id}`, async (valid) => {
                const { delivery, offer: next } = await testService(valid, offer.id);
                put(next);
                done(delivery);
              })}
              onChange={(listing, done) => void act(`change ${offer.id}`, async (valid) => { put(await changeService(valid, offer.id, listing)); done(); })}
              onRemove={() => void act(`remove ${offer.id}`, async (valid) => {
                await removeService(valid, offer.id);
                setOffers((all) => all?.filter(({ id }) => id !== offer.id));
              })}
            />
          ))}
          {!token && <p className="note">Already sell here? <button type="button" className="quiet" disabled={busy !== undefined} onClick={() => void act("open")}>{wallet ? "Show my services" : "Sign in"}</button></p>}
        </>
      )}
    </>
  );
}

function How({ provider }: { provider: Provider }) {
  return (
    <div className="aside">
      <section className="panel">
        <div className="panel-head"><h2>How you get paid</h2></div>
        <ol className="asks">
          <li data-done><i aria-hidden="true">1</i><div><h3>A developer calls your API here</h3><p>Their USDC is already locked in a contract on Stellar.</p></div></li>
          <li data-done><i aria-hidden="true">2</i><div><h3>Your API answers</h3><p>If it fails, nobody pays and you charge nothing.</p></div></li>
          <li data-done><i aria-hidden="true">3</i><div><h3>You get {100 - provider.payout.fee_bps / 100}%</h3><p>A contract that you create sends it to your account. QuarkPay keeps {percent(provider)}.</p></div></li>
        </ol>
      </section>
      <p className="note">Your API keeps its own keys. If it uses a model of another company, check that its terms let you sell what it answers.</p>
    </div>
  );
}

function ListingForm({ title, initial, provider, busy, action, onType, onSave, onCancel }: {
  title: string; initial: Draft; provider: Provider; busy: boolean; action: string;
  onType?: (draft: Draft) => void; onSave: (listing: Listing) => void; onCancel?: () => void;
}) {
  const [draft, setDraft] = useState(initial);
  const set = (next: Partial<Draft>) => {
    const whole = { ...draft, ...next };
    setDraft(whole);
    onType?.(whole);
  };
  const setRow = (index: number, next: Partial<Row>) => set({ rows: draft.rows.map((row, i) => (i === index ? { ...row, ...next } : row)) });
  const units = unitsOf(draft.price);
  const priced = units >= 1_000 && units <= UNITS;
  const save = (event: FormEvent) => {
    event.preventDefault();
    if (priced && !busy) onSave(listingOf(draft));
  };
  return (
    <form className="panel listing" onSubmit={save}>
      <div className="panel-head"><h2>{title}</h2>{onCancel && <button type="button" className="quiet" onClick={onCancel}>Cancel</button>}</div>
      <label><span>Name</span><input required maxLength={40} value={draft.name} placeholder="Company lookup" onChange={(event) => set({ name: event.target.value })} /></label>
      <label><span>What it does</span><input required maxLength={140} value={draft.about} placeholder="Finds a company by its tax number" onChange={(event) => set({ about: event.target.value })} /></label>
      <label><span>Kind</span>
        <select value={draft.kind} onChange={(event) => set({ kind: event.target.value as Kind })}>
          {Object.entries(KIND_NAMES).map(([kind, name]) => <option key={kind} value={kind}>{name}</option>)}
        </select>
      </label>
      <div className="address">
        <label><span>Method</span>
          <select value={draft.method} onChange={(event) => set({ method: event.target.value as Draft["method"] })}><option>GET</option><option>POST</option></select>
        </label>
        <label><span>Address of your API</span><input required type="url" value={draft.url} placeholder="https://api.example.com/company" onChange={(event) => set({ url: event.target.value })} /></label>
      </div>
      <fieldset>
        <legend>What the buyer sends</legend>
        <p className="note">{draft.method === "GET" ? "Each one goes in the address." : "They go as JSON."} We test your API with the examples.</p>
        {draft.rows.map((row, index) => (
          <div className="row" key={index}>
            <input required maxLength={40} pattern="[A-Za-z_][A-Za-z0-9_\-]*" title="Letters, numbers, - and _" aria-label={`Name of field ${index + 1}`} placeholder="tax_number" value={row.name} onChange={(event) => setRow(index, { name: event.target.value })} />
            <input required maxLength={500} aria-label={`Example of field ${index + 1}`} placeholder="Example: 900123456" value={row.example} onChange={(event) => setRow(index, { example: event.target.value })} />
            {draft.rows.length > 1 && <button type="button" className="quiet" aria-label={`Remove field ${index + 1}`} onClick={() => set({ rows: draft.rows.filter((_, i) => i !== index) })}>Remove</button>}
          </div>
        ))}
        {draft.rows.length < MAX_FIELDS && <button type="button" className="quiet" onClick={() => set({ rows: [...draft.rows, { name: "", example: "" }] })}>Add a field</button>}
      </fieldset>
      <label><span>Price of one call, in USDC</span><input required inputMode="decimal" value={draft.price} aria-invalid={!priced} onChange={(event) => set({ price: event.target.value })} /></label>
      <p className="note" aria-live="polite">{priced
        ? <>You get <b>{amount(shareOf(BigInt(units), provider), 7)} USDC</b> of each call. QuarkPay keeps {percent(provider)}.</>
        : "A price between 0.0001 and 1 USDC."}</p>
      <details open={draft.field !== "" || undefined}>
        <summary>Does your API say 200 when it fails?</summary>
        <p className="note">Name what a good answer has in its JSON. Without it, the buyer does not pay.</p>
        <div className="row">
          <input aria-label="Field of a good answer" placeholder="result.source" value={draft.field} onChange={(event) => set({ field: event.target.value })} />
          <input aria-label="Value of that field, if it is always the same" placeholder="Value (optional)" maxLength={100} value={draft.value} onChange={(event) => set({ value: event.target.value })} />
        </div>
      </details>
      <div><button type="submit" className="button dark" disabled={busy}>{busy ? "Saving it…" : action}</button></div>
    </form>
  );
}

function OfferPanel({ offer, owner, provider, channels, hasPayout, busy, onTest, onPublish, onChange, onRemove }: {
  offer: Offer; owner: string; provider: Provider; channels: Channel[]; hasPayout: boolean; busy?: string;
  onTest: (done: (delivery: Delivery) => void) => void; onPublish: () => void;
  onChange: (listing: Listing, done: () => void) => void; onRemove: () => void;
}) {
  const [changing, setChanging] = useState(false);
  const [sure, setSure] = useState(false);
  const [delivery, setDelivery] = useState<Delivery>();
  const is = (what: string) => busy === `${what} ${offer.id}`;
  const price = BigInt(offer.price);
  const sold = salesOf(channels).reduce((total, { blocks }) => total + blocks, 0);
  const earned = shareOf(sum(channels, ({ paid }) => paid), provider);
  if (changing) {
    return (
      <ListingForm
        title={`Change ${offer.name}`} initial={draftOf(offer)} provider={provider} busy={is("change")} action="Save the changes"
        onSave={(listing) => onChange(listing, () => { setChanging(false); setDelivery(undefined); })} onCancel={() => setChanging(false)}
      />
    );
  }
  const step = (number: number, done: boolean, title: string, body: ReactNode) => (
    <li data-open={!done || undefined} data-done={done || undefined}><i aria-hidden="true">{done ? "✓" : number}</i><div><h3>{title}</h3>{body}</div></li>
  );
  return (
    <section className="panel offer" aria-label={offer.name}>
      <div className="panel-head">
        <h2>{offer.name}</h2>
        <span className="pill" data-on={offer.published || undefined}>{offer.published ? "On sale" : offer.tested ? "Ready to publish" : "Not tested yet"}</span>
      </div>
      <p>{offer.about}</p>
      <p className="note"><code>{offer.id}</code> · {KIND_NAMES[offer.kind]} · {amount(price, 7)} USDC per call, you get {amount(shareOf(price, provider), 7)}</p>
      {offer.published ? (
        <p className="sold"><b>{sold}</b> {sold === 1 ? "call" : "calls"} sold · <b>{amount(earned, 7)} USDC</b> for you · <Link href={`/console/playground?kind=${offer.kind}`}>Try it as a buyer</Link></p>
      ) : (
        <ol className="asks">
          {step(1, offer.tested, "Show that the domain is yours", offer.tested ? undefined : (
            <><p>Serve this file at <code>{new URL("/.well-known/quarkpay.json", offer.url).href}</code></p><Code files={[{ name: "quarkpay.json", text: JSON.stringify({ account: owner }) }]} /></>
          ))}
          {step(2, offer.tested, "Test it", offer.tested ? undefined : (
            <><p>QuarkPay calls your API once with your examples.</p><button type="button" className="button dark" disabled={busy !== undefined} onClick={() => onTest(setDelivery)}>{is("test") ? "Testing it…" : "Test my API"}</button></>
          ))}
          {step(3, false, "Publish it", offer.tested ? (
            <>
              <p>{hasPayout ? "The contract that pays you already exists." : `You sign once to create the contract that pays you. Nobody can change it later, and it keeps ${percent(provider)} for QuarkPay.`}</p>
              <button type="button" className="button dark" disabled={busy !== undefined} onClick={onPublish}>{is("publish") ? "Publishing it…" : hasPayout ? "Publish" : "Sign and publish"}</button>
            </>
          ) : undefined)}
        </ol>
      )}
      {delivery && <><p className="note">Your API answered this, and a buyer gets the same:</p><pre className="delivered">{delivery.body.slice(0, 2_000)}</pre></>}
      <details>
        <summary>Only answer calls that paid</summary>
        <p className="note">Every call from QuarkPay has this header. Refuse the ones without it, and do not share it.</p>
        <Code files={[{ name: "Header", text: `x-quarkpay-token: ${offer.token}` }]} />
      </details>
      <p className="sure">
        {sure ? (
          <><span>It leaves the catalog now. Payments that are already yours are not lost.</span><button type="button" className="quiet" disabled={busy !== undefined} onClick={onRemove}>{is("remove") ? "Removing it…" : "Yes, remove it"}</button><button type="button" className="quiet" onClick={() => setSure(false)}>Keep it</button></>
        ) : (
          <><button type="button" className="quiet" disabled={busy !== undefined} onClick={() => setChanging(true)}>Change</button><button type="button" className="quiet" disabled={busy !== undefined} onClick={() => setSure(true)}>Remove</button>{offer.published && <span className="note">A change takes it off sale until you test it again.</span>}</>
        )}
      </p>
    </section>
  );
}
