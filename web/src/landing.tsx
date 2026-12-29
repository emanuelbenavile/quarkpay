import { type ReactNode, useEffect, useRef, useState } from "react";
import { Backdrop } from "./backdrop.tsx";
import { Logotype, Mark } from "./brand.tsx";
import { type Lang, TEXTS, useLang } from "./copy.ts";
import { amount, links, short, useSnapshot } from "./data.ts";
import { Guide, Says } from "./guide/guide.tsx";
import { PAID, paidAt } from "./guide/pace.ts";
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

const SCENES = ["cap", "pay", "back"] as const;

/** A white sheet. The guide peeks over its edge. */
function Panel({ id, side = "right", children, className = "" }: { id?: string; side?: "left" | "right"; children: ReactNode; className?: string }) {
  return (
    <section id={id} data-tour="sheet" className={`sheet ${className}`}>
      <i className={`perch ${side}`} data-stage="perch" data-side={side} aria-hidden="true" />
      {children}
    </section>
  );
}

/** A part of the tour: it stays on screen while the scroll moves the scene. The drawing is for browsers without 3D. */
function Act({ id, scene, drawing, children }: { id?: string; scene: string; drawing: ReactNode; children: ReactNode }) {
  return (
    <section id={id} data-tour="pinned" className={`act ${scene}`}>
      <div className="act-view">
        <div className="act-text" data-calm>{children}</div>
        <div className="act-stage" data-stage={scene}>{drawing}</div>
      </div>
    </section>
  );
}

/** The example answer. Each piece opens when its block is paid. */
function Answer({ lang }: { lang: Lang }) {
  const t = TEXTS[lang].example, box = useRef<HTMLDivElement>(null), [paid, setPaid] = useState(0);
  useEffect(() => {
    const read = () => {
      const act = box.current!.closest("section")!.getBoundingClientRect(), p = -act.top / Math.max(1, act.height - innerHeight);
      setPaid(Array.from({ length: PAID }, (_, i) => p > paidAt(i) + 0.05).filter(Boolean).length);
    };
    read();
    addEventListener("scroll", read, { passive: true });
    addEventListener("resize", read);
    return () => { removeEventListener("scroll", read); removeEventListener("resize", read); };
  }, []);
  const price = new Intl.NumberFormat(lang, { minimumFractionDigits: 2 });
  return (
    <div ref={box} className="example">
      <p><b>{t.question}</b> <small>{t.label}</small></p>
      <p>{t.answer.map((piece, i) => <span key={piece} className={i < paid ? "piece open" : "piece"}>{piece} </span>)}</p>
      <p className="tally"><strong>{price.format(paid * 0.01)}</strong> {t.of} {price.format(0.07)} USDC</p>
    </div>
  );
}

/** `stellar` picks where the network is explained: in its own section, or inside every step. */
export function Landing({ stellar }: { stellar: "section" | "steps" }) {
  const [lang, setLang] = useLang();
  const t = TEXTS[lang];
  const page = useRef<HTMLDivElement>(null);
  const actions = (
    <p className="actions">
      <Link href="/console" className="button">{t.panel}</Link>
      <Link href="/demo" className="button second">{t.demo}</Link>
    </p>
  );

  return (
    <div className="landing" ref={page}>
      <Backdrop />
      <Guide page={page} />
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
        <div className="hero" id="top" data-tour="hero">
          <div className="word"><Logotype /><i data-stage="hero" aria-hidden="true" /></div>
          <div data-calm>
            <h1>{t.promise}</h1>
            {stellar === "section" && <p>{t.heroStellar}</p>}
          </div>
          {actions}
          <Says>{t.says.hero}</Says>
        </div>

        <Act scene="problem" drawing={<Unanswered />}>
          <h2>{t.problem.title}</h2>
          {t.problem.text.map((text) => <p key={text}>{text}</p>)}
          <Says>{t.says.problem}</Says>
        </Act>

        <div id="how">
          <h2 className="hidden">{t.how}</h2>
          {t.steps.map(({ title, text, stellar: role }, i) => (
            <Act key={title} scene={SCENES[i]!} drawing={DRAWINGS[i]}>
              <p className="count">{t.how} · {i + 1}/3</p>
              <h3>{title}</h3>
              <p>{text}</p>
              {stellar === "steps" && <p className="role"><b>{t.onStellar}</b> {role}</p>}
              {i === 1 ? <Answer lang={lang} /> : <Says>{t.says[SCENES[i]!]}</Says>}
            </Act>
          ))}
        </div>

        {t.benefits.map(({ title, line, proof }, i) => (
          <Panel key={title} side={i % 2 ? "left" : "right"} className="pair benefit">
            <h2>{title}</h2>
            <div><p className="line">{line}</p><p>{proof}</p></div>
          </Panel>
        ))}

        <Panel side="left">
          <h2>{t.who.title}</h2>
          <dl className="who">
            {t.who.cases.map(([name, text]) => <div key={name}><dt>{name}</dt><dd>{text}</dd></div>)}
          </dl>
        </Panel>

        {stellar === "section" && <Panel id="stellar"><OnStellar lang={lang} /></Panel>}

        <div className="closing" data-tour="closing">
          <div className="closing-stage" data-stage="closing"><Mark /></div>
          <h2 data-calm>{t.closing}</h2>
          {actions}
          <Says>{t.says.closing}</Says>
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
