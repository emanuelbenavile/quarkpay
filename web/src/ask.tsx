import { useEffect, useRef, useState, type FormEvent } from "react";
import { buy, findChannel, type OpenChannel, recover, type Purchase } from "./buyer.ts";
import type { Lang } from "./copy.ts";
import { amount, getJson, links, toChannels, type Channel, type Provider } from "./data.ts";
import { explain } from "./errors.ts";
import type { ChannelEvent } from "../../protocol/events.ts";
import type { Wallet } from "./network.ts";
import { saveRun } from "./runs.ts";

const LENGTHS = [2, 4, 8];
/** One deposit for several questions: five of the longest answers, or 15 minutes. */
const CHANNEL_BLOCKS = 40;
const CHANNEL_SECONDS = 900;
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

/** What the ledger says about this channel. The page asks until it is settled. */
function useOnChain(channel: string | undefined, settled: (channel: Channel) => boolean): Channel | undefined {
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
  wallet: Wallet;
  provider: Provider;
  lang: Lang;
  /** Shows the controls of the model. */
  parameters?: boolean;
  /** What the account can deposit, when the page knows it. */
  balance?: bigint;
  /** Money entered or left the account. */
  onMoved?: () => void;
  /** The deposit of the question on screen, whose receipt already offers to take the rest back. */
  onOpen?: (channel: string | undefined) => void;
}

export function Ask({ wallet, provider, lang, parameters = false, balance, onMoved, onOpen }: AskProps) {
  const t = TEXT[lang];
  const [question, setQuestion] = useState("");
  const [model, setModel] = useState(provider.models[0]!.id);
  const [maxBlocks, setMaxBlocks] = useState(4);
  const [temperature, setTemperature] = useState(0.6);
  const [purchase, setPurchase] = useState<Purchase>();
  const stop = useRef<AbortController>(undefined);
  const channels = useRef<OpenChannel[]>([]);
  const [asked, setAsked] = useState(0);
  const [waited, setWaited] = useState(false);
  const late = waited && purchase?.searching === true;
  const busy = purchase !== undefined && purchase.stage !== "finished" && purchase.stage !== "failed" && !late;
  const chosen = provider.models.find(({ id }) => id === model)!;
  const price = BigInt(chosen.price_per_block);
  const open = findChannel(channels.current, { wallet, provider, model, maxBlocks });
  const available = open && price * BigInt(open.quote.max_blocks - open.opened);
  // An account with less than the usual deposit can still ask, for fewer questions.
  const affordable = balance === undefined ? CHANNEL_BLOCKS : Number(balance / price);
  const channelBlocks = Math.max(maxBlocks, Math.min(CHANNEL_BLOCKS, affordable));
  const missing = !open && affordable < maxBlocks;

  useEffect(() => () => stop.current?.abort(), []);
  useEffect(() => {
    setWaited(false);
    if (!purchase?.searching) return;
    const timer = setTimeout(() => setWaited(true), KEY_WAIT_MS);
    return () => clearTimeout(timer);
  }, [purchase?.searching, asked]);
  useEffect(() => { onOpen?.(purchase?.channel); }, [purchase?.channel, onOpen]);
  useEffect(() => { if (purchase?.channel) onMoved?.(); }, [purchase?.channel, onMoved]);

  const ask = async (event: FormEvent) => {
    event.preventDefault();
    const content = question.trim();
    if (!content || busy || missing) return;
    // An answer that still waits for a key pays for nothing after it, and leaves the screen.
    stop.current?.abort();
    const mine = new AbortController();
    stop.current = mine;
    setAsked(asked + 1);
    const words = Math.round(maxBlocks * provider.tokens_per_block * 0.55);
    let last: Purchase | undefined;
    await buy({
      wallet, provider, model, maxBlocks, channelBlocks, seconds: CHANNEL_SECONDS,
      messages: [{ role: "system", content: `${t.system} Use at most ${words} words.` }, { role: "user", content }],
      ...(parameters && { temperature }),
    }, mine.signal, (next) => {
      last = next;
      if (stop.current === mine) setPurchase(next);
    }, channels.current);
    if (last?.channel) {
      saveRun({ channel: last.channel, question: last.question, text: content, model, at: Math.floor(Date.now() / 1_000), firstBlockMs: last.firstBlockMs, keyMs: last.keyMs });
    }
  };

  return (
    <div className="ask">
      <form onSubmit={ask}>
        <label htmlFor="question">{t.question}</label>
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
        <p className="ideas">
          {t.ideas.map((idea) => <button key={idea} type="button" className="quiet" onClick={() => setQuestion(idea)}>{idea}</button>)}
        </p>
        <div className="options">
          <label>{t.model}
            <select value={model} disabled={busy} onChange={({ target }) => setModel(target.value)}>
              {provider.models.map(({ id, name, price_per_block }) => (
                <option key={id} value={id}>{name}, {usdc(BigInt(price_per_block), lang)} USDC {t.perBlock}</option>
              ))}
            </select>
          </label>
          <label>{t.length}
            <select value={maxBlocks} disabled={busy} onChange={({ target }) => setMaxBlocks(Number(target.value))}>
              {LENGTHS.map((blocks) => <option key={blocks} value={blocks}>{t.tokens(blocks * provider.tokens_per_block)}</option>)}
            </select>
          </label>
          {parameters && (
            <label>{t.temperature} {temperature.toFixed(1)}
              <input type="range" min={0} max={2} step={0.1} value={temperature} disabled={busy} onChange={({ target }) => setTemperature(Number(target.value))} />
            </label>
          )}
        </div>
        <div className="send">
          {/* The keys keep these two buttons apart: in one shared button, a click on Stop would also send the form. */}
          {busy
            ? <button key="stop" type="button" className="button dark" disabled={purchase.stage !== "answering"} onClick={() => stop.current?.abort()}>{t.stop}</button>
            : <button key="ask" type="submit" className="button dark" disabled={missing}>{purchase ? t.again : t.ask}</button>}
          <p className="note">{available !== undefined ? t.same(usdc(available, lang)) : (missing && !busy ? t.missing : t.most)(usdc(price * BigInt(channelBlocks), lang))}</p>
        </div>
      </form>
      {purchase && <Result key={asked} {...{ purchase, late, wallet, provider, lang, onMoved }} linked={parameters} />}
    </div>
  );
}

function Result({ purchase, late, linked, wallet, provider, lang, onMoved }: { purchase: Purchase; late: boolean; linked?: boolean } & Pick<AskProps, "wallet" | "provider" | "lang" | "onMoved">) {
  const t = TEXT[lang];
  const { stage, channel, opened, blocks, maxBlocks, price, channelBlocks = 0, channelOpened = 0 } = purchase;
  const over = stage === "finished" || stage === "failed";
  const onChain = useOnChain(channel, ({ claims, paid, deposit }) => over && (paid === deposit || (claims.at(-1)?.blocks ?? 0) >= channelOpened));
  const deposit = price * BigInt(channelBlocks);
  const paid = price * BigInt(channelOpened);
  const left = deposit - paid;
  const wait = useCountdown((over || late) && channel && left > 0n ? purchase.deadline : undefined);
  const [back, setBack] = useState<{ tx?: string; busy?: boolean; error?: string }>({});
  const [useful, setUseful] = useState<boolean>();

  const state = stage === "answering"
    ? purchase.searching ? t.searching : blocks.length ? t.answering : t.thinking
    : stage === "finished" ? (purchase.stopped ? t.stopped : t.finished)
    : stage === "failed" && !purchase.openTx ? t.unsent : t[stage];

  const takeBack = async () => {
    setBack({ busy: true });
    try {
      setBack({ tx: (await recover(wallet, provider.contract, channel!)).tx });
      onMoved?.();
    } catch (error) {
      setBack({ error: explain(error, lang) });
    }
  };
  const vote = (value: boolean) => {
    setUseful(value);
    saveRun({ channel: channel!, question: purchase.question, model: provider.models.find((one) => BigInt(one.price_per_block) === price)!.id, at: Math.floor(Date.now() / 1_000), firstBlockMs: purchase.firstBlockMs, keyMs: purchase.keyMs, useful: value });
  };
  const claimTx = onChain?.claims.at(-1)?.tx;

  return (
    <div className="result">
      <section aria-label={t.answer}>
        <p className="progress" role="status" data-busy={!over || undefined}>{state}</p>
        {purchase.error !== undefined && <p className="notice" role="alert">{explain(purchase.error, lang)}</p>}
        {late && <p className="notice" role="alert">{t.late(usdc(price, lang))}</p>}
        <div className="answer">
          {blocks.map(({ sealed, text }, index) => (text === undefined
            ? <code key={index} className="locked" aria-hidden="true">{sealed.slice(0, 280)}</code>
            : <span key={index} className="unlocked">{text}</span>))}
        </div>
        {over && opened > 0 && (
          <p className="vote">{t.useful}
            <span className="choice">
              <button type="button" aria-pressed={useful === true} onClick={() => vote(true)}>{t.yes}</button>
              <button type="button" aria-pressed={useful === false} onClick={() => vote(false)}>{t.no}</button>
            </span>
          </p>
        )}
      </section>
      {deposit > 0n && (stage !== "failed" || purchase.openTx) && (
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
            {/* In another tab, because leaving this page forgets the key that signs. */}
            {linked && channelOpened > 0 && <dd className="see"><a href={`/console/payments/${channel}`} target="_blank" rel="noreferrer">See this payment</a></dd>}
          </div>
        </dl>
      )}
    </div>
  );
}
