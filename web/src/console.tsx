import { lazy, type ReactNode, Suspense, useMemo, useState } from "react";
import { Backdrop } from "./backdrop.tsx";
import { Logotype } from "./brand.tsx";
import { Legend, StackedBars } from "./chart.tsx";
import { amount, blocksOf, type Channel, links, modelOf, type Snapshot, short, type State, sum, useSnapshot, when } from "./data.ts";
import type { Wallet } from "./network.ts";
import { Link } from "./router.tsx";
import { median, useRuns } from "./runs.ts";
import { chartOf, type Period, PERIODS, salesOf, totalsOf, type View, viewOf } from "./usage.ts";
import { useWallet } from "./wallet.ts";

// It brings the whole Stellar SDK. The rest of the console only reads.
const Playground = lazy(() => import("./playground.tsx").then(({ Playground }) => ({ default: Playground })));

interface PageProps { snapshot: Snapshot; wallet: Wallet }

const PAGES: Record<string, { title: string; about: string; page: (props: PageProps) => ReactNode }> = {
  "/console": { title: "Overview", about: "Payments for AI answers, read from Stellar testnet.", page: Overview },
  "/console/playground": { title: "Playground", about: "Ask with your own wallet. Every block you pay for is a real payment on testnet.", page: (props) => <Playground {...props} /> },
  "/console/usage": { title: "Usage", about: "What was sold, how much of each deposit was used and what the network charged.", page: Usage },
  "/console/models": { title: "Models", about: "What this provider sells, and the parameters it accepts.", page: Models },
  "/console/channels": { title: "Channels", about: "One deposit per answer. Every row can be checked on Stellar.", page: Channels },
  "/console/api": { title: "API", about: "Five requests to ask, pay and read an answer.", page: Api },
};

export function Console({ path }: { path: string }) {
  const { snapshot, error } = useSnapshot();
  const { session, wallet, connect, disconnect } = useWallet();
  const current = PAGES[path] ?? PAGES["/console"]!;
  if (session.status !== "in" || !wallet) {
    const { busy, error } = session.status === "out" ? session : { busy: true };
    return <Gate checking={session.status === "checking"} busy={busy} error={error} connect={connect} />;
  }
  return (
    <div className="console">
      <Backdrop />
      <aside>
        <Link href="/" className="brand" aria-label="QuarkPay"><Logotype /></Link>
        <nav aria-label="Console">
          {Object.entries(PAGES).map(([href, { title }]) => (
            <Link key={href} href={href} aria-current={current.title === title ? "page" : undefined}>{title}</Link>
          ))}
        </nav>
        <div className="account">
          <a href={links.account(wallet.address)} title={wallet.address}>{short(wallet.address)}</a>
          <button type="button" onClick={disconnect}>Sign out</button>
        </div>
        <p>Stellar testnet<br /><a href={snapshot && links.contract(snapshot.provider.contract)}>See the contract</a></p>
      </aside>
      <main>
        <header>
          <div>
            <h1>{current.title}</h1>
            <p>{current.about}</p>
          </div>
          {current.page === Overview && <Link href="/console/playground" className="button dark">Open playground</Link>}
        </header>
        {error && <p className="notice" role="alert">The server did not answer ({error}). Trying again in a few seconds.</p>}
        {!session.testnet && <p className="notice" role="alert">Freighter is on another network. Switch it to Testnet to ask or to take money back.</p>}
        {snapshot ? (
          <Suspense fallback={<p className="notice">Opening…</p>}>
            <current.page key={wallet.address} snapshot={snapshot} wallet={wallet} />
          </Suspense>
        ) : !error && <p className="notice">Reading the network…</p>}
      </main>
    </div>
  );
}

function Gate({ checking, busy = false, error, connect }: { checking: boolean; busy?: boolean; error?: string; connect: () => void }) {
  return (
    <div className="gate">
      <Backdrop />
      <main>
        <Link href="/" className="brand" aria-label="QuarkPay"><Logotype /></Link>
        <h1>Sign in with your wallet</h1>
        <p>Your deposits, your payments and what comes back to you live in your Stellar account. Connecting shares your address and nothing else.</p>
        <button type="button" className="button dark" disabled={busy} onClick={connect}>{checking ? "Looking for your wallet" : busy ? "Accept it in Freighter" : "Connect Freighter"}</button>
        {error && <p role="alert">{error}</p>}
        <p className="note">
          No Freighter yet? <a href="https://www.freighter.app/">Install it</a> and choose Testnet, or <Link href="/demo">try the demo</Link>, which
          pays with borrowed test money and needs no wallet.
        </p>
      </main>
    </div>
  );
}

function Choice<T extends string>({ label, options, value, onChange }: {
  label: string; options: Record<T, string>; value: T; onChange: (value: T) => void;
}) {
  return (
    <div className="choice" role="group" aria-label={label}>
      {(Object.keys(options) as T[]).map((option) => (
        <button key={option} type="button" aria-pressed={option === value} onClick={() => onChange(option)}>{options[option]}</button>
      ))}
    </div>
  );
}

/** The view opens on the channels of the wallet, or on everyone's while it has none. */
function useView({ snapshot, wallet: { address } }: PageProps): [View, ReactNode] {
  const [period, setPeriod] = useState<Period>("7d");
  const [chosen, setChosen] = useState<"all" | "mine">();
  const mine = useMemo(
    () => new Set(snapshot.channels.filter(({ buyer }) => buyer === address).map(({ id }) => id)), [snapshot, address],
  );
  const whose = chosen ?? (mine.size ? "mine" : "all");
  const view = useMemo(() => viewOf(snapshot, period, whose === "mine" ? mine : undefined), [snapshot, period, whose, mine]);
  return [view, (
    <div className="filters">
      <Choice label="Channels" options={{ mine: "Yours", all: "Everyone" }} value={whose} onChange={setChosen} />
      <Choice label="Period" options={PERIODS} value={period} onChange={setPeriod} />
    </div>
  )];
}

function Figure({ label, value, unit, note }: { label: string; value: string; unit?: string; note: string }) {
  return (
    <div>
      <dt>{label}</dt>
      <dd><strong>{value}</strong>{unit && <span>{unit}</span>}</dd>
      <dd className="note">{note}</dd>
    </div>
  );
}

function BlocksChart({ view }: { view: View }) {
  const { series, bars } = chartOf(view);
  const empty = bars.every(({ values }) => values.every((value) => !value));
  return (
    <section className="panel">
      <div className="panel-head"><h2>Blocks paid</h2><Legend series={series} /></div>
      {empty ? <p className="nothing">Nobody paid for a block in this period.</p> : (
        <>
          <StackedBars series={series} bars={bars} unit="Blocks paid" />
          <details>
            <summary>See as a table</summary>
            <table>
              <thead><tr><th>Time</th>{series.map(({ name }) => <th key={name} className="number">{name}</th>)}</tr></thead>
              <tbody>
                {bars.filter(({ values }) => values.some(Boolean)).map(({ title, values }) => (
                  <tr key={title}><td>{title}</td>{values.map((value, i) => <td key={i} className="number">{value}</td>)}</tr>
                ))}
              </tbody>
            </table>
          </details>
        </>
      )}
    </section>
  );
}

function Overview({ snapshot, wallet }: PageProps) {
  const [view, filters] = useView({ snapshot, wallet });
  const { paid, returned, waiting, blocks, sales, fees } = totalsOf(view);
  const size = view.provider.tokens_per_block;
  return (
    <>
      {filters}
      <dl className="figures">
        <Figure label="Paid for answers" value={amount(paid)} unit="USDC" note={`${sales.length} payments`} />
        <Figure label="Returned to buyers" value={amount(returned)} unit="USDC" note={waiting ? `${amount(waiting)} more can be recovered now` : "Nothing left to recover"} />
        <Figure label="Tokens unlocked" value={`${(blocks * size).toLocaleString("en-US")}`} note={`At most, in ${blocks} blocks of up to ${size}`} />
        <Figure label="Network fees" value={amount(fees, 3)} unit="XLM" note={`${view.events.length} transactions on Stellar`} />
      </dl>
      <div className="split">
        <BlocksChart view={view} />
        <Measured />
      </div>
      <section className="panel">
        <div className="panel-head"><h2>Latest channels</h2><Link href="/console/channels">See all channels</Link></div>
        <ChannelTable channels={view.channels.slice(0, 6)} snapshot={snapshot} wallet={wallet} />
      </section>
    </>
  );
}

/** Things that never reach the network, so only this browser knows them. */
function Measured() {
  const runs = useRuns();
  const key = median(runs.flatMap(({ keyMs }) => keyMs));
  const first = median(runs.flatMap(({ firstBlockMs }) => firstBlockMs ?? []));
  const cheats = runs.filter(({ cheat }) => cheat).length;
  const rated = runs.filter(({ useful }) => useful !== undefined);
  const seconds = (ms: number | undefined) => (ms === undefined ? "No data yet" : `${(ms / 1_000).toFixed(2)} s`);
  return (
    <section className="panel measured">
      <div className="panel-head"><h2>Measured in this browser</h2></div>
      <dl>
        <div><dt>First block arrives in</dt><dd>{seconds(first)}</dd></div>
        <div><dt>Block opens after paying in</dt><dd>{seconds(key)}</dd></div>
        <div><dt>Cheats stopped</dt><dd>{cheats || "None tried"}</dd></div>
        <div><dt>Answers you found useful</dt><dd>{rated.length ? `${rated.filter(({ useful }) => useful).length} of ${rated.length}` : "None rated"}</dd></div>
      </dl>
      <p className="note">Typical times are medians. This data stays in your browser.</p>
    </section>
  );
}

const FEE_ROWS = { opened: "Open a channel", key_revealed: "Collect with a key", recovered: "Recover the rest" } as const;

function Usage(props: PageProps) {
  const { snapshot } = props;
  const [view, filters] = useView(props);
  const opened = view.channels.filter(({ openedAt }) => openedAt >= view.from);
  const groups = [...view.provider.models.map(({ id, name }) => ({ id, name })), { id: undefined, name: "Other providers" }]
    .map(({ id, name }) => ({ name, channels: opened.filter((channel) => modelOf(channel, view.provider)?.id === id) }))
    .filter(({ channels }) => channels.length);
  return (
    <>
      {filters}
      <BlocksChart view={view} />
      <section className="panel">
        <div className="panel-head"><h2>Deposits used</h2></div>
        {groups.length ? (
          <table>
            <thead><tr><th>Model</th><th className="number">Channels</th><th className="number">Blocks</th><th className="number">Deposited</th><th className="number">Paid</th><th>Used</th></tr></thead>
            <tbody>
              {groups.map(({ name, channels }) => {
                const deposit = sum(channels, (channel) => channel.deposit);
                const paid = sum(channels, (channel) => channel.paid);
                return (
                  <tr key={name}>
                    <td>{name}</td>
                    <td className="number">{channels.length}</td>
                    <td className="number">{salesOf(channels).reduce((total, { blocks }) => total + blocks, 0)}</td>
                    <td className="number">{amount(deposit)}</td>
                    <td className="number">{amount(paid)}</td>
                    <td><Meter part={Number(paid)} whole={Number(deposit)} text={`${Math.round((100 * Number(paid)) / Number(deposit))}%`} /></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        ) : <p className="nothing">Nobody opened a channel in this period.</p>}
      </section>
      <section className="panel">
        <div className="panel-head"><h2>What Stellar charged</h2></div>
        <table>
          <thead><tr><th>Transaction</th><th className="number">Count</th><th className="number">Typical fee, XLM</th><th className="number">Total, XLM</th></tr></thead>
          <tbody>
            {(Object.keys(FEE_ROWS) as (keyof typeof FEE_ROWS)[]).map((type) => {
              const fees = view.events.filter((event) => event.type === type).flatMap(({ fee }) => fee ?? []);
              return (
                <tr key={type}>
                  <td>{FEE_ROWS[type]}</td>
                  <td className="number">{fees.length}</td>
                  <td className="number">{fees.length ? amount(median(fees)!, 5) : "0"}</td>
                  <td className="number">{amount(fees.reduce((a, b) => a + b, 0), 5)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
        <p className="note">Paying for more blocks does not cost more: vouchers travel outside the network and one transaction collects them all.</p>
      </section>
    </>
  );
}

function Meter({ part, whole, text }: { part: number; whole: number; text: string }) {
  return <span className="meter"><span aria-hidden="true"><i style={{ width: `${whole ? (100 * part) / whole : 0}%` }} /></span>{text}</span>;
}

const STATES: Record<State, string> = { open: "Open", used: "Used in full", refundable: "Can be recovered", returned: "Returned" };

/** Only the buyer can take the rest back, and only once the deadline has passed. */
function TakeBack({ channel, contract, wallet }: { channel: Channel; contract: string; wallet: Wallet }) {
  const [status, setStatus] = useState<{ busy?: boolean; tx?: string; error?: string }>({});
  const takeBack = async () => {
    setStatus({ busy: true });
    try {
      const { recover } = await import("./buyer.ts");
      setStatus({ tx: (await recover(wallet, contract, channel.id)).tx });
    } catch (error) {
      setStatus({ error: error instanceof Error ? error.message : String(error) });
    }
  };
  if (status.tx) return <a href={links.tx(status.tx)}>Back in your account</a>;
  return (
    <>
      <button type="button" className="quiet" disabled={status.busy} onClick={takeBack}>{status.busy ? "Sign it in Freighter" : "Take it back"}</button>
      {status.error && <span className="note" role="alert">{status.error}</span>}
    </>
  );
}

function ChannelTable({ channels, snapshot, wallet }: PageProps & { channels: Channel[] }) {
  if (!channels.length) return <p className="nothing">No channels here yet. <Link href="/console/playground">Ask something in the playground</Link> to open one.</p>;
  return (
    <div className="scroll">
      <table>
        <thead><tr><th>Channel</th><th>Model</th><th>State</th><th>Blocks paid</th><th className="number">Deposit, USDC</th><th className="number">Paid, USDC</th><th>Opened</th></tr></thead>
        <tbody>
          {channels.map((channel) => (
            <tr key={channel.id}>
              <td><a href={links.tx(channel.claims.at(-1)?.tx ?? channel.openTx)} title={channel.id}>{short(channel.id)}</a></td>
              <td>{modelOf(channel, snapshot.provider)?.name ?? "Other provider"}</td>
              <td><span className={`state ${channel.state}`}>{STATES[channel.state]}</span>
                {channel.state === "refundable" && channel.buyer === wallet.address && <TakeBack channel={channel} contract={snapshot.provider.contract} wallet={wallet} />}
              </td>
              <td><Meter part={blocksOf(channel)} whole={channel.maxBlocks} text={`${blocksOf(channel)} of ${channel.maxBlocks}`} /></td>
              <td className="number">{amount(channel.deposit)}</td>
              <td className="number">{amount(channel.paid)}</td>
              <td>{when(channel.openedAt)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

const PAGE = 25;

function Channels({ snapshot, wallet }: PageProps) {
  const [whose, setWhose] = useState<"all" | "mine">("all");
  const [state, setState] = useState<State | "all">("all");
  const [count, setCount] = useState(PAGE);
  const channels = snapshot.channels.filter((channel) => (state === "all" || channel.state === state) && (whose === "all" || channel.buyer === wallet.address));
  return (
    <>
      <div className="filters">
        <Choice label="Channels" options={{ mine: "Yours", all: "Everyone" }} value={whose} onChange={(next) => { setWhose(next); setCount(PAGE); }} />
        <Choice label="State" options={{ all: "All", ...STATES }} value={state} onChange={(next) => { setState(next); setCount(PAGE); }} />
      </div>
      <section className="panel">
        <ChannelTable channels={channels.slice(0, count)} snapshot={snapshot} wallet={wallet} />
        {channels.length > count && <button type="button" className="quiet" onClick={() => setCount(count + PAGE)}>Show {Math.min(PAGE, channels.length - count)} more</button>}
      </section>
    </>
  );
}

function Models({ snapshot: { provider, channels } }: { snapshot: Snapshot }) {
  return (
    <>
      <section className="panel">
        <table>
          <thead><tr><th>Model</th><th>Name in the API</th><th className="number">Price per block, USDC</th><th className="number">Blocks sold</th></tr></thead>
          <tbody>
            {provider.models.map((model) => {
              const sold = salesOf(channels.filter((channel) => modelOf(channel, provider)?.id === model.id));
              return (
                <tr key={model.id}>
                  <td>{model.name}</td>
                  <td><code>{model.id}</code></td>
                  <td className="number">{amount(BigInt(model.price_per_block))}</td>
                  <td className="number">{sold.reduce((total, { blocks }) => total + blocks, 0)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
        <p className="note">A block has up to {provider.tokens_per_block} tokens. These are test prices. The contract accepts any price from 0.0000001 USDC per block.</p>
      </section>
      <section className="panel">
        <div className="panel-head"><h2>Parameters</h2></div>
        <table>
          <thead><tr><th>Name</th><th>What it does</th><th>Values</th></tr></thead>
          <tbody>
            <tr><td><code>max_blocks</code></td><td>The longest answer you are willing to pay for. It sets the deposit.</td><td>1 to {provider.max_blocks}</td></tr>
            <tr><td><code>seconds</code></td><td>Time until you can recover what was not used.</td><td>120 to 3600, default 900</td></tr>
            <tr><td><code>temperature</code></td><td>Low repeats the likely words, high varies more.</td><td>0 to 2, default 0.6</td></tr>
          </tbody>
        </table>
      </section>
    </>
  );
}

function Api({ snapshot: { provider } }: { snapshot: Snapshot }) {
  const base = location.origin;
  const post = (path: string, body: string) => `curl ${base}${path} \\\n  -H 'content-type: application/json' \\\n  -d '${body}'`;
  const requests = [
    ["See the models and prices", `curl ${base}/provider`],
    ["Ask for a quote", post("/quotes", `{"model":"${provider.models[0]!.id}","max_blocks":4}`)],
    ["Ask the question, after opening the channel on Stellar", post("/answers/ANCHOR", `{"quote":QUOTE,"channel":"CHANNEL_ID","messages":[{"role":"user","content":"Why is the sky blue?"}]}`)],
    ["Pay for a block and get its key", post("/answers/ANCHOR/vouchers", `{"blocks":1,"signature":"SIGNATURE"}`)],
    ["Read every channel event", `curl ${base}/channels`],
  ];
  return (
    <>
      <ol className="requests">
        {requests.map(([title, code]) => <li key={title} className="panel"><div className="panel-head"><h2>{title}</h2><Copy text={code!} /></div><pre><code>{code}</code></pre></li>)}
      </ol>
      <p className="note">The first two and the last work as they are. The others need a channel: <a href={`${links.code}/blob/main/scripts/testnet-worker.ts`}>this script</a> opens one and goes through the whole answer.</p>
    </>
  );
}

function Copy({ text }: { text: string }) {
  const [done, setDone] = useState(false);
  const copy = async () => {
    await navigator.clipboard.writeText(text);
    setDone(true);
    setTimeout(() => setDone(false), 2_000);
  };
  return <button type="button" className="quiet" onClick={copy}>{done ? "Copied" : "Copy"}</button>;
}
