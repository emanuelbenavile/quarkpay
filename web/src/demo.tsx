import { Backdrop } from "./backdrop.tsx";
import { Logotype } from "./brand.tsx";
import { Link } from "./router.tsx";
import { useLang } from "./copy.ts";

const TEXT = {
  es: { title: "La demo llega pronto", text: "Mientras tanto, el panel ya muestra los pagos reales en Stellar testnet.", panel: "Abrir el panel", home: "Volver al inicio" },
  en: { title: "The demo is on its way", text: "Meanwhile, the console already shows the real payments on Stellar testnet.", panel: "Open the console", home: "Back to the start" },
};

export function Demo() {
  const [lang] = useLang();
  const t = TEXT[lang];
  return (
    <div className="landing">
      <Backdrop />
      <main className="closing">
        <Logotype />
        <div data-calm><h1>{t.title}</h1><p>{t.text}</p></div>
        <p className="actions">
          <Link href="/console" className="button">{t.panel}</Link>
          <Link href="/" className="button second">{t.home}</Link>
        </p>
      </main>
    </div>
  );
}
