import type { ReactNode } from "react";
import { Backdrop } from "./backdrop.tsx";
import { Logotype, Mark } from "./brand.tsx";
import { type Lang, TEXTS, useLang } from "./copy.ts";
import { amount, links, short, useSnapshot } from "./data.ts";
import { Link } from "./router.tsx";

/** Seven blocks of an answer. The filled ones are paid, the raised ones go back to the buyer. */
function Blocks({ paid, back = 0 }: { paid: number; back?: number }) {
  return (
    <svg viewBox="0 0 300 200" aria-hidden="true">
      {Array.from({ length: 7 }, (_, i) => (
        <rect key={i} className={i < paid ? "full" : "empty"} x={31 + i * 35} y={i >= 7 - back ? 22 : 45} width="28" height="110" rx="14" />
      ))}
      {back > 0 && <path className="floor" d={`M${31 + (7 - back) * 35} 155H269`} />}
    </svg>
  );
}

function Unanswered() {
  return (
    <svg className="unanswered" viewBox="0 0 300 200" aria-hidden="true">
      {[0, 1, 2].map((i) => (
        <g key={i} transform={`translate(0 ${20 + i * 58})`}>
          <circle className="full" cx="42" cy="22" r="20" />
          <rect className="empty" x="84" y="4" width="186" height="36" rx="18" />
        </g>
      ))}
    </svg>
  );
}

const DRAWINGS = [<Blocks paid={0} />, <Blocks paid={3} />, <Blocks paid={4} back={3} />];

function Panel({ id, children, className = "" }: { id?: string; children: ReactNode; className?: string }) {
  return <section id={id} className={`sheet ${className}`}>{children}</section>;
}

/** `stellar` picks where the network is explained: in its own section, or inside every step. */
export function Landing({ stellar }: { stellar: "section" | "steps" }) {
  const [lang, setLang] = useLang();
  const t = TEXTS[lang];
  const actions = (
    <p className="actions">
      <Link href="/console" className="button">{t.panel}</Link>
      <Link href="/demo" className="button second">{t.demo}</Link>
    </p>
  );

  return (
    <div className="landing">
      <Backdrop />
      <header className="bar">
        <a href="#top" aria-label="QuarkPay"><Logotype /></a>
        <nav aria-label={t.menu}>
          <a href="#how">{t.how}</a>
          {stellar === "section" && <a href="#stellar">Stellar</a>}
          <a href={links.code}>{t.code}</a>
        </nav>
        <button type="button" lang={lang === "es" ? "en" : "es"} onClick={() => setLang(lang === "es" ? "en" : "es")}>
          {lang === "es" ? "English" : "Español"}
        </button>
      </header>

      <main>
        <div className="hero" id="top">
          <Logotype />
          <div data-calm>
            <h1>{t.promise}</h1>
            {stellar === "section" && <p>{t.heroStellar}</p>}
          </div>
          {actions}
        </div>

        <Panel className="pair">
          <div>
            <h2>{t.problem.title}</h2>
            {t.problem.text.map((text) => <p key={text}>{text}</p>)}
          </div>
          <Unanswered />
        </Panel>

        <Panel id="how">
          <h2>{t.how}</h2>
          <ol className="steps">
            {t.steps.map(({ title, text, stellar: role }, i) => (
              <li key={title}>
                {DRAWINGS[i]}
                <h3>{title}</h3>
                <p>{text}</p>
                {stellar === "steps" && <p className="role"><b>{t.onStellar}</b> {role}</p>}
              </li>
            ))}
          </ol>
        </Panel>

        {t.benefits.map(({ title, line, proof }) => (
          <Panel key={title} className="pair benefit">
            <h2>{title}</h2>
            <div><p className="line">{line}</p><p>{proof}</p></div>
          </Panel>
        ))}

        <Panel>
          <h2>{t.who.title}</h2>
          <dl className="who">
            {t.who.cases.map(([name, text]) => <div key={name}><dt>{name}</dt><dd>{text}</dd></div>)}
          </dl>
        </Panel>

        {stellar === "section" && <Panel id="stellar"><OnStellar lang={lang} /></Panel>}

        <div className="closing">
          <Mark />
          <h2 data-calm>{t.closing}</h2>
          {actions}
          <p className="fine">{t.fine}</p>
        </div>
      </main>
    </div>
  );
}

function OnStellar({ lang }: { lang: Lang }) {
  const { snapshot } = useSnapshot();
  const t = TEXTS[lang].stellar;
  const last = snapshot?.events.find(({ type }) => type === "key_revealed");
  const date = new Intl.DateTimeFormat(lang, { day: "numeric", month: "long", hour: "numeric", minute: "2-digit" });
  return (
    <>
      <h2>{t.title}</h2>
      <p className="lead">{t.text}</p>
      {/* The rows keep their place while the network is read. */}
      <dl className="facts">
        <div>
          <dt>{t.contract}</dt>
          <dd>{snapshot ? <a href={links.contract(snapshot.provider.contract)}><code>{short(snapshot.provider.contract)}</code></a> : "…"}</dd>
        </div>
        <div>
          <dt>{t.last}</dt>
          <dd>
            {last ? <><a href={links.tx(last.tx)}>{amount(BigInt(last.data["paid"] ?? 0))} USDC</a><span>{date.format(last.at * 1_000)}</span></> : "…"}
          </dd>
        </div>
        <div><dt>{t.network}</dt><dd>{t.testnet}</dd></div>
      </dl>
    </>
  );
}
