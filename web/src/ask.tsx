import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { type Block, buy, findChannel, type OpenChannel, recover, type Purchase } from "./buyer.ts";
import { CALL } from "./call-copy.ts";
import type { Lang } from "./copy.ts";
import { amount, claimTxOf, getJson, links, short, toChannels, type Channel, type Provider } from "./data.ts";
import { explain } from "./errors.ts";
import { FIRST, FIRST_BLOCKS } from "./first.ts";
import type { ChannelEvent } from "../../protocol/events.ts";
import { useMatch } from "./media.ts";
import type { Wallet } from "./network.ts";
import { Link } from "./router.tsx";
import { saveRun } from "./runs.ts";

const LENGTHS = [2, 4, 8];
const TEMPERATURES = [0, 0.3, 0.6, 1, 1.5, 2];
/** One deposit for several questions: five of the longest answers, or 15 minutes. */
const CHANNEL_BLOCKS = 40;
const CHANNEL_SECONDS = 900;
/** How long the wallet has to sign before the page says that its window may be blocked. */
export const SIGN_WAIT_MS = 4_000;
/** How long the page waits for a key before it lets the visitor go on. The search does not stop. */
const KEY_WAIT_MS = 30_000;

const TEXT = {
  en: {
    question: "Your question", ideas: ["Why is the sky blue?", "Explain a hash chain to a ten year old", "Give me three names for a coffee shop"],
    model: "Model", perBlock: "per block", length: "Longest answer", tokens: (n: number) => `${n} tokens`, temperature: "Temperature",
    ask: "Pay and ask", stop: "Stop", again: "Ask again", most: (usdc: string) => `You deposit ${usdc} USDC for several questions during ${CHANNEL_SECONDS / 60} minutes. What you do not use comes back.`, same: (usdc: string) => `Your deposit still has ${usdc} USDC, so this question does not open another one.`, missing: (usdc: string) => `This deposit needs ${usdc} USDC and your account has less. Get test money first.`,
    quoting: "Getting a price", opening: "Depositing on Stellar", thinking: "Deposit ready. The AI is writing", answering: "Each part opens when it is paid",
    searching: "The AI kept a key. Looking for it on Stellar", late: (usdc: string) => `The AI is taking too long to give a key. At most this part is at risk: ${usdc} USDC. The page keeps looking for the key on Stellar, and you can ask something else.`, finished: "Answer complete", stopped: "Stopped. The rest was not paid", failed: "The answer did not finish. What did not arrive was not paid", unsent: "Your question was not sent and nothing was paid",
    answer: "Answer", receipt: "Receipt", deposit: "Deposit", paid: "Spent", back: "Available", returned: "Back in your account",
    blocks: (n: number, max: number) => `This answer: ${n} of ${max} blocks`, carried: "And the block that was on its way when you stopped the one before", reused: "The same one of your last question", see: "See it on Stellar", collecting: "The AI collects everything in one transaction after two minutes without payments",
    collected: "Collected in one transaction", from: (time: string) => `What is left is yours again in ${time}`, recover: "Take it back", recovering: "Taking it back",
    useful: "Did it help you?", yes: "Yes", no: "No", nothing: "Nothing left to return",
    system: "Answer in the language of the question, in plain text without Markdown.",
  },
  es: {
    question: "Tu pregunta", ideas: ["¿Por qué el cielo es azul?", "Explícale una cadena de hashes a un niño de diez años", "Dame tres nombres para una cafetería"],
    model: "Modelo", perBlock: "por bloque", length: "Respuesta más larga", tokens: (n: number) => `${n} tokens`, temperature: "Temperatura",
    ask: "Pagar y preguntar", stop: "Parar", again: "Preguntar de nuevo", most: (usdc: string) => `Depositas ${usdc} USDC para varias preguntas durante ${CHANNEL_SECONDS / 60} minutos. Lo que no uses vuelve a ti.`, same: (usdc: string) => `Tu depósito todavía tiene ${usdc} USDC, así que esta pregunta no abre otro.`, missing: (usdc: string) => `Este depósito necesita ${usdc} USDC y tu cuenta tiene menos. Consigue dinero de prueba primero.`,
    quoting: "Pidiendo el precio", opening: "Depositando en Stellar", thinking: "Depósito listo. La IA está escribiendo", answering: "Cada parte se abre cuando se paga",
    searching: "La IA se guardó una llave. Buscándola en Stellar", late: (usdc: string) => `La IA está tardando en entregar una llave. Como máximo está en riesgo esta parte: ${usdc} USDC. La página sigue buscando la llave en Stellar, y puedes preguntar otra cosa.`, finished: "Respuesta completa", stopped: "Detenida. El resto no se pagó", failed: "La respuesta no terminó. Lo que no llegó no se pagó", unsent: "Tu pregunta no se envió y no se pagó nada",
    answer: "Respuesta", receipt: "Recibo", deposit: "Depósito", paid: "Gastado", back: "Disponible", returned: "De vuelta en tu cuenta",
    blocks: (n: number, max: number) => `Esta respuesta: ${n} de ${max} bloques`, carried: "Y el bloque que venía en camino cuando detuviste la anterior", reused: "El mismo de tu última pregunta", see: "Verlo en Stellar", collecting: "La IA cobra todo con una sola transacción tras dos minutos sin pagos",
    collected: "Cobrado con una sola transacción", from: (time: string) => `Lo que sobre vuelve a ser tuyo en ${time}`, recover: "Recuperar", recovering: "Recuperando",
    useful: "¿Te sirvió?", yes: "Sí", no: "No", nothing: "No queda nada por devolver",
    system: "Answer in the language of the question, in plain text without Markdown.",
  },
  pt: {
    question: "Sua pergunta", ideas: ["Por que o céu é azul?", "Explique uma cadeia de hashes para uma criança de dez anos", "Me dê três nomes para uma cafeteria"],
    model: "Modelo", perBlock: "por bloco", length: "Resposta mais longa", tokens: (n: number) => `${n} tokens`, temperature: "Temperatura",
    ask: "Pagar e perguntar", stop: "Parar", again: "Perguntar de novo", most: (usdc: string) => `Você deposita ${usdc} USDC para várias perguntas durante ${CHANNEL_SECONDS / 60} minutos. O que não usar volta para você.`, same: (usdc: string) => `Seu depósito ainda tem ${usdc} USDC, então esta pergunta não abre outro.`, missing: (usdc: string) => `Este depósito precisa de ${usdc} USDC e sua conta tem menos. Pegue dinheiro de teste primeiro.`,
    quoting: "Pedindo o preço", opening: "Depositando na Stellar", thinking: "Depósito pronto. A IA está escrevendo", answering: "Cada parte se abre quando é paga",
    searching: "A IA guardou uma chave. Procurando na Stellar", late: (usdc: string) => `A IA está demorando para entregar uma chave. No máximo esta parte está em risco: ${usdc} USDC. A página continua procurando a chave na Stellar, e você pode perguntar outra coisa.`, finished: "Resposta completa", stopped: "Interrompida. O resto não foi pago", failed: "A resposta não terminou. O que não chegou não foi pago", unsent: "Sua pergunta não foi enviada e nada foi pago",
    answer: "Resposta", receipt: "Recibo", deposit: "Depósito", paid: "Gasto", back: "Disponível", returned: "De volta na sua conta",
    blocks: (n: number, max: number) => `Esta resposta: ${n} de ${max} blocos`, carried: "E o bloco que estava a caminho quando você parou a anterior", reused: "O mesmo da sua última pergunta", see: "Ver na Stellar", collecting: "A IA cobra tudo em uma só transação depois de dois minutos sem pagamentos",
    collected: "Cobrado em uma só transação", from: (time: string) => `O que sobrar volta a ser seu em ${time}`, recover: "Recuperar", recovering: "Recuperando",
    useful: "Foi útil?", yes: "Sim", no: "Não", nothing: "Não resta nada para devolver",
    system: "Answer in the language of the question, in plain text without Markdown.",
  },
};

export const usdc = (units: bigint, lang: Lang) => (lang === "en" ? amount(units) : amount(units).replace(".", ","));

/** Some models mark words in bold even when they are asked not to. */
const plain = (text: string) => text.replaceAll("**", "");

/** The words of each open block, with the space before them. */
const wordsOf = (blocks: Block[]) => blocks.map(({ text }) => (text === undefined ? [] : plain(text).match(/\s*\S+|\s+$/g) ?? []));

/**
 * How many of `total` words are on screen. A block opens all at once, and its words come
 * out one after another, faster when more of them are waiting.
 */
function useStream(total: number): number {
  const [shown, setShown] = useState(0);
  const still = useMatch("(prefers-reduced-motion: reduce)");
  useEffect(() => {
    if (shown >= total) return;
    const timer = setTimeout(() => setShown(still ? total : shown + Math.ceil((total - shown) / 40)), still ? 0 : 35);
    return () => clearTimeout(timer);
  }, [shown, total, still]);
  return shown;
}

/** Seconds left until `until`, counted while there is something to wait for. */
export function useCountdown(until: number | undefined): number {
  const [now, setNow] = useState(() => Date.now() / 1_000);
  useEffect(() => {
    if (until === undefined) return;
    const tick = () => setNow(Date.now() / 1_000);
    tick();
    const timer = setInterval(tick, 1_000);
    return () => clearInterval(timer);
  }, [until]);
  return until === undefined ? 0 : Math.max(0, Math.ceil(until - now));
}

export const clock = (seconds: number) => `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;

/** Takes back what is left in a channel after its deadline. */
export function useTakeBack(provider: Provider, wallet: Wallet | undefined, channel: string | undefined, lang: Lang, onMoved?: () => void) {
  const [back, setBack] = useState<{ tx?: string; busy?: boolean; error?: string }>({});
  const takeBack = async () => {
    setBack({ busy: true });
    try {
      setBack({ tx: (await recover(wallet!, provider.contract, channel!)).tx });
      onMoved?.();
    } catch (error) {
      setBack({ error: explain(error, lang) });
    }
  };
  return { back, takeBack };
}

/** What the ledger says about this channel. The page asks until it is settled. */
export function useOnChain(channel: string | undefined, settled: (channel: Channel) => boolean): Channel | undefined {
  const [found, setFound] = useState<Channel>();
  const isSettled = useRef(settled);
  isSettled.current = settled;
  useEffect(() => {
    setFound(undefined);
    if (!channel) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let over = false;
    const look = async () => {
      try {
        const { events } = await getJson<{ events: ChannelEvent[] }>("/channels");
        const mine = toChannels(events, Date.now() / 1_000).find(({ id }) => id === channel);
        if (over) return;
        if (mine) setFound(mine);
        if (mine && isSettled.current(mine)) return;
      } catch {
        // The next look may work.
      }
      if (!over) timer = setTimeout(look, 6_000);
    };
    timer = setTimeout(look, 6_000);
    return () => { over = true; clearTimeout(timer); };
  }, [channel]);
  return found;
}

interface AskProps {
  /** Undefined while the account does not exist, and then `prepare` makes it. */
  wallet: Wallet | undefined;
  provider: Provider;
  lang: Lang;
  /** The Playground: every control of the model, and the payment on its own card. */
  desk?: boolean;
  /** Gets an account that can pay `needed`, when the page is the one that lends it. */
  prepare?: (needed: bigint) => Promise<{ wallet: Wallet; balance: bigint }>;
  /** What `prepare` is doing. */
  preparing?: string;
  /** What the account can deposit, when the page knows it. */
  balance?: bigint;
  /** Money entered or left the account. */
  onMoved?: () => void;
  /** The deposit of the question on screen, whose receipt already offers to take the rest back. */
  onOpen?: (channel: string | undefined) => void;
  /** The deposits already open, when the page keeps them for longer than this form. */
  channels?: OpenChannel[];
}

export function Ask({ wallet, provider, lang, desk = false, prepare, preparing, balance, onMoved, onOpen, channels: kept }: AskProps) {
  const t = TEXT[lang];
  const [question, setQuestion] = useState(FIRST[lang]);
  const [model, setModel] = useState(provider.models[0]!.id);
  const [maxBlocks, setMaxBlocks] = useState(FIRST_BLOCKS);
  const [temperature, setTemperature] = useState(0.6);
  const [purchase, setPurchase] = useState<Purchase>();
  const stop = useRef<AbortController>(undefined);
  const channels = useRef<OpenChannel[]>(kept ?? []);
  const [asked, setAsked] = useState(0);
  const [waited, setWaited] = useState(false);
  const [account, setAccount] = useState<{ busy?: boolean; error?: unknown }>({});
  const late = waited && purchase?.searching === true;
  const busy = account.busy || (purchase !== undefined && purchase.stage !== "finished" && purchase.stage !== "failed" && !late);
  const chosen = provider.models.find(({ id }) => id === model)!;
  const price = BigInt(chosen.price_per_block);
  const open = wallet && findChannel(channels.current, { wallet, provider, model, maxBlocks });
  const available = open && price * BigInt(open.quote.max_blocks - open.opened);
  // An account with less than the usual deposit can still ask, for fewer questions.
  const blocksWith = (money: bigint | undefined) => Math.max(maxBlocks, money === undefined ? CHANNEL_BLOCKS : Math.min(CHANNEL_BLOCKS, Number(money / price)));
  const poor = balance !== undefined && balance < price * BigInt(maxBlocks);
  // The account that the page lends gets more money by itself.
  const missing = !open && poor && !prepare;
  const channelBlocks = blocksWith(poor && prepare ? undefined : balance);
  // A block left unpaid when the last answer was stopped has to be paid to go on.
  const most = price * BigInt(maxBlocks + (open?.unpaid ? 1 : 0));

  useEffect(() => () => stop.current?.abort(), []);
  useEffect(() => {
    setWaited(false);
    if (!purchase?.searching) return;
    const timer = setTimeout(() => setWaited(true), KEY_WAIT_MS);
    return () => clearTimeout(timer);
  }, [purchase?.searching, asked]);
  useEffect(() => { onOpen?.(purchase?.channel); }, [purchase?.channel, onOpen]);
  useEffect(() => { if (purchase?.channel) onMoved?.(); }, [purchase?.channel, onMoved]);

  const ask = async () => {
    const content = question.trim();
    if (!content || busy || missing) return;
    // An answer that still waits for a key pays for nothing after it, and leaves the screen.
    stop.current?.abort();
    const mine = new AbortController();
    stop.current = mine;
    setAsked(asked + 1);
    let payer = wallet, deposit = channelBlocks;
    if (prepare && !open) {
      setPurchase(undefined);
      setAccount({ busy: true });
      try {
        const ready = await prepare(price * BigInt(maxBlocks));
        payer = ready.wallet;
        deposit = blocksWith(ready.balance);
      } catch (error) {
        if (stop.current === mine) setAccount({ error });
        return;
      }
      if (mine.signal.aborted) return;
      setAccount({});
    }
    if (!payer) return;
    const words = Math.round(maxBlocks * provider.tokens_per_block * 0.55);
    let last: Purchase | undefined;
    await buy({
      wallet: payer, provider, model, maxBlocks, channelBlocks: deposit, seconds: CHANNEL_SECONDS,
      messages: [{ role: "system", content: `${t.system} Use at most ${words} words.` }, { role: "user", content }],
      ...(desk && { temperature }),
    }, mine.signal, (next) => {
      last = next;
      if (stop.current === mine) setPurchase(next);
    }, channels.current);
    if (last?.channel) {
      saveRun({ channel: last.channel, question: last.question, text: content, model, at: Math.floor(Date.now() / 1_000), firstBlockMs: last.firstBlockMs, keyMs: last.keyMs });
    }
  };

  useEffect(() => {
    // It follows the language of the page until somebody writes on it.
    setQuestion((now) => (Object.values(FIRST).includes(now) ? FIRST[lang] : now));
  }, [lang]);

  const models = (
    <select value={model} disabled={busy} onChange={({ target }) => setModel(target.value)}>
      {provider.models.map(({ id, name, price_per_block }) => (
        <option key={id} value={id}>{name}, {usdc(BigInt(price_per_block), lang)} {!desk && "USDC "}{t.perBlock}</option>
      ))}
    </select>
  );
  const lengths = (
    <select value={maxBlocks} disabled={busy} onChange={({ target }) => setMaxBlocks(Number(target.value))}>
      {LENGTHS.map((blocks) => <option key={blocks} value={blocks}>{desk && "Up to "}{t.tokens(blocks * provider.tokens_per_block)}</option>)}
    </select>
  );
  const note = <p className="note">{available !== undefined ? t.same(usdc(available, lang)) : (missing && !busy ? t.missing : t.most)(usdc(price * BigInt(channelBlocks), lang))}</p>;
  const result = purchase && <Result key={asked} {...{ purchase, late, provider, lang, onMoved, desk, note }} wallet={wallet} />;

  return (
    <div className={desk ? "ask desk" : "ask"}>
      <form onSubmit={(event) => { event.preventDefault(); void ask(); }}>
        <label htmlFor="question" className={desk ? "unseen" : undefined}>{t.question}</label>
        <textarea
          id="question" rows={3} maxLength={2_000} required value={question}
          onChange={({ target }) => setQuestion(target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
              event.preventDefault();
              event.currentTarget.form?.requestSubmit();
            }
          }}
        />
        {!desk && (
          <p className="ideas">
            {t.ideas.map((idea) => <button key={idea} type="button" className="quiet" onClick={() => setQuestion(idea)}>{idea}</button>)}
          </p>
        )}
        <div className="options">
          <label><span>{t.model}</span>{models}</label>
          <label><span>{t.length}</span>{lengths}</label>
          {desk && (
            <label><span>{t.temperature}</span>
              <select value={temperature} disabled={busy} onChange={({ target }) => setTemperature(Number(target.value))}>
                {TEMPERATURES.map((value) => <option key={value} value={value}>Temperature {value.toFixed(1)}</option>)}
              </select>
            </label>
          )}
        </div>
        <div className="send">
          {/* The keys keep these two buttons apart: in one shared button, a click on Stop would also send the form. */}
          {busy
            ? <button key="stop" type="button" className="button dark" disabled={purchase?.stage !== "answering" && !purchase?.sign} onClick={() => stop.current?.abort()}>{t.stop}</button>
            : <button key="ask" type="submit" className="button dark" disabled={missing}>{desk ? `Ask, ${usdc(most, lang)} USDC at most` : purchase ? t.again : t.ask}</button>}
          {!desk && note}
        </div>
      </form>
      {result ?? (desk && (
        <div className="result">
          <section aria-label={t.answer}>
            {account.error !== undefined
              ? <p className="notice" role="alert">Your test account could not get ready, and nothing was paid. {explain(account.error, lang)}</p>
              : <p className="progress" role="status" data-busy={account.busy || undefined}>{account.busy ? preparing : "Your answer will open here, one block at a time."}</p>}
          </section>
          <Spent price={price} opened={0} maxBlocks={maxBlocks} rows={[["Deposit in the contract", "Not yet"], ...(balance === undefined ? [] : [["Still yours", `${usdc(balance, lang)} USDC`] as [string, string]])]}>
            {note}
            <Vouchers price={price} empty={perToken(provider)} blocks={[]} out={[]} />
          </Spent>
        </div>
      ))}
    </div>
  );
}

/** What this answer has cost so far, one segment per block. */
export function Spent({ title = "Spent on this answer", price, opened, maxBlocks, rows, children, lang = "en" }: { title?: string; lang?: Lang; price: bigint; opened: number; maxBlocks: number; rows: [string, string][]; children: ReactNode }) {
  const t = CALL[lang];
  return (
    <section className="spent" aria-label={t.payment}>
      <h2>{title}</h2>
      <p className="sum"><strong>{usdc(price * BigInt(opened), lang)}</strong> {t.of} {usdc(price * BigInt(maxBlocks), lang)} USDC</p>
      <p className="blocks" role="img" aria-label={t.blocksPaid(opened, maxBlocks)}>
        {Array.from({ length: maxBlocks }, (_, i) => <i key={i} data-paid={i < opened || undefined} />)}
      </p>
      <dl>{rows.map(([name, value]) => <div key={name}><dt>{name}</dt><dd>{value}</dd></div>)}</dl>
      {children}
    </section>
  );
}

const perToken = ({ tokens_per_block }: Provider) => `You sign one for each block of up to ${tokens_per_block} tokens, and its words come out.`;

/** The payments of this answer as they are signed, the last one first. `out` is how much of each block is on screen. */
export function Vouchers({ price, empty, seller = "The AI", blocks, out, channel, lang = "en" }: { lang?: Lang; price: bigint; empty: string; seller?: string; blocks: Block[]; out: number[]; channel?: Channel }) {
  const t = CALL[lang];
  const signed = blocks.flatMap((block, i) => (block.signature ? [{ ...block, signature: block.signature, out: out[i] ?? 0 }] : []));
  return (
    <div className="vouchers">
      <h2>{t.vouchers}{signed.length > 0 && <span>{signed.length}</span>}</h2>
      {signed.length === 0 ? <p className="note">{empty}</p> : (
        <ol reversed>
          {signed.reverse().map(({ number, signature, key, out }) => {
            const tx = claimTxOf(channel, number);
            return (<li key={number}>
              <p><b>{t.block} {number}</b><span data-checked={key !== undefined || undefined}>{key ? t.checked : t.keyless}</span></p>
              <p><code title={signature}>{short(signature)}</code><span>{usdc(price * BigInt(number), lang)} {t.total}</span></p>
              {key && <p>{tx ? <a href={links.tx(tx)} target="_blank" rel="noreferrer" aria-label={`${t.block} ${number}: ${t.onStellar}`}>{t.onStellar}</a> : t.uncollected}</p>}
              <i style={{ transform: `scaleX(${out})` }} />
            </li>);
          })}
        </ol>
      )}
      {signed.length > 0 && <p className="note">{t.together(seller)}</p>}
    </div>
  );
}

function Result({ purchase, late, desk, note, wallet, provider, lang, onMoved }: { purchase: Purchase; late: boolean; note: ReactNode } & Pick<AskProps, "wallet" | "provider" | "lang" | "desk" | "onMoved">) {
  const t = TEXT[lang];
  const { stage, channel, opened, blocks, maxBlocks, price, channelBlocks = 0, channelOpened = 0 } = purchase;
  const over = stage === "finished" || stage === "failed";
  const onChain = useOnChain(channel, ({ claims, paid, deposit }) => over && (paid === deposit || (claims.at(-1)?.blocks ?? 0) >= channelOpened));
  const deposit = price * BigInt(channelBlocks);
  const paid = price * BigInt(channelOpened);
  const left = deposit - paid;
  const wait = useCountdown((over || late) && channel && left > 0n ? purchase.deadline : undefined);
  const { back, takeBack } = useTakeBack(provider, wallet, channel, lang, onMoved);
  const [useful, setUseful] = useState<boolean>();
  const signing = purchase.sign !== undefined;
  const [unsigned, setUnsigned] = useState(false);
  useEffect(() => {
    setUnsigned(false);
    if (!signing) return;
    const timer = setTimeout(() => setUnsigned(true), SIGN_WAIT_MS);
    return () => clearTimeout(timer);
  }, [signing]);

  const words = useMemo(() => wordsOf(blocks), [blocks]);
  const shown = useStream(words.reduce((total, { length }) => total + length, 0));
  // Words of each block on screen: a block starts when the one before it is all out.
  let rest = shown;
  const out = words.map(({ length }) => { const mine = Math.min(length, rest); rest -= mine; return mine; });
  const streaming = words.some(({ length }, i) => out[i]! < length);

  const locked = blocks.length > opened;
  const state = desk && purchase.sign ? `Sign the deposit of ${usdc(deposit, lang)} USDC in your wallet`
    : desk && stage === "opening" ? `Putting ${usdc(deposit, lang)} USDC in the contract`
    : desk && stage === "answering" && !purchase.searching && locked ? `Block ${opened + 1} arrived locked. Signing ${usdc(paid + price, lang)} USDC in total`
    : stage === "answering"
    ? purchase.searching ? t.searching : blocks.length ? t.answering : t.thinking
    : stage === "finished" && streaming ? t.answering
    : stage === "finished" ? (purchase.stopped ? t.stopped : t.finished)
    : stage === "failed" && !purchase.openTx ? t.unsent : t[stage];

  const vote = (value: boolean) => {
    setUseful(value);
    saveRun({ channel: channel!, question: purchase.question, model: provider.models.find((one) => BigInt(one.price_per_block) === price)!.id, at: Math.floor(Date.now() / 1_000), firstBlockMs: purchase.firstBlockMs, keyMs: purchase.keyMs, useful: value });
  };
  const claimTx = onChain?.claims.at(-1)?.tx;

  return (
    <div className="result">
      <section aria-label={t.answer}>
        <p className="progress" role="status" data-busy={!over || streaming || undefined}>{state}</p>
        {purchase.error !== undefined && <p className="notice" role="alert">{explain(purchase.error, lang)}</p>}
        {desk && unsigned && purchase.sign && (
          <p className="notice" role="alert">
            Your browser may have blocked the window of your wallet. Nothing was sent yet.{" "}
            <button type="button" className="quiet" onClick={purchase.sign}>Open my wallet</button>
          </p>
        )}
        {late && <p className="notice" role="alert">{t.late(usdc(price, lang))}</p>}
        <div className="answer">
          {blocks.map(({ sealed, text }, index) => (text === undefined
            ? <code key={index} className="locked" aria-hidden="true">{sealed.slice(0, 280)}</code>
            : words[index]!.slice(0, out[index]).map((word, i) => <span key={`${index}.${i}`} className="unlocked">{word}</span>)))}
        </div>
        {over && !streaming && opened > 0 && (
          <p className="vote">{t.useful}
            <span className="choice">
              <button type="button" aria-pressed={useful === true} onClick={() => vote(true)}>{t.yes}</button>
              <button type="button" aria-pressed={useful === false} onClick={() => vote(false)}>{t.no}</button>
            </span>
          </p>
        )}
        {desk && stage === "finished" && !streaming && opened > 0 && (
          <div className="done">
            <h2>You just paid the way your agent would.</h2>
            <p>{blocks.length} {blocks.length === 1 ? "block" : "blocks"} arrived and you paid for {opened}. {left > 0n && `The other ${usdc(left, lang)} USDC is still yours.`}</p>
            <p className="next">
              <Link href="/console/api" className="button">Add it to my app</Link>
              <Link href="/demo#steal" className="button second">Now try to steal it</Link>
            </p>
          </div>
        )}
      </section>
      {desk && (
        <Spent price={price} opened={opened} maxBlocks={maxBlocks} rows={[
          ["Deposit in the contract", channel ? `${usdc(deposit, lang)} USDC` : "Not yet"],
          ...(channel ? [[back.tx ? t.returned : "Still yours", `${usdc(left, lang)} USDC`] as [string, string]] : []),
        ]}>
          {/* In another tab, because leaving this page forgets the key that signs. */}
          {channelOpened > 0 && <p className="see"><a href={`/console/payments/${channel}`} target="_blank" rel="noreferrer">See this payment</a></p>}
          {purchase.carried !== undefined && <p className="note">{t.carried}.</p>}
          {(over || late) && channel && left > 0n && !back.tx && (wait > 0
            ? <p className="note">{t.from(clock(wait))}. Until then it pays for your next questions.</p>
            : <button type="button" className="quiet" disabled={back.busy} onClick={takeBack}>{back.busy ? t.recovering : t.recover}</button>)}
          {back.tx && <p className="note"><a href={links.tx(back.tx)} target="_blank" rel="noreferrer">{t.see}</a></p>}
          {back.error && <p className="note" role="alert">{back.error}</p>}
          {!channel && note}
          <Vouchers price={price} empty={perToken(provider)} blocks={blocks} out={words.map(({ length }, i) => (length ? out[i]! / length : 0))} channel={onChain} />
        </Spent>
      )}
      {!desk && channel && deposit > 0n && (stage !== "failed" || purchase.openTx) && (
        <dl className="receipt" aria-label={t.receipt}>
          <div>
            <dt>{t.deposit}</dt><dd>{usdc(deposit, lang)} USDC</dd>
            {purchase.reused && <dd>{t.reused}</dd>}
            {purchase.openTx && <dd><a href={links.tx(purchase.openTx)} target="_blank" rel="noreferrer">{t.see}</a></dd>}
          </div>
          <div>
            <dt>{t.paid}</dt><dd>{usdc(paid, lang)} USDC</dd>
            <dd>{t.blocks(opened, maxBlocks)}</dd>
            {purchase.carried !== undefined && <dd>{t.carried}</dd>}
            {over && channelOpened > 0 && <dd>{claimTx ? <a href={links.tx(claimTx)} target="_blank" rel="noreferrer">{t.collected}</a> : t.collecting}</dd>}
          </div>
          <div>
            <dt>{back.tx ? t.returned : t.back}</dt><dd>{usdc(left, lang)} USDC</dd>
            {over && left === 0n && <dd>{t.nothing}</dd>}
            {(over || late) && channel && left > 0n && !back.tx && (wait > 0
              ? <dd>{t.from(clock(wait))}</dd>
              : <dd><button type="button" className="quiet" disabled={back.busy} onClick={takeBack}>{back.busy ? t.recovering : t.recover}</button></dd>)}
            {back.tx && <dd><a href={links.tx(back.tx)} target="_blank" rel="noreferrer">{t.see}</a></dd>}
            {back.error && <dd role="alert">{back.error}</dd>}
          </div>
        </dl>
      )}
    </div>
  );
}
