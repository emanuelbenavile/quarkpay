import { lazy, type ReactNode, Suspense, useMemo, useState } from "react";
import { Backdrop } from "./backdrop.tsx";
import { KIND_NAMES } from "./catalog.ts";
import { Logotype } from "./brand.tsx";
import { Legend, StackedBars } from "./chart.tsx";
import { amount, blocksOf, type Channel, links, modelOf, type Snapshot, short, type State, sum, useSnapshot, when } from "./data.ts";
import { explain } from "./errors.ts";
import { Funds, type Money } from "./funds.tsx";
import { useGuest } from "./guest.ts";
import type { Wallet } from "./network.ts";
import { Payment } from "./payment.tsx";
import { Projects } from "./projects.tsx";
import { Link, navigate } from "./router.tsx";
import { Sell } from "./sell.tsx";
import { median, useRuns } from "./runs.ts";
import { TakeBack } from "./takeback.tsx";
import { chartOf, type Period, PERIODS, salesOf, totalsOf, type View, viewOf } from "./usage.ts";
import { byPrivy, PRIVY, useWallet, type Way } from "./wallet.ts";

// It brings the whole Stellar SDK. The rest of the console only reads.
const Playground = lazy(() => import("./playground.tsx").then(({ Playground }) => ({ default: Playground })));
const GuestPlayground = lazy(() => import("./playground.tsx").then(({ GuestPlayground }) => ({ default: GuestPlayground })));

/** Without a session the wallet is the test account, and there is none until the first question. */
interface PageProps { snapshot: Snapshot; wallet?: Wallet }

const PAGES: Record<string, { title: string; about: string; page: (props: PageProps & { money?: Money }) => ReactNode; private?: boolean }> = {
  "/console": { title: "Overview", about: "Payments for AI and API calls, read from Stellar testnet.", page: Overview, private: true },
  "/console/playground": { title: "Playground", about: "Pick something, call it and pay only for what arrives.", page: ({ snapshot, wallet, money }) => <Playground provider={snapshot.provider} wallet={wallet!} money={money!} /> },
  "/console/usage": { title: "Usage", about: "What was sold, how much of each deposit was used and what the network charged.", page: Usage, private: true },
  "/console/models": { title: "Catalog", about: "Every model and service that you can pay for, with its price.", page: Models },
  "/console/payments": { title: "Payments", about: "Open one to see how each block was paid, and check it yourself.", page: Payments },
  "/console/api": { title: "Add to your app", about: "Your app keeps its OpenAI client and pays for each block as it arrives.", page: Projects },
  "/console/services": { title: "Sell your API", about: "Other developers pay you in USDC for each call that works.", page: Sell },
};

export function Console({ path }: { path: string }) {
  const project = /^\/console\/api\/([0-9a-f]{16})$/.exec(path)?.[1];
  // Whoever adds it is waiting for the first payment.
  const { snapshot, error } = useSnapshot(project ? 5_000 : undefined);
  const { session, wallet, connect, disconnect } = useWallet();
  // Anyone with its link can open a payment, so it does not ask to sign in.
  const payment = /^\/console\/payments\/([0-9a-f]{64})$/.exec(path)?.[1];
  const current = PAGES[payment ? "/console/payments" : project ? "/console/api" : path] ?? PAGES["/console"]!;
  const signedIn = session.status === "in" && wallet ? { session, wallet } : undefined;
  const guest = useGuest();
  const [signingIn, setSigningIn] = useState(false);
  // Google comes back to this page while the session is still being opened.
  const atTheGate = session.status === "out" && (signingIn || session.busy !== undefined || session.error !== undefined);
  if (!signedIn && !payment && (current.private || atTheGate)) {
    return <Gate {...(session.status === "out" && session)} connect={connect} onGuest={() => { setSigningIn(false); disconnect(); navigate("/console/playground"); }} />;
  }
  const lent = current.title === "Playground" && !signedIn;
  const trouble = error !== undefined && <p className="notice" role="alert">{explain(error, "en")} The console tries again every few seconds.</p>;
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
        {signedIn && (
          <div className="account">
            <a href={links.account(signedIn.wallet.address)} title={signedIn.wallet.address}>{short(signedIn.wallet.address)}</a>
            <button type="button" onClick={() => { setSigningIn(false); disconnect(); }}>Sign out</button>
          </div>
        )}
        <p>Stellar testnet<br /><a href={snapshot && links.contract(snapshot.provider.contract)}>See the contract</a></p>
      </aside>
      <main>
        {payment ? <Payment key={payment} id={payment} snapshot={snapshot}>{trouble}</Payment> : (
          <>
            {!project && <header>
              <div>
                <h1>{current.title}</h1>
                <p>{current.about}</p>
              </div>
              {current.page === Overview && <Link href="/console/playground" className="button dark">Open playground</Link>}
              {lent && (
                <div className="lent">
                  <span>Test account{guest.balance !== undefined && `, ${amount(guest.balance)} USDC`}</span>
                  <button type="button" className="quiet" onClick={() => setSigningIn(true)}>Use my wallet</button>
                </div>
              )}
            </header>}
            {trouble}
            {signedIn && !signedIn.session.testnet && <p className="notice" role="alert">{signedIn.session.account.name} is on another network. Switch it to Testnet to ask or to take money back.</p>}
            {!snapshot ? !error && <p className="notice">Reading the network…</p> : lent ? (
              <Suspense fallback={<p className="notice">Opening…</p>}>
                <GuestPlayground provider={snapshot.provider} guest={guest} />
              </Suspense>
            ) : current.page === Projects ? (
              <Projects
                key={signedIn?.wallet.address} id={project} snapshot={snapshot} wallet={signedIn?.wallet}
                silent={signedIn && byPrivy(signedIn.session.account.id)} onSignIn={() => setSigningIn(true)}
              />
            ) : current.page === Sell ? (
              <Sell
                key={signedIn?.wallet.address} snapshot={snapshot} wallet={signedIn?.wallet}
                silent={signedIn && byPrivy(signedIn.session.account.id)} onSignIn={() => setSigningIn(true)}
              />
            ) : !signedIn ? <current.page snapshot={snapshot} wallet={guest.wallet} /> : (
              <Funds key={signedIn.wallet.address} wallet={signedIn.wallet} silent={byPrivy(signedIn.session.account.id)} always={current.title === "Playground"}>
                {(money) => (
                  <Suspense fallback={<p className="notice">Opening…</p>}>
                    <current.page snapshot={snapshot} wallet={signedIn.wallet} money={money} />
                  </Suspense>
                )}
              </Funds>
            )}
          </>
        )}
      </main>
    </div>
  );
}

/** Google's own mark, in its own colors, as its sign-in rules ask. */
const GoogleMark = () => (
  <svg viewBox="0 0 48 48" width="20" height="20" aria-hidden="true">
    <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
    <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
    <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
    <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
  </svg>
);

const EthereumMark = () => (
  <svg viewBox="0 0 256 417" width="13" height="20" aria-hidden="true">
    <path fill="#343434" d="M127.9 0v287.9l127.9-75.6z" />
    <path fill="#8c8c8c" d="M127.9 0L0 212.3l127.9 75.6z" />
    <path fill="#3c3c3b" d="M127.9 312.2v104.7L256 236.6z" />
    <path fill="#8c8c8c" d="M127.9 416.9V312.2L0 236.6z" />
    <path fill="#141414" d="M127.9 287.9l127.9-75.6-127.9-58.1z" />
    <path fill="#393939" d="M0 212.3l127.9 75.6V154.2z" />
  </svg>
);

const SolanaMark = () => (
  <svg viewBox="0 0 398 312" width="20" height="16" aria-hidden="true">
    <linearGradient id="solana" gradientUnits="userSpaceOnUse" x1="361" y1="-37" x2="141" y2="384">
      <stop offset="0" stopColor="#00ffa3" /><stop offset="1" stopColor="#dc1fff" />
    </linearGradient>
    <path fill="url(#solana)" d="M64.6 237.9c2.4-2.4 5.7-3.8 9.2-3.8h317.4c5.8 0 8.7 7 4.6 11.1l-62.7 62.7c-2.4 2.4-5.7 3.8-9.2 3.8H6.5c-5.8 0-8.7-7-4.6-11.1zM64.6 3.8C67.1 1.4 70.4 0 73.8 0h317.4c5.8 0 8.7 7 4.6 11.1l-62.7 62.7c-2.4 2.4-5.7 3.8-9.2 3.8H6.5c-5.8 0-8.7-7-4.6-11.1zM333.1 120.1c-2.4-2.4-5.7-3.8-9.2-3.8H6.5c-5.8 0-8.7 7-4.6 11.1l62.7 62.7c2.4 2.4 5.7 3.8 9.2 3.8h317.4c5.8 0 8.7-7 4.6-11.1z" />
  </svg>
);

function Gate({ busy, error, connect, onGuest }: { busy?: Way; error?: string; connect: (way: Way) => void; onGuest: () => void }) {
  return (
    <div className="gate">
      <Backdrop />
      <main>
        <Link href="/" className="brand" aria-label="QuarkPay"><Logotype /></Link>
        <h1>Sign in to the console</h1>
        <p>Your deposits, your payments and what comes back to you live in a Stellar account. {PRIVY
          ? "Bring your own, or get one when you sign in."
          : "Connecting shares its address and nothing else."}</p>
        <div className="ways">
          {PRIVY && (
            <>
              <button type="button" className="button dark" disabled={busy !== undefined} onClick={() => connect("google")}>
                <GoogleMark />{busy === "google" ? "Signing in…" : "Continue with Google"}
              </button>
              <p className="or">or</p>
            </>
          )}
          <button type="button" className="button stellar" disabled={busy !== undefined} onClick={() => connect("wallet")}>
            <img src="/stellar-white.png" alt="" />{busy === "wallet" ? "Choose your wallet" : PRIVY ? "Connect a Stellar wallet" : "Connect wallet"}
          </button>
          {PRIVY && (
            <>
              <button type="button" className="button second short" disabled={busy !== undefined} onClick={() => connect("other")}>
                <EthereumMark /><SolanaMark />{busy === "other" ? "Choose your wallet" : "Ethereum or Solana"}
              </button>
              <p className="note">MetaMask, Phantom and more. You sign a message and get a Stellar wallet. Your money there stays there.</p>
            </>
          )}
        </div>
        {error && <p role="alert">{error}</p>}
        <button type="button" className="quiet" onClick={onGuest}>Try it with a test account</button>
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
function useView({ snapshot, wallet }: PageProps): [View, ReactNode] {
  const address = wallet?.address;
  const [period, setPeriod] = useState<Period>("7d");
  const [chosen, setChosen] = useState<"all" | "mine">();
  const mine = useMemo(
    () => new Set(snapshot.channels.filter(({ buyer }) => buyer === address).map(({ id }) => id)), [snapshot, address],
  );
  const whose = chosen ?? (mine.size ? "mine" : "all");
  const view = useMemo(() => viewOf(snapshot, period, whose === "mine" ? mine : undefined), [snapshot, period, whose, mine]);
  return [view, (
    <div className="filters">
      <Choice label="Payments" options={{ mine: "Yours", all: "Everyone" }} value={whose} onChange={setChosen} />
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
        <div className="panel-head"><h2>Latest payments</h2><Link href="/console/payments">See all payments</Link></div>
        <PaymentTable channels={view.channels.slice(0, 6)} snapshot={snapshot} wallet={wallet} />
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
  const groups = [...[...view.provider.models, ...view.provider.services].map(({ id, name }) => ({ id, name })), { id: undefined, name: "Other providers" }]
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
            <thead><tr><th>Sold</th><th className="number">Payments</th><th className="number">Blocks</th><th className="number">Deposited</th><th className="number">Paid</th><th>Used</th></tr></thead>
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
        ) : <p className="nothing">Nobody paid for anything in this period.</p>}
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

function PaymentTable({ channels, snapshot, wallet }: PageProps & { channels: Channel[] }) {
  const runs = useRuns();
  if (!channels.length) return <p className="nothing">Your payments will show up here. <Link href="/console/playground">Ask your first question</Link></p>;
  return (
    <div className="scroll">
      <table>
        <thead><tr><th>Payment</th><th>Question</th><th>Model</th><th>State</th><th>Blocks paid</th><th className="number">Deposit, USDC</th><th className="number">Paid, USDC</th><th>Opened</th></tr></thead>
        <tbody>
          {channels.map((channel) => (
            <tr key={channel.id}>
              <td><Link href={`/console/payments/${channel.id}`} title={channel.id}>{channel.id.slice(0, 4)}</Link></td>
              <td><Asked texts={runs.flatMap((run) => (run.channel === channel.id && run.text) || [])} /></td>
              <td>{modelOf(channel, snapshot.provider)?.name ?? "Other provider"}</td>
              <td><span className={`state ${channel.state}`}>{STATES[channel.state]}</span>
                {channel.state === "refundable" && channel.buyer === wallet?.address && <TakeBack channel={channel.id} contract={snapshot.provider.contract} wallet={wallet} lang="en" busy="Taking it back" />}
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

/** Only the browser that asked knows it. A deposit can pay for several questions. */
function Asked({ texts: [last, ...rest] }: { texts: string[] }) {
  if (!last) return <span className="note">Private</span>;
  return <><span className="question" title={last}>{last}</span>{rest.length > 0 && <span className="note"> and {rest.length} more</span>}</>;
}

const PAGE = 25;

function Payments({ snapshot, wallet }: PageProps) {
  const [whose, setWhose] = useState<"all" | "mine">("all");
  const [state, setState] = useState<State | "all">("all");
  const [count, setCount] = useState(PAGE);
  const channels = snapshot.channels.filter((channel) => (state === "all" || channel.state === state) && (whose === "all" || channel.buyer === wallet?.address));
  return (
    <>
      <div className="filters">
        <Choice label="Payments" options={{ mine: "Yours", all: "Everyone" }} value={whose} onChange={(next) => { setWhose(next); setCount(PAGE); }} />
        <Choice label="State" options={{ all: "All", ...STATES }} value={state} onChange={(next) => { setState(next); setCount(PAGE); }} />
      </div>
      <section className="panel">
        <PaymentTable channels={channels.slice(0, count)} snapshot={snapshot} wallet={wallet} />
        {channels.length > count && <button type="button" className="quiet" onClick={() => setCount(count + PAGE)}>Show {Math.min(PAGE, channels.length - count)} more</button>}
      </section>
    </>
  );
}

function Models({ snapshot: { provider, channels } }: { snapshot: Snapshot }) {
  const soldOf = (id: string) => salesOf(channels.filter((channel) => modelOf(channel, provider)?.id === id)).reduce((total, { blocks }) => total + blocks, 0);
  return (
    <>
      {provider.services.length > 0 && (
        <section className="panel">
          <div className="panel-head"><h2>Paid by the call</h2><Link href="/console/services">Sell your API here</Link></div>
          <div className="scroll">
            <table>
              <thead><tr><th>Service</th><th>Kind</th><th>Sold by</th><th className="number">Price per call, USDC</th><th className="number">Calls sold</th><th><span className="unseen">Try it</span></th></tr></thead>
              <tbody>
                {provider.services.map((service) => (
                  <tr key={service.id}>
                    <td title={service.about}>{service.name}<br /><code>{service.id}</code></td>
                    <td>{KIND_NAMES[service.kind]}</td>
                    <td>{service.by ?? "QuarkPay"}</td>
                    <td className="number">{amount(BigInt(service.price_per_block), 7)}</td>
                    <td className="number">{soldOf(service.id)}</td>
                    <td><Link href={`/console/playground?kind=${service.kind}`}>Try it</Link></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="note">A call that fails costs nothing. Services with a domain are sold by others, who proved that the domain is theirs.</p>
        </section>
      )}
      <section className="panel">
        <div className="panel-head"><h2>Text, paid by the block</h2></div>
        <table>
          <thead><tr><th>Model</th><th>Name in the API</th><th className="number">Price per block, USDC</th><th className="number">Blocks sold</th></tr></thead>
          <tbody>
            {provider.models.map((model) => (
              <tr key={model.id}>
                <td>{model.name}</td>
                <td><code>{model.id}</code></td>
                <td className="number">{amount(BigInt(model.price_per_block))}</td>
                <td className="number">{soldOf(model.id)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="note">A block has up to {provider.tokens_per_block} tokens. These are test prices. The contract accepts any price from 0.0000001 USDC per block.</p>
      </section>
      <section className="panel">
        <div className="panel-head"><h2>Parameters</h2></div>
        <table>
          <thead><tr><th>Name</th><th>What it does</th><th>Values</th></tr></thead>
          <tbody>
            <tr><td><code>max_blocks</code></td><td>In a quote, the blocks that the deposit pays for. In a question, the longest answer you want.</td><td>1 to {provider.max_channel_blocks} in a quote, 1 to {provider.max_blocks} in a question</td></tr>
            <tr><td><code>seconds</code></td><td>Time until you can recover what was not used.</td><td>120 to 3600, default 900</td></tr>
            <tr><td><code>temperature</code></td><td>Low repeats the likely words, high varies more.</td><td>0 to 2, default 0.6</td></tr>
          </tbody>
        </table>
      </section>
    </>
  );
}
