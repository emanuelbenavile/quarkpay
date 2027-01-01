import { type FormEvent, type ReactNode, useEffect, useRef, useState } from "react";
import { Code, type Tab, Tabs } from "./code.tsx";
import { Copy } from "./copy-button.tsx";
import { type Model, productOf } from "./catalog.ts";
import { amount, blocksOf, type Channel, getJson, links, type Provider, type Snapshot, short, type State, sum, when } from "./data.ts";
import type { PaymentRecord } from "./check.ts";
import { explain } from "./errors.ts";
import type { Wallet } from "./network.ts";
import { Reference } from "./reference.tsx";
import { Link, navigate } from "./router.tsx";
import {
  addAccount, addProject, changeProject, type How, listProjects, network, type Plan, type Project, removeProject, SignedOut, signIn, tokenOf,
} from "./session.ts";
import { blocksFor, CAPS, choose, type Choices, count, priceOf, recall, remember, SetupPanel, setupOf, stepsOf, useChoices, WAYS } from "./setup.tsx";

/** The account that waits for its owner to sign in. */
const CONNECT = "quarkpay/connect";

const CONNECTING_MS = 5_000;
const PAYING_MS = 3_000;
/** Each one is a request every few seconds. */
const MAX_LIVE = 5;

/** The projects that the account of the wallet keeps in the server. */
function useProjects(wallet: Wallet | undefined, id: string | undefined) {
  const [token, setToken] = useState(() => wallet && tokenOf(wallet.address));
  const [projects, setProjects] = useState<Project[]>();
  const [error, setError] = useState<unknown>();
  const [busy, setBusy] = useState(false);
  const [again, setAgain] = useState<() => void>();
  /** Goes up with each change, so an older list does not undo it. */
  const version = useRef(0);

  // The window of a wallet has to open right after the click.
  useEffect(() => { if (wallet && !token) void network(); }, [wallet, token]);

  // The link that the program prints says which account pays.
  useEffect(() => {
    const account = new URLSearchParams(location.search).get("account");
    if (!id || !account) return;
    if (/^G[A-Z2-7]{55}$/.test(account)) remember(CONNECT, { id, account });
    navigate(location.pathname, true);
  }, [id]);

  const connected = Boolean(projects?.find((one) => one.id === id)?.accounts.length);
  useEffect(() => {
    if (!token) return;
    let stopped = false;
    const load = async () => {
      const seen = version.current;
      try {
        const waiting = recall<{ id: string; account: string }>(CONNECT);
        if (waiting) {
          await addAccount(token, waiting.id, waiting.account).catch((reason: unknown) => {
            // A project of another account is not in the list either, and the page says it.
            if (reason instanceof SignedOut || reason instanceof TypeError) throw reason;
          });
          remember(CONNECT);
        }
        const found = await listProjects(token);
        if (stopped || seen !== version.current) return;
        setProjects(found);
        setError(undefined);
      } catch (reason) {
        if (stopped) return;
        setError(reason);
        if (reason instanceof SignedOut) setToken(undefined);
      }
    };
    void load();
    // Another tab can be the one that connects it.
    const timer = id && !connected ? setInterval(() => { if (!document.hidden) void load(); }, CONNECTING_MS) : undefined;
    return () => { stopped = true; clearInterval(timer); };
  }, [token, id, connected]);

  /** Signs in first when it has to. */
  const act = async (work: (token: string) => Promise<void> = async () => {}) => {
    if (!wallet) return;
    setBusy(true);
    setError(undefined);
    try {
      await work(tokenOf(wallet.address) ?? await signIn(wallet, { onSign: (ask) => setAgain(() => ask) }));
    } catch (reason) {
      setError(reason);
    }
    setToken(tokenOf(wallet.address));
    setBusy(false);
  };

  return { token, projects, setProjects, version, error, busy, again, act };
}

const nameOf = (provider: Provider, id: string) => productOf(provider, id)?.name ?? id;

const ORDER = ["name", "way", "model", "cap"] as const;
type Step = (typeof ORDER)[number];
const ASKS: Record<Step, string> = {
  name: "Name your project",
  way: "How do you want to add it?",
  model: "Which model answers?",
  cap: "How much can each run spend?",
};
const ANSWERED: Record<Step, string> = { name: "Project", way: "Language", model: "Model", cap: "Spending cap" };

interface Option { value: string; title: string; about: string; mark?: string }

function Picks({ label, options, value, onPick }: { label: string; options: Option[]; value?: string; onPick: (value: string) => void }) {
  return (
    <div className="picks" role="group" aria-labelledby={label}>
      {options.map(({ value: one, title, about, mark }) => (
        <button key={one} type="button" aria-pressed={one === value} onClick={() => onPick(one)}>
          {mark && <i aria-hidden="true">{mark}</i>}<span><b>{title}</b>{about}</span>
        </button>
      ))}
    </div>
  );
}

const modelsOf = (provider: Provider): Option[] => provider.models.map((one) => (
  { value: one.id, title: one.name, about: `${amount(priceOf(one), 7)} USDC per block` }
));
const capsOf = (model?: Model): Option[] => CAPS.map((cap) => (
  { value: cap, title: `${cap} USDC`, about: model ? `Up to ${count(blocksFor(cap, model))} blocks` : "Of test money" }
));

function Wizard({ provider, signedIn, busy, onCreate, onCancel }: {
  provider: Provider; signedIn: boolean; busy: boolean; onCreate: (plan: Plan) => void; onCancel?: () => void;
}) {
  const choices = useChoices();
  // The ones of a project that exists are not the answers for a new one.
  const draft: Choices = choices.id ? {} : choices;
  const [changing, setChanging] = useState<Step>();
  const list = useRef<HTMLOListElement>(null);
  const moved = useRef(false);
  const model = provider.models.find(({ id }) => id === draft.model);
  // The price of a model decides what the cap is worth, so its name has to be one that is sold.
  const answered = { ...draft, model: model?.id };
  const open = changing ?? ORDER.find((step) => !answered[step]);

  // Whoever uses a keyboard goes on from the next question.
  useEffect(() => {
    if (!moved.current) return;
    const find = (what: string) => list.current?.parentElement?.querySelector<HTMLElement>(what);
    (find("[data-open] [aria-pressed=true]") ?? find("[data-open] :is(input, button)") ?? find(".create"))?.focus({ preventScroll: true });
  }, [open]);

  const keep = (step: Step, value: string) => choose({ ...answered, [step]: value });
  const answer = (step: Step, value: string) => {
    moved.current = true;
    keep(step, value);
    setChanging(undefined);
  };
  const options: Record<Exclude<Step, "name">, Option[]> = { way: WAYS, model: modelsOf(provider), cap: capsOf(model) };
  const told = (step: Step) => step === "name" ? draft.name : options[step].find(({ value }) => value === answered[step])?.title;

  const setup = setupOf(draft, provider);
  const blocks = blocksFor(setup.cap, setup.model);
  return (
    <div className="build">
      <section className="panel">
        <div className="panel-head"><h2>New project</h2>{onCancel ? <button type="button" className="quiet" onClick={onCancel}>Cancel</button> : <span className="note">{ORDER.filter((step) => answered[step]).length} of {ORDER.length}</span>}</div>
        <ol className="asks" ref={list}>
          {ORDER.map((step, index) => {
            const done = step !== open && answered[step] !== undefined;
            return (
              <li key={step} data-open={step === open || undefined} data-done={done || undefined}>
                <i aria-hidden="true">{done ? "✓" : index + 1}</i>
                {step === open ? (
                  <div>
                    <h3 id={`ask-${step}`}>{ASKS[step]}</h3>
                    {step === "name" ? <Name initial={draft.name} onDone={(name) => answer("name", name)} />
                      : <Picks label={`ask-${step}`} options={options[step]} value={answered[step]} onPick={(value) => answer(step, value)} />}
                  </div>
                ) : done ? (
                  <p>
                    <span>{ANSWERED[step]}</span><b>{told(step)}</b>
                    <button type="button" className="change" aria-label={`Change: ${ASKS[step]}`} onClick={() => { moved.current = true; setChanging(step); }}>Change</button>
                  </p>
                ) : <p className="next">{ASKS[step]}</p>}
              </li>
            );
          })}
        </ol>
        {!open && (
          <div className="finish">
            <button type="button" className="button dark create" disabled={busy} onClick={() => onCreate({ name: answered.name!, way: answered.way!, model: answered.model!, cap: answered.cap! })}>
              {busy ? "Creating it…" : signedIn ? `Create ${draft.name}` : "Sign in and create it"}
            </button>
          </div>
        )}
      </section>
      <div className="aside">
        <Code
          tabs={<Tabs label="Language of the preview" tabs={WAYS} value={setup.way} onChange={(next) => keep("way", next)} />}
          files={stepsOf(setup, false).map(({ file }) => file)}
        >
          <dl className="foot">
            <div><dt>{setup.model.name}</dt><dd>{amount(priceOf(setup.model), 7)} USDC per block</dd></div>
            <div><dt>{setup.cap} USDC buys</dt><dd>{count(blocks)} blocks</dd></div>
            <div><dt>At most</dt><dd>{count(blocks * provider.tokens_per_block)} tokens</dd></div>
          </dl>
        </Code>
      </div>
    </div>
  );
}

const cleanName = (name: string) => name.replace(/\s+/g, " ").trim();

function Name({ initial = "", onDone }: { initial?: string; onDone: (name: string) => void }) {
  const [name, setName] = useState(initial);
  const clean = cleanName(name);
  const done = (event: FormEvent) => {
    event.preventDefault();
    if (clean) onDone(clean);
  };
  return (
    <form className="naming" onSubmit={done}>
      <input aria-labelledby="ask-name" value={name} maxLength={40} placeholder="my-agent" autoComplete="off" spellCheck={false} onChange={(event) => setName(event.target.value)} />
      <button type="submit" className="button dark" disabled={!clean}>Next</button>
    </form>
  );
}

/** Blocks paid in each channel. The record of the provider knows them before the contract does. */
function usePaid(channels: Channel[]): (channel: Channel) => number {
  const [records, setRecords] = useState<Record<string, number>>({});
  const ids = channels.filter(({ state }, index) => index === 0 || state === "open").slice(0, MAX_LIVE).map(({ id }) => id).join();
  useEffect(() => {
    if (!ids) return;
    let stopped = false;
    const load = () => ids.split(",").forEach((id) => {
      // A channel has no record until its first block is paid.
      getJson<PaymentRecord>(`/payments/${id}`).then(({ blocks }) => {
        if (!stopped) setRecords((before) => ({ ...before, [id]: blocks.at(-1)?.block ?? 0 }));
      }, () => {});
    });
    load();
    const timer = setInterval(() => { if (!document.hidden) load(); }, PAYING_MS);
    return () => { stopped = true; clearInterval(timer); };
  }, [ids]);
  return (channel) => Math.max(records[channel.id] ?? 0, blocksOf(channel));
}

const channelsOf = (project: Project, { channels }: Snapshot) => channels.filter(({ buyer }) => project.accounts.includes(buyer));

/** What really happened with the project so far. Nothing here is an example. */
interface Activity { channels: Channel[]; paid: Channel[]; paidIn: (channel: Channel) => number; blocks: number; spent: bigint }

function useActivity(project: Project, snapshot: Snapshot): Activity {
  const channels = channelsOf(project, snapshot);
  const paidIn = usePaid(channels);
  const paid = channels.filter((channel) => paidIn(channel) > 0);
  return {
    channels, paid, paidIn,
    blocks: paid.reduce((total, channel) => total + paidIn(channel), 0),
    spent: sum(paid, (channel) => channel.price * BigInt(paidIn(channel))),
  };
}

const plural = (count: number, one: string) => `${count.toLocaleString("en-US")} ${count === 1 ? one : `${one}s`}`;

const SHOWN = 4;

function Live({ project, activity: { channels, paid, paidIn, blocks, spent } }: { project: Project; activity: Activity }) {
  const account = project.accounts[0];
  return (
    <section className="panel live" data-paid={blocks > 0 || undefined}>
      <h2 role="status">{blocks ? `${project.name} is connected` : account ? "Waiting for your first payment" : "Waiting for your terminal"}</h2>
      <p>{blocks ? <><b>{plural(blocks, "block")}</b> paid, <b>{amount(spent, 7)} USDC</b> in total</>
        : channels.length ? "The deposit is in the contract. The first block is on its way."
        : account ? "Ask something from your app and it shows up here." : "Start the program and open the link that it prints."}</p>
      {paid.length > 0 && (
        <ul>
          {paid.slice(0, SHOWN).map((channel) => (
            <li key={channel.id}>
              <span className="tally" aria-hidden="true">{Array.from({ length: Math.min(paidIn(channel), 40) }, (_, index) => <i key={index} />)}</span>
              <p><b>{plural(paidIn(channel), "block")}</b><span>{amount(channel.price * BigInt(paidIn(channel)), 7)} USDC</span>
                <Link href={`/console/payments/${channel.id}`} aria-label={`See payment ${channel.id.slice(0, 4)}`}>See this payment</Link></p>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function Quickstart({ project, provider, activity, status, restart, onChange }: {
  project: Project; provider: Provider; activity: Activity; status?: string; restart: boolean; onChange: (plan: Plan) => void;
}) {
  const setup = setupOf(project, provider);
  const steps = stepsOf(setup);
  const account = project.accounts[0];
  const paid = activity.blocks > 0;
  return (
    <div className="build">
      <section className="panel">
        <ol className="asks">
          {steps.map(({ title, file }, index) => {
            const first = index === 0;
            const done = first ? account !== undefined && !restart : paid;
            return (
              <li key={file.name} data-done={done || undefined} data-open={!done || undefined}>
                <i aria-hidden="true">{done ? "✓" : index + 1}</i>
                <div>
                  <h3>{first && restart ? "Start it again with the new setup" : title}</h3>
                  {first && <p>{account ? <>Pays from <a href={links.account(account)} title={account} target="_blank" rel="noreferrer">{short(account)}</a>, its own test account.</> : "Then open the link that it prints."}</p>}
                  <Code files={[file]} />
                </div>
              </li>
            );
          })}
        </ol>
      </section>
      <div className="aside">
        <Live project={project} activity={activity} />
        <div className="panel"><SetupPanel setup={setup} provider={provider} status={status} onChange={(next) => onChange({ name: project.name, ...next })} /></div>
      </div>
    </div>
  );
}

const STATES: Record<State, string> = { open: "Open", used: "Used in full", refundable: "Can be recovered", returned: "Returned" };

function Paid({ project, activity: { channels, paidIn, blocks, spent } }: { project: Project; activity: Activity }) {
  return (
    <>
      <dl className="figures three">
        <div><dt>Spent</dt><dd><strong>{amount(spent, 7)}</strong><span>USDC</span></dd></div>
        <div><dt>Blocks paid</dt><dd><strong>{blocks.toLocaleString("en-US")}</strong></dd></div>
        <div><dt>Payments</dt><dd><strong>{channels.length.toLocaleString("en-US")}</strong></dd></div>
      </dl>
      <section className="panel">
        <div className="panel-head"><h2>Payments of {project.name}</h2></div>
        {channels.length === 0 ? <p className="nothing">Nothing paid yet. The first one shows up here a few seconds after your app asks something.</p> : (
          <div className="scroll">
            <table>
              <thead><tr><th>Payment</th><th>Opened</th><th>State</th><th>Blocks used</th><th className="number">Paid, USDC</th></tr></thead>
              <tbody>
                {channels.map((channel) => (
                  <tr key={channel.id}>
                    <td><Link href={`/console/payments/${channel.id}`}><code>{short(channel.id)}</code></Link></td>
                    <td>{when(channel.openedAt)}</td>
                    <td><span className={`state ${channel.state}`}>{STATES[channel.state]}</span></td>
                    <td><span className="meter"><span aria-hidden="true"><i style={{ width: `${(paidIn(channel) / channel.maxBlocks) * 100}%` }} /></span>{paidIn(channel)} of {channel.maxBlocks}</span></td>
                    <td className="number">{amount(channel.price * BigInt(paidIn(channel)), 7)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </>
  );
}

function Settings({ project, busy, onChange, onRemove }: { project: Project; busy: boolean; onChange: (plan: Plan) => void; onRemove: () => void }) {
  const [name, setName] = useState(project.name);
  const [removing, setRemoving] = useState(false);
  const clean = cleanName(name);
  const changed = clean !== "" && clean !== project.name;
  const save = (event: FormEvent) => {
    event.preventDefault();
    if (changed) onChange({ name: clean, way: project.way, model: project.model, cap: project.cap });
  };
  return (
    <>
      <form className="panel settings" onSubmit={save}>
        <label htmlFor="project-name">Name</label>
        <input id="project-name" value={name} maxLength={40} autoComplete="off" spellCheck={false} onChange={(event) => setName(event.target.value)} />
        <button type="submit" className="button dark" disabled={busy || !changed}>{busy ? "Saving…" : "Save"}</button>
      </form>
      <section className="panel danger">
        <div><h2>Remove this project</h2><p>It leaves your account. Its payments stay on Stellar.</p></div>
        {removing ? (
          <div className="sure">
            <button type="button" className="button dark" disabled={busy} onClick={onRemove}>{busy ? "Removing it…" : `Yes, remove ${project.name}`}</button>
            <button type="button" className="quiet" disabled={busy} onClick={() => setRemoving(false)}>Keep it</button>
          </div>
        ) : <button type="button" className="quiet" onClick={() => setRemoving(true)}>Remove project</button>}
      </section>
    </>
  );
}

const stateOf = (project: Project, used: boolean) => used ? "Connected" : project.accounts.length ? "Waiting for its first payment" : "Waiting for your terminal";

type Section = "start" | "payments" | "settings";

function Detail({ project, snapshot, busy, onChange, onRemove }: {
  project: Project; snapshot: Snapshot; busy: boolean; onChange: (plan: Plan) => void; onRemove: () => void;
}) {
  const [section, setSection] = useState<Section>("start");
  const activity = useActivity(project, snapshot);
  // What runs in the terminal is the setup of before.
  const [started] = useState(project);
  const [changed, setChanged] = useState(false);
  const restart = project.accounts.length > 0 && started.accounts.length > 0 && (started.model !== project.model || started.cap !== project.cap);
  useEffect(() => choose({ id: project.id, name: project.name, way: project.way, model: project.model, cap: project.cap }), [project.id, project.name, project.way, project.model, project.cap]);
  const change = (plan: Plan) => { setChanged(true); onChange(plan); };
  const used = activity.blocks > 0;
  const sections: Tab<Section>[] = [
    { value: "start", title: "Quickstart" },
    { value: "payments", title: activity.channels.length ? `Payments (${activity.channels.length})` : "Payments" },
    { value: "settings", title: "Settings" },
  ];
  return (
    <>
      <header className="titled">
        <div>
          <p className="crumbs"><Link href="/console/api">Projects</Link><span aria-hidden="true">/</span>{project.name}</p>
          <h1>{project.name}<span className="pill" data-on={used || undefined}>{stateOf(project, used)}</span></h1>
          <p className="value">Project ID <code>{project.id}</code><Copy text={project.id} name="Copy the project ID" /></p>
        </div>
        <Link href="/docs" className="button light">Docs for {project.name}</Link>
      </header>
      <div className="sections"><Tabs label="Sections of the project" tabs={sections} value={section} onChange={setSection} /></div>
      {section === "start" ? <Quickstart project={project} provider={snapshot.provider} activity={activity} status={changed ? busy ? "Saving…" : "Saved" : undefined} restart={restart} onChange={change} />
        : section === "payments" ? <Paid project={project} activity={activity} />
        : <Settings project={project} busy={busy} onChange={onChange} onRemove={onRemove} />}
    </>
  );
}

function List({ projects, snapshot, onAdd }: { projects: Project[]; snapshot: Snapshot; onAdd?: () => void }) {
  return (
    <section className="panel">
      <div className="panel-head"><h2>Your projects</h2>{onAdd && <button type="button" className="button dark small" onClick={onAdd}>New project</button>}</div>
      <div className="scroll">
        <table className="projects">
          <thead><tr><th>Project</th><th>Status</th><th>Model</th><th className="number">Cap per run</th><th className="number">Payments</th><th>Created</th></tr></thead>
          <tbody>
            {projects.map((project) => {
              const { length } = channelsOf(project, snapshot);
              return (
                <tr key={project.id}>
                  <td><i aria-hidden="true">{WAYS.find(({ value }) => value === project.way)!.mark}</i><Link href={`/console/api/${project.id}`}>{project.name}</Link></td>
                  <td><span className="pill" data-on={length > 0 || undefined}>{stateOf(project, length > 0)}</span></td>
                  <td>{nameOf(snapshot.provider, project.model)}</td>
                  <td className="number">{project.cap} USDC</td>
                  <td className="number">{length}</td>
                  <td>{when(project.created)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}

/** With an `id` it is the page of that project. Without one, the projects of the account or the questions to add the first. */
export function Projects({ id, snapshot, wallet, silent, onSignIn }: {
  id?: string; snapshot: Snapshot; wallet?: Wallet;
  /** This wallet signs without a window. */
  silent?: boolean;
  onSignIn?: () => void;
}) {
  const { token, projects, setProjects, version, error, busy, again, act } = useProjects(wallet, id);
  const [adding, setAdding] = useState(false);
  const choices = useChoices();
  const saving = useRef(Promise.resolve());
  const project = projects?.find((one) => one.id === id);

  const create = (plan: Plan) => wallet ? act(async (valid) => {
    const added = await addProject(valid, plan);
    setAdding(false);
    setProjects((before) => before && [added, ...before]);
    navigate(`/console/api/${added.id}`);
  }) : onSignIn?.();
  /** The page follows each choice at once, and they are saved in order. */
  const change = (plan: Plan) => {
    const before = project!;
    const put = (next: Project) => setProjects((all) => all?.map((one) => (one.id === next.id ? { ...next, accounts: one.accounts } : one)));
    version.current += 1;
    put({ ...before, ...plan });
    saving.current = saving.current.then(() => act(async (valid) => {
      try {
        await changeProject(valid, before.id, plan);
      } catch (reason) {
        put(before);
        throw reason;
      } finally {
        version.current += 1;
      }
    }));
  };
  const remove = () => act(async (valid) => {
    await removeProject(valid, id!);
    choose({});
    setProjects((before) => before?.filter((one) => one.id !== id));
    navigate("/console/api");
  });
  const open = () => wallet ? act() : onSignIn?.();

  const trouble: ReactNode = (
    <>
      {again && !silent && busy && <p className="notice signing">Sign in your wallet to show that the account is yours. Nothing is paid.<button type="button" className="quiet" onClick={again}>Open my wallet</button></p>}
      {error !== undefined && <p className="notice" role="alert">{explain(error, "en")}</p>}
    </>
  );
  if (id) {
    if (project) return <>{trouble}<Detail key={id} project={project} snapshot={snapshot} busy={busy} onChange={change} onRemove={remove} /></>;
    return (
      <>
        <header className="titled"><div><p className="crumbs"><Link href="/console/api">Projects</Link></p><h1>Your project</h1></div></header>
        {trouble}
        {!token ? (
          <section className="panel closed">
            <p>{wallet ? "Sign once with your wallet to open it. Nothing is paid." : "Sign in with the account that created it to open it."}</p>
            <button type="button" className="button dark" disabled={busy} onClick={open}>{busy ? "Opening it…" : wallet ? "Open this project" : "Sign in"}</button>
          </section>
        ) : projects ? <p className="notice">This project is not in your account. It may be in another one, or it was removed.</p>
          : error === undefined && <p className="notice">Opening your project…</p>}
      </>
    );
  }
  const some = projects !== undefined && projects.length > 0;
  return (
    <>
      {trouble}
      {token && !projects && error === undefined ? <p className="notice">Opening your projects…</p> : (
        <>
          {some && <List projects={projects} snapshot={snapshot} onAdd={adding ? undefined : () => setAdding(true)} />}
          {(!some || adding) && <Wizard provider={snapshot.provider} signedIn={wallet !== undefined} busy={busy} onCreate={create} onCancel={some ? () => setAdding(false) : undefined} />}
          {!token && <p className="note">Already have projects? <button type="button" className="quiet" disabled={busy} onClick={open}>{wallet ? "Show them" : "Sign in"}</button></p>}
        </>
      )}
      <section className="reference" aria-labelledby="reference">
        <h2 id="reference">API reference</h2>
        <Reference provider={snapshot.provider} setup={setupOf(choices, snapshot.provider)} />
      </section>
    </>
  );
}
