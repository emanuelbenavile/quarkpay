import { Logotype } from "./brand.tsx";
import { type Lang, LANGS, TEXTS } from "./copy.ts";
import { Link } from "./router.tsx";

/** The bar on top of every page that is not the console. */
export function Bar({ lang, home = false }: { lang: Lang; home?: boolean }) {
  const t = TEXTS[lang];
  return (
    <header className="bar">
      {home ? <a href="#top" aria-label="QuarkPay"><Logotype /></a> : <Link href="/" aria-label="QuarkPay"><Logotype /></Link>}
      <nav aria-label={t.menu}>
        <a className="how" href={home ? "#how" : "/#how"}>{t.how}</a>
        <Link href="/docs">Docs</Link>
      </nav>
      <Link href="/console" className="button">{t.console}</Link>
    </header>
  );
}

/** On a wide screen it sits in the corner, away from the bar. On a narrow one, at the end of the page. */
export function Languages({ lang, setLang, place }: { lang: Lang; setLang: (lang: Lang) => void; place: "corner" | "foot" }) {
  return (
    <label className={`languages ${place}`}>
      <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M10 1.5A8.5 8.5 0 1 0 10 18.5A8.5 8.5 0 1 0 10 1.5ZM1.5 10H18.5M10 1.5C5 6.5 5 13.5 10 18.5C15 13.5 15 6.5 10 1.5Z" /></svg>
      <select aria-label={TEXTS[lang].language} value={lang} onChange={(event) => setLang(event.target.value as Lang)}>
        {LANGS.map(([code, name]) => <option key={code} value={code} lang={code}>{name}</option>)}
      </select>
    </label>
  );
}
