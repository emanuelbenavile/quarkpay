import { useEffect, useRef, useState } from "react";
import { type Field, isText, readDelivery } from "../../protocol/request.ts";
import { clock, SIGN_WAIT_MS, Spent, usdc, useCountdown, useOnChain, useTakeBack, Vouchers } from "./ask.tsx";
import { type Block, buy, findChannel, type OpenChannel, type Purchase } from "./buyer.ts";
import { CALL, inWords, optionIn } from "./call-copy.ts";
import type { Service } from "./catalog.ts";
import type { Lang } from "./copy.ts";
import type { Provider } from "./data.ts";
import { links } from "./data.ts";
import { explain } from "./errors.ts";
import type { Wallet } from "./network.ts";
import { Link } from "./router.tsx";
import { saveRun } from "./runs.ts";

/** One deposit for several calls, or 15 minutes. */
const CHANNEL_CALLS = 5;
const CHANNEL_SECONDS = 900;
/** A page that always answers 404, to see what a failure costs. */
const BROKEN = "https://example.com/broken";

const valuesOf = (fields: Field[]) => Object.fromEntries(fields.map(({ name, example }) => [name, example]));

interface CallProps {
  /** All of the same kind, and at least one. */
  services: Service[];
  wallet: Wallet | undefined;
  provider: Provider;
  channels: OpenChannel[];
  prepare?: (needed: bigint) => Promise<{ wallet: Wallet; balance: bigint }>;
  preparing?: string;
  balance?: bigint;
  onMoved?: () => void;
  /** The deposit that the call uses, each time that it has one. */
  onOpen?: (channel: string) => void;
  lang?: Lang;
}

/** Calls a service and pays for it only if its answer arrives. */
export function Call({ services: sold, wallet, provider, channels, prepare, preparing, balance, onMoved, onOpen, lang = "en" }: CallProps) {
  const t = CALL[lang];
  const services = sold.map((one) => inWords(one, lang));
  const [chosen, setChosen] = useState(services[0]!.id);
  const service = services.find(({ id }) => id === chosen) ?? services[0]!;
  const [input, setInput] = useState(() => valuesOf(service.fields));
  const [purchase, setPurchase] = useState<{ made: Purchase; service: Service }>();
  const [account, setAccount] = useState<{ busy?: boolean; error?: unknown }>({});
  const [called, setCalled] = useState(0);
  const stop = useRef<AbortController>(undefined);
  const made = purchase?.made;
  const busy = account.busy || (made !== undefined && made.stage !== "finished" && made.stage !== "failed");
  const price = BigInt(service.price_per_block);
  const open = wallet && findChannel(channels, { wallet, provider, model: service.id, maxBlocks: 1 });
  const callsWith = (money: bigint | undefined) => Math.max(1, money === undefined ? CHANNEL_CALLS : Math.min(CHANNEL_CALLS, Number(money / price)));
  const poor = balance !== undefined && balance < price;
  const missing = !open && poor && !prepare;
  const calls = callsWith(poor && prepare ? undefined : balance);
  const says = t.says[service.kind];
  const [main, ...others] = service.fields;
  const write = (name: string, value: string) => setInput((now) => ({ ...now, [name]: value }));

  useEffect(() => () => stop.current?.abort(), []);
  useEffect(() => { if (made?.channel) onMoved?.(); }, [made?.channel, onMoved]);
  // On every call, because a deposit that stays open pays for the next one too.
  useEffect(() => { if (made?.channel) onOpen?.(made.channel); }, [called, made?.channel, onOpen]);

  const choose = (id: string) => {
    setChosen(id);
    setInput(valuesOf(services.find((one) => one.id === id)!.fields));
    setPurchase(undefined);
    setAccount({});
  };

  const call = async (values: Record<string, string>) => {
    if (busy || missing) return;
    stop.current?.abort();
    const mine = new AbortController();
    stop.current = mine;
    setCalled(called + 1);
    let payer = wallet, deposit = calls;
    if (prepare && !open) {
      setPurchase(undefined);
      setAccount({ busy: true });
      try {
        const ready = await prepare(price);
        payer = ready.wallet;
        deposit = callsWith(ready.balance);
      } catch (error) {
        if (stop.current === mine) setAccount({ error });
        return;
      }
      if (mine.signal.aborted) return;
      setAccount({});
    }
    if (!payer) return;
    let last: Purchase | undefined;
    await buy({
      wallet: payer, provider, model: service.id, maxBlocks: 1, channelBlocks: deposit, seconds: CHANNEL_SECONDS, input: values,
    }, mine.signal, (next) => {
      last = next;
      if (stop.current === mine) setPurchase({ made: next, service });
    }, channels);
    if (last?.channel) {
      saveRun({ channel: last.channel, question: last.question, text: values[service.fields[0]!.name], model: service.id, at: Math.floor(Date.now() / 1_000), firstBlockMs: last.firstBlockMs, keyMs: last.keyMs });
    }
  };

  const fail = async () => {
    const broken = { ...input, url: BROKEN };
    setInput(broken);
    await call(broken);
    // So the next call does not fail too, unless they wrote another page meanwhile.
    setInput((now) => (now.url === BROKEN ? { ...now, url: input.url! } : now));
  };

  const note = (
    <p className="note">
      {open ? t.hasDeposit(usdc(price * BigInt(open.quote.max_blocks - open.opened), lang))
        : missing && !busy ? t.needs(usdc(price, lang))
        : t.depositing(usdc(price * BigInt(calls), lang), calls, CHANNEL_SECONDS / 60)}
    </p>
  );

  return (
    <div className="ask desk">
      <form onSubmit={(event) => { event.preventDefault(); void call(input); }}>
        <label htmlFor="call-main" className="unseen">{main!.label}</label>
        <textarea
          id="call-main" rows={3} maxLength={main!.max} required placeholder={main!.label} value={input[main!.name] ?? ""}
          onChange={({ target }) => write(main!.name, target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
              event.preventDefault();
              event.currentTarget.form?.requestSubmit();
            }
          }}
        />
        <div className="options">
          <label><span>{t.service}</span>
            <select value={service.id} disabled={busy} onChange={({ target }) => choose(target.value)}>
              {services.map(({ id, name, by, price_per_block }) => (
                <option key={id} value={id}>{name}{by && ` ${t.by} ${by}`}, {usdc(BigInt(price_per_block), lang)} {t.perCall}</option>
              ))}
            </select>
          </label>
          {others.map(({ name, label, max, options }) => (
            <label key={name}><span>{label}</span>
              {options
                ? (
                  <select value={input[name] ?? ""} disabled={busy} onChange={({ target }) => write(name, target.value)}>
                    {options.map((option) => <option key={option} value={option}>{label}: {optionIn(option, lang)}</option>)}
                  </select>
                )
                : <input value={input[name] ?? ""} maxLength={max} required placeholder={label} disabled={busy} onChange={({ target }) => write(name, target.value)} />}
            </label>
          ))}
        </div>
        <div className="send">
          {service.id === "read-page" && <button type="button" className="button second" disabled={busy || missing} onClick={() => void fail()}>{t.fail}</button>}
          <button type="submit" className="button dark" disabled={busy || missing}>{says.go}, {usdc(price, lang)} USDC</button>
        </div>
      </form>
      {purchase
        ? <Delivered key={called} purchase={purchase.made} service={purchase.service} lang={lang} {...{ wallet, provider, onMoved, note }} />
        : (
          <div className="result">
            <section aria-label={t.delivery}>
              {account.error !== undefined
                ? <p className="notice" role="alert">{t.notReady} {explain(account.error, lang)}</p>
                : <p className="progress" role="status" data-busy={account.busy || undefined}>{account.busy ? preparing ?? t.preparing : says.waiting}</p>}
              <About service={service} lang={lang} />
            </section>
            <Spent lang={lang} title={t.spent} price={price} opened={0} maxBlocks={1} rows={[[t.deposit, t.notYet], ...(balance === undefined ? [] : [[t.yours, `${usdc(balance, lang)} USDC`] as [string, string]])]}>
              {note}
              <Vouchers lang={lang} price={price} empty={t.unsigned} blocks={[]} out={[]} />
            </Spent>
          </div>
        )}
    </div>
  );
}

function About({ service: { about, by }, lang }: { service: Service; lang: Lang }) {
  const t = CALL[lang];
  return (
    <p className="note about">
      {about} {by ? t.soldBy(by) : t.soldByUs}
    </p>
  );
}

function Delivered({ purchase, service, wallet, provider, onMoved, note, lang }: { purchase: Purchase; service: Service; lang: Lang; note: React.ReactNode } & Pick<CallProps, "wallet" | "provider" | "onMoved">) {
  const { stage, channel, opened, blocks, price, channelBlocks = 0, channelOpened = 0, searching } = purchase;
  const t = CALL[lang];
  const says = t.says[service.kind];
  const over = stage === "finished" || stage === "failed";
  const onChain = useOnChain(channel, ({ claims, paid, deposit }) => over && (paid === deposit || (claims.at(-1)?.blocks ?? 0) >= channelOpened));
  const deposit = price * BigInt(channelBlocks);
  const left = deposit - price * BigInt(channelOpened);
  const wait = useCountdown(over && channel && left > 0n ? purchase.deadline : undefined);
  const { back, takeBack } = useTakeBack(provider, wallet, channel, lang, onMoved);
  const signing = purchase.sign !== undefined;
  const [unsigned, setUnsigned] = useState(false);
  useEffect(() => {
    setUnsigned(false);
    if (!signing) return;
    const timer = setTimeout(() => setUnsigned(true), SIGN_WAIT_MS);
    return () => clearTimeout(timer);
  }, [signing]);

  const free = stage === "failed" && opened === 0 && purchase.signed === 0;
  const state = purchase.sign ? t.signDeposit(usdc(deposit, lang))
    : stage === "quoting" ? t.pricing
    : stage === "opening" ? t.opening(usdc(deposit, lang))
    : stage === "finished" ? says.ready
    : stage === "failed" ? t.missing
    : searching ? t.searching
    : blocks.length ? t.locked
    : says.working;

  return (
    <div className="result">
      <section aria-label={t.delivery}>
        <p className="progress" role="status" data-busy={!over || undefined}>{state}</p>
        {unsigned && purchase.sign && (
          <p className="notice" role="alert">
            {t.blocked}{" "}
            <button type="button" className="quiet" onClick={purchase.sign}>{t.openWallet}</button>
          </p>
        )}
        {stage === "failed" && (free
          ? (
            <div className="unpaid" role="alert">
              <p><strong>{t.free}</strong></p>
              <p>{explain(purchase.error, lang).replace(/\.$/, "")}. {channel ? t.freeDeposit : t.unsent}</p>
            </div>
          )
          : <p className="notice" role="alert">{explain(purchase.error, lang)}</p>)}
        {blocks.map((block) => <Opened key={block.number} block={block} service={service} lang={lang} />)}
        {stage === "finished" && opened > 0 && (
          <div className="done">
            <h2>{t.paid}</h2>
            <p>{t.paidHow(usdc(price, lang))}</p>
            <p className="next">
              <Link href="/console/api" className="button">{t.add}</Link>
              <Link href="/console/services" className="button second">{t.sell}</Link>
            </p>
          </div>
        )}
      </section>
      <Spent lang={lang} title={t.spent} price={price} opened={opened} maxBlocks={1} rows={[
        [t.deposit, channel ? `${usdc(deposit, lang)} USDC` : t.notYet],
        ...(channel ? [[back.tx ? t.returned : t.yours, `${usdc(left, lang)} USDC`] as [string, string]] : []),
      ]}>
        {channel && channelOpened > 0 && <p className="see"><a href={`/console/payments/${channel}`} target="_blank" rel="noreferrer">{t.see}</a></p>}
        {over && channel && left > 0n && !back.tx && (wait > 0
          ? <p className="note">{t.wait(clock(wait))}</p>
          : <button type="button" className="quiet" disabled={back.busy} onClick={takeBack}>{back.busy ? t.taking : t.take}</button>)}
        {back.tx && <p className="note"><a href={links.tx(back.tx)} target="_blank" rel="noreferrer">{t.onStellar}</a></p>}
        {back.error && <p className="note" role="alert">{back.error}</p>}
        {!channel && note}
        <Vouchers lang={lang} price={price} empty={t.unsigned} seller={t.seller} blocks={blocks} out={blocks.map(({ text }) => (text === undefined ? 0 : 1))} channel={onChain} />
      </Spent>
    </div>
  );
}

/** What the call brought: the locked bytes first, and then what they were. */
function Opened({ block: { sealed, text }, service, lang }: { block: Block; service: Service; lang: Lang }) {
  const t = CALL[lang];
  if (text === undefined) return <div className="answer"><code className="locked" aria-hidden="true">{sealed.slice(0, 280)}</code></div>;
  const delivery = readDelivery(text);
  if (!delivery) return <p className="notice" role="alert">{t.unshown}</p>;
  const { type, body } = delivery;
  if (isText(type)) {
    return type === "application/json"
      ? <pre className="delivered">{pretty(body)}</pre>
      : <div className="answer"><span className="unlocked">{body}</span></div>;
  }
  const source = `data:${type};base64,${body}`;
  const file = `${service.id}.${type.split("/")[1]!.replace("mpeg", "mp3").replace("jpeg", "jpg")}`;
  return (
    <figure className="delivered">
      {type.startsWith("image/") ? <img src={source} alt={t.drawn} className="unlocked" />
        : type.startsWith("audio/") ? <audio controls src={source} aria-label={t.recorded} />
        : null}
      <figcaption><a href={source} download={file}>{t.download}</a></figcaption>
    </figure>
  );
}

function pretty(json: string): string {
  try {
    return JSON.stringify(JSON.parse(json), null, 2);
  } catch {
    return json;
  }
}
