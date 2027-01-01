import type { ReactNode } from "react";
import { Backdrop } from "./backdrop.tsx";
import { Bar, Languages } from "./bar.tsx";
import { Logotype, Mark } from "./brand.tsx";
import { type Lang, TEXTS, useLang } from "./copy.ts";
import { amount, links, short, useSnapshot } from "./data.ts";
import { BlockIcon, ReceiptIcon, VoucherIcon } from "./icons.tsx";
import { Link, useSection } from "./router.tsx";
import { HowItWorks, PayAndPray } from "./scene.tsx";

const BENEFITS = [<BlockIcon />, <ReceiptIcon />, <VoucherIcon />];

/** The official logo, unaltered. */
const StellarLogo = () => <img src="/stellar-white.png" alt="Stellar" width="720" height="180" />;

function Panel({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <section className={`sheet ${className}`}>{children}</section>;
}

export function Landing() {
  const [lang, setLang] = useLang();
  const t = TEXTS[lang];
  useSection();
  const actions = (
    <p className="actions">
      <Link href="/console" className="button">{t.panel}</Link>
      <Link href="/demo" className="button second">{t.demo}</Link>
    </p>
  );

  return (
    <div className="landing">
      <Backdrop />
      <Bar lang={lang} home />
      <Languages lang={lang} setLang={setLang} place="corner" />

      <main>
        <div className="hero" id="top">
          <Logotype />
          <h1 data-calm>{t.promise}</h1>
          {actions}
          <p className="powered">Powered by <StellarLogo /></p>
        </div>

        <PayAndPray lang={lang} />
        <HowItWorks lang={lang} />

        <Panel className="benefits">
          {t.benefits.map(({ title, line, proof }, i) => (
            <div key={title}>
              {BENEFITS[i]}
              <h2>{title}</h2>
              <div><p className="line">{line}</p><p>{proof}</p></div>
            </div>
          ))}
        </Panel>

        <Panel>
          <h2>{t.who.title}</h2>
          <dl className="who">
            {t.who.cases.map(([name, text]) => <div key={name}><dt>{name}</dt><dd>{text}</dd></div>)}
          </dl>
          <p className="actions"><Link href="/console/services" className="button second">{t.who.sell}</Link></p>
        </Panel>

        <Panel className="band"><OnStellar lang={lang} /></Panel>

        <div className="closing">
          <Mark />
          <h2 data-calm>{t.closing}</h2>
          {actions}
          <p className="fine">{t.fine} {t.notice}</p>
          <Languages lang={lang} setLang={setLang} place="foot" />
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
      <div>
        <p className="powered">Powered by <StellarLogo /></p>
        <h2>{t.title}</h2>
        <p>{t.text}</p>
      </div>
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
