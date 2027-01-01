import { type ReactNode, useEffect, useRef, useState } from "react";
import type { Kind } from "../../protocol/request.ts";
import { readyToPay, testAccounts, type TestAccounts } from "./account.ts";
import { Ask, clock, useCountdown, usdc } from "./ask.tsx";
import { Backdrop } from "./backdrop.tsx";
import { Bar, Languages } from "./bar.tsx";
import type { OpenChannel } from "./buyer.ts";
import { CALL } from "./call-copy.ts";
import { Call } from "./call.tsx";
import { CHEATS, runCheat, type Cheat, type Event } from "./cheats.ts";
import { Tabs } from "./code.tsx";
import { useLang, type Lang } from "./copy.ts";
import { type Channel, getJson, links, type Provider, short, useSnapshot } from "./data.ts";
import { explain } from "./errors.ts";
import type { Wallet } from "./network.ts";
import { useSection } from "./router.tsx";
import { TakeBack } from "./takeback.tsx";

type Words = { name: string; how: string; why: string };

const TEXT = {
  en: {
    title: "Pay only if it arrives", intro: "Buy something, or make it fail and see what you pay. We lend you an account with test money, and the payments are real transactions on Stellar testnet.",
    locked: "Your other deposits",
    lockedIntro: "What was left over from earlier purchases. You take it back when the time runs out, even if you closed the page.",
    deposit: "See the deposit", unlocks: (time: string) => `Yours again in ${time}`, taking: "Taking it back",
    creating: "Creating your test account on Stellar. It takes about 20 seconds.", failed: "The test account could not be created", retry: "Try again",
    account: "Your test account", audited: "The contract has not been audited.",
    steal: "Now try to steal", stealIntro: "Here a dishonest AI plays against you. It is another test account of your browser and its answer is a fixed text, but the contract is the same one and every attempt is recorded on Stellar.",
    run: "Try it", running: "Trying", again: "Try it again", text: "The stars you see tonight left their light years ago.",
    cheats: {
      vanish: { name: "Take the deposit and vanish", how: "You deposit for 3 blocks. The AI delivers one, collects it and disappears.", why: "The AI only got the block it delivered. The rest came back to you." },
      keepKey: { name: "Collect and keep the key", how: "You sign the payment, and the AI never sends you the key that opens the text.", why: "To collect, it had to publish the key on Stellar. You read it there and opened your text." },
      fakeKey: { name: "Collect with a fake key", how: "The AI has your signed payment and tries to collect with a key that opens nothing.", why: "The contract checks the key before paying. A false one collects nothing." },
      claimTwice: { name: "Collect twice", how: "The AI collects a block and sends the same collection again.", why: "Each block is paid once. The contract remembers what it already paid." },
      otherChannel: { name: "Use a payment from another purchase", how: "You buy twice. The AI takes the payment signed for the first purchase to collect the second.", why: "Your signature names the purchase it is for. It is worth nothing in any other." },
    } satisfies Record<Cheat, Words>,
    opened: (n: number, usd: string) => `You deposit ${usd} USDC for ${n} ${n === 1 ? "block" : "blocks"}`, openedOther: (usd: string) => `You make a second purchase of ${usd} USDC`,
    opensBlock: "The first block opens", gone: "The AI disappears without delivering the rest", kept: "The AI takes your signed payment and does not answer",
    collected: (usd: string) => `The AI collects ${usd} USDC`, found: "You read the key on Stellar and open the text", rejected: "Stellar rejects the collection",
    reason: "Error", balance: (usd: string) => `The AI's balance did not change: ${usd} USDC`, waiting: (time: string) => `You wait for the deadline: ${time}`, waited: "The deadline passed", recovered: (usd: string) => `You take back ${usd} USDC`,
    balances: (you: string[], ai: string[]) => `Your balance: ${you[0]} USDC before, ${you[1]} after. The AI: ${ai[0]} before, ${ai[1]} after`,
    see: "See it on Stellar", broke: "The attempt could not finish",
  },
  es: {
    title: "Paga solo si te llega", intro: "Compra algo, o haz que falle y mira cuánto pagas. Te prestamos una cuenta con dinero de prueba, y los pagos son transacciones reales en Stellar testnet.",
    locked: "Tus otros depósitos",
    lockedIntro: "Lo que sobró de compras anteriores. Lo recuperas cuando se acaba el tiempo, aunque hayas cerrado la página.",
    deposit: "Ver el depósito", unlocks: (time: string) => `Vuelve a ser tuyo en ${time}`, taking: "Recuperando",
    creating: "Creando tu cuenta de prueba en Stellar. Tarda unos 20 segundos.", failed: "No se pudo crear la cuenta de prueba", retry: "Intentar de nuevo",
    account: "Tu cuenta de prueba", audited: "El contrato no está auditado.",
    steal: "Ahora intenta robar", stealIntro: "Aquí juega contra ti una IA tramposa. Es otra cuenta de prueba de tu navegador y su respuesta es un texto fijo, pero el contrato es el mismo y cada intento queda registrado en Stellar.",
    run: "Intentarlo", running: "Intentando", again: "Intentarlo de nuevo", text: "Las estrellas que ves esta noche soltaron su luz hace años.",
    cheats: {
      vanish: { name: "Quedarse el depósito y desaparecer", how: "Depositas para 3 bloques. La IA entrega uno, lo cobra y desaparece.", why: "La IA solo cobró el bloque que entregó. El resto volvió a ti." },
      keepKey: { name: "Cobrar y guardarse la llave", how: "Firmas el pago y la IA nunca te envía la llave que abre el texto.", why: "Para cobrar tuvo que publicar la llave en Stellar. La leíste ahí y abriste tu texto." },
      fakeKey: { name: "Cobrar con una llave falsa", how: "La IA tiene tu pago firmado e intenta cobrar con una llave que no abre nada.", why: "El contrato revisa la llave antes de pagar. Con una falsa no se cobra nada." },
      claimTwice: { name: "Cobrar dos veces", how: "La IA cobra un bloque y envía otra vez el mismo cobro.", why: "Cada bloque se paga una vez. El contrato recuerda lo que ya pagó." },
      otherChannel: { name: "Usar el pago de otra compra", how: "Haces dos compras. La IA toma el pago firmado de la primera para cobrar la segunda.", why: "Tu firma dice para qué compra es. En cualquier otra no vale nada." },
    } satisfies Record<Cheat, Words>,
    opened: (n: number, usd: string) => `Depositas ${usd} USDC para ${n} ${n === 1 ? "bloque" : "bloques"}`, openedOther: (usd: string) => `Haces una segunda compra de ${usd} USDC`,
    opensBlock: "El primer bloque se abre", gone: "La IA desaparece sin entregar el resto", kept: "La IA toma tu pago firmado y no responde",
    collected: (usd: string) => `La IA cobra ${usd} USDC`, found: "Lees la llave en Stellar y abres el texto", rejected: "Stellar rechaza el cobro",
    reason: "Error", balance: (usd: string) => `El saldo de la IA no cambió: ${usd} USDC`, waiting: (time: string) => `Esperas a que venza el plazo: ${time}`, waited: "El plazo venció", recovered: (usd: string) => `Recuperas ${usd} USDC`,
    balances: (you: string[], ai: string[]) => `Tu saldo: ${you[0]} USDC antes, ${you[1]} después. La IA: ${ai[0]} antes, ${ai[1]} después`,
    see: "Verlo en Stellar", broke: "El intento no pudo terminar",
  },
  pt: {
    title: "Pague só se chegar", intro: "Compre algo, ou faça falhar e veja quanto paga. Emprestamos uma conta com dinheiro de teste, e os pagamentos são transações reais na testnet da Stellar.",
    locked: "Seus outros depósitos",
    lockedIntro: "O que sobrou de compras anteriores. Você recupera quando o tempo acaba, mesmo que tenha fechado a página.",
    deposit: "Ver o depósito", unlocks: (time: string) => `Volta a ser seu em ${time}`, taking: "Recuperando",
    creating: "Criando sua conta de teste na Stellar. Leva uns 20 segundos.", failed: "Não foi possível criar a conta de teste", retry: "Tentar de novo",
    account: "Sua conta de teste", audited: "O contrato não foi auditado.",
    steal: "Agora tente roubar", stealIntro: "Aqui uma IA desonesta joga contra você. É outra conta de teste do seu navegador e a resposta dela é um texto fixo, mas o contrato é o mesmo e cada tentativa fica registrada na Stellar.",
    run: "Tentar", running: "Tentando", again: "Tentar de novo", text: "As estrelas que você vê esta noite soltaram sua luz há anos.",
    cheats: {
      vanish: { name: "Ficar com o depósito e sumir", how: "Você deposita para 3 blocos. A IA entrega um, cobra por ele e some.", why: "A IA só recebeu pelo bloco que entregou. O resto voltou para você." },
      keepKey: { name: "Cobrar e guardar a chave", how: "Você assina o pagamento e a IA nunca envia a chave que abre o texto.", why: "Para cobrar, ela teve que publicar a chave na Stellar. Você a leu ali e abriu seu texto." },
      fakeKey: { name: "Cobrar com uma chave falsa", how: "A IA tem seu pagamento assinado e tenta cobrar com uma chave que não abre nada.", why: "O contrato confere a chave antes de pagar. Com uma falsa não se cobra nada." },
      claimTwice: { name: "Cobrar duas vezes", how: "A IA cobra um bloco e envia a mesma cobrança de novo.", why: "Cada bloco é pago uma vez. O contrato lembra o que já pagou." },
      otherChannel: { name: "Usar o pagamento de outra compra", how: "Você faz duas compras. A IA pega o pagamento assinado da primeira para cobrar a segunda.", why: "Sua assinatura diz para qual compra ela vale. Em qualquer outra não vale nada." },
    } satisfies Record<Cheat, Words>,
    opened: (n: number, usd: string) => `Você deposita ${usd} USDC para ${n} ${n === 1 ? "bloco" : "blocos"}`, openedOther: (usd: string) => `Você faz uma segunda compra de ${usd} USDC`,
    opensBlock: "O primeiro bloco se abre", gone: "A IA some sem entregar o resto", kept: "A IA pega seu pagamento assinado e não responde",
    collected: (usd: string) => `A IA cobra ${usd} USDC`, found: "Você lê a chave na Stellar e abre o texto", rejected: "A Stellar rejeita a cobrança",
    reason: "Erro", balance: (usd: string) => `O saldo da IA não mudou: ${usd} USDC`, waiting: (time: string) => `Você espera o prazo vencer: ${time}`, waited: "O prazo venceu", recovered: (usd: string) => `Você recupera ${usd} USDC`,
    balances: (you: string[], ai: string[]) => `Seu saldo: ${you[0]} USDC antes, ${you[1]} depois. A IA: ${ai[0]} antes, ${ai[1]} depois`,
    see: "Ver na Stellar", broke: "A tentativa não pôde terminar",
  },
};

export function Demo() {
  const [lang, setLang] = useLang();
  const t = TEXT[lang];
  const [ready, setReady] = useState<{ accounts: TestAccounts; provider: Provider }>();
  const [error, setError] = useState<unknown>();
  const [attempt, setAttempt] = useState(0);
  const [current, setCurrent] = useState<string>();

  useEffect(() => {
    let left = false;
    setError(undefined);
    Promise.all([testAccounts(), getJson<Provider>("/provider")]).then(
      ([accounts, provider]) => { if (!left) setReady({ accounts, provider }); },
      (reason: unknown) => { if (!left) setError(reason); },
    );
    return () => { left = true; };
  }, [attempt]);

  return (
    <div className="landing demo">
      <Backdrop />
      <Bar lang={lang} />
      <Languages lang={lang} setLang={setLang} place="corner" />
      <main>
        <div className="intro" data-calm><h1>{t.title}</h1><p>{t.intro}</p></div>
        <section className="sheet">
          {ready
            ? <>
                <Shop wallet={ready.accounts.buyer} provider={ready.provider} lang={lang} onOpen={setCurrent} />
                <p className="note">
                  {t.account}: <a href={links.account(ready.accounts.buyer.address)} target="_blank" rel="noreferrer"><code>{short(ready.accounts.buyer.address)}</code></a>. {t.audited}
                </p>
              </>
            : error !== undefined
              ? <div role="alert"><p>{t.failed}. {explain(error, lang)}</p><button type="button" className="button dark" onClick={() => setAttempt(attempt + 1)}>{t.retry}</button></div>
              : <p className="progress" role="status" data-busy>{t.creating}</p>}
        </section>
        {ready && <Deposits {...ready} lang={lang} current={current} />}
        {ready && <Cheats {...ready} lang={lang} />}
      </main>
      <Languages lang={lang} setLang={setLang} place="foot" />
    </div>
  );
}

/** The web page goes first, because it is the one that can be made to fail. */
const ORDER: Kind[] = ["data", "image", "translation", "voice", "text"];

/** One of each thing that QuarkPay sells. What others sell is in the console. */
function Shop({ wallet, provider, lang, onOpen }: { wallet: Wallet; provider: Provider; lang: Lang; onOpen: (channel: string | undefined) => void }) {
  const t = CALL[lang];
  const ours = provider.services.filter(({ by }) => !by);
  const kinds = ORDER.filter((kind) => kind === "text" || ours.some((one) => one.kind === kind));
  const [kind, setKind] = useState(kinds[0]!);
  // They live here, so that going from one tab to another does not forget a deposit.
  const channels = useRef<OpenChannel[]>([]);
  const payer = { wallet, provider, lang, onOpen, channels: channels.current };
  return (
    <>
      <div className="kinds">
        <Tabs label={t.buy} value={kind} onChange={(next) => { setKind(next); onOpen(undefined); }} tabs={kinds.map((value) => ({ value, title: t.kinds[value] }))} />
      </div>
      {kind === "text" ? <Ask {...payer} /> : <Call key={kind} {...payer} prepare={readyToPay} services={ours.filter((one) => one.kind === kind)} />}
    </>
  );
}

/** What this account still has locked, so an error or a reload never hides its money. */
function Deposits({ accounts, provider, lang, current }: {
  accounts: TestAccounts; provider: Provider; lang: Lang; current: string | undefined;
}) {
  const t = TEXT[lang];
  const { snapshot } = useSnapshot();
  // They load late and above the cheats, so whoever came for the cheats has to be taken there again.
  useSection(snapshot !== undefined);
  // A row stays after its money is back, so the visitor can open the transaction.
  const [taken, setTaken] = useState<string[]>([]);
  const mine = snapshot?.channels.filter((channel) => (
    channel.buyer === accounts.buyer.address && channel.id !== current
    && (taken.includes(channel.id) || channel.state === "open" || channel.state === "refundable")
  )) ?? [];
  if (mine.length === 0) return null;
  return (
    <section className="sheet">
      <h2>{t.locked}</h2>
      <p className="lead">{t.lockedIntro}</p>
      <ul className="deposits">
        {mine.map((channel) => (
          <Deposit key={channel.id} channel={channel} lang={lang}>
            <TakeBack channel={channel.id} contract={provider.contract} wallet={accounts.buyer} lang={lang} busy={t.taking} onDone={() => setTaken((ids) => [...ids, channel.id])} />
          </Deposit>
        ))}
      </ul>
    </section>
  );
}

function Deposit({ channel, lang, children }: { channel: Channel; lang: Lang; children: ReactNode }) {
  const t = TEXT[lang];
  const wait = useCountdown(channel.deadline);
  return (
    <li>
      <span>{usdc(channel.deposit - channel.paid, lang)} USDC <a href={links.tx(channel.openTx)} target="_blank" rel="noreferrer">{t.deposit}</a></span>
      {wait > 0 ? <span>{t.unlocks(clock(wait))}</span> : <span>{children}</span>}
    </li>
  );
}

function Cheats({ accounts, provider, lang }: { accounts: TestAccounts; provider: Provider; lang: Lang }) {
  const t = TEXT[lang];
  const [cheat, setCheat] = useState<Cheat>("vanish");
  const [events, setEvents] = useState<Event[]>([]);
  const [status, setStatus] = useState<"idle" | "running" | "done" | "failed">("idle");
  const [error, setError] = useState<unknown>();
  useSection();

  const pick = (next: Cheat) => { setCheat(next); setEvents([]); setStatus("idle"); };
  const run = async () => {
    setEvents([]);
    setStatus("running");
    try {
      await runCheat(cheat, accounts, provider, t.text, (event) => setEvents((seen) => [...seen, event]));
      setStatus("done");
    } catch (reason) {
      setError(reason);
      setStatus("failed");
    }
  };
  const { name, how, why } = t.cheats[cheat];

  return (
    <section className="sheet" id="steal">
      <h2>{t.steal}</h2>
      <p className="lead">{t.stealIntro}</p>
      <div className="cheats">
        <div className="tricks">
          {CHEATS.map((one) => (
            <button key={one} type="button" aria-pressed={one === cheat} disabled={status === "running"} onClick={() => pick(one)}>{t.cheats[one].name}</button>
          ))}
        </div>
        <div>
          <h3>{name}</h3>
          <p>{how}</p>
          <button type="button" className="button dark" disabled={status === "running"} onClick={run}>
            {status === "running" ? t.running : status === "idle" ? t.run : t.again}
          </button>
          <ol className="log" aria-live="polite">
            {events.map((event, index) => <Step key={index} event={event} lang={lang} last={index === events.length - 1} />)}
          </ol>
          {status === "done" && <p className="verdict">{why}</p>}
          {status === "failed" && <p className="notice" role="alert">{t.broke}. {explain(error, lang)}</p>}
        </div>
      </div>
    </section>
  );
}

function Step({ event, lang, last }: { event: Event; lang: Lang; last: boolean }) {
  const t = TEXT[lang];
  const wait = useCountdown(event.type === "waiting" && last ? event.until : undefined);
  const said = () => {
    switch (event.type) {
      case "opened": return t.opened(event.blocks, usdc(event.amount, lang));
      case "openedOther": return t.openedOther(usdc(event.amount, lang));
      case "opensBlock": return t.opensBlock;
      case "gone": return t.gone;
      case "kept": return t.kept;
      case "collected": return t.collected(usdc(event.amount, lang));
      case "found": return t.found;
      case "rejected": return t.rejected;
      case "waiting": return wait > 0 ? t.waiting(clock(wait)) : t.waited;
      case "recovered": return t.recovered(usdc(event.amount, lang));
      case "balances": return t.balances(...([event.you, event.ai].map(({ before, after }) => [usdc(before, lang), usdc(after, lang)]) as [string[], string[]]));
    }
  };
  return (
    <li>
      {/* The countdown changes every second, and nobody wants to hear all of them. */}
      <span aria-live={event.type === "waiting" ? "off" : undefined}>{said()}</span>
      {"text" in event && <q>{event.text}</q>}
      {event.type === "rejected" && (
        <small>{t.reason}: <code>{event.reason}</code>. {event.before === event.after && t.balance(usdc(event.after, lang))}</small>
      )}
      {"tx" in event && event.tx && <a href={links.tx(event.tx)} target="_blank" rel="noreferrer">{t.see}</a>}
    </li>
  );
}
