import { useEffect, useRef } from "react";
import { Mark } from "./brand.tsx";
import { amount, links, useSnapshot, when } from "./data.ts";
import { Link } from "./router.tsx";
import { drawTexture, type Tones } from "./texture.ts";

const TONES: Record<"violet" | "white", Tones> = {
  violet: { ground: [0.133, 0.055, 0.314], low: [0.30, 0.17, 0.62], high: [0.96, 0.94, 1] },
  white: { ground: [1, 1, 1], low: [0.90, 0.87, 0.98], high: [0.43, 0.23, 0.92] },
};

const STEPS = [
  ["Your app locks a deposit", "It opens a channel on Stellar with a price per block and a deadline. The provider cannot take the deposit without answering."],
  ["The answer arrives locked", "Each block of up to 100 tokens is encrypted. Your app checks it before paying, and signs a voucher for that block only."],
  ["The key is what gets paid", "The provider hands over the key and the block opens. To collect the money, it has to publish that same key on Stellar."],
];

const CHEATS = [
  ["The AI goes silent", "You recover the rest of the deposit after the deadline."],
  ["The AI keeps the key", "It cannot collect without publishing it, and then you read it on Stellar."],
  ["The AI sends a false key", "The contract checks it against the lock and does not pay."],
  ["The AI tries to collect twice", "The contract counts the blocks it already paid."],
];

export function Landing() {
  const canvas = useRef<HTMLCanvasElement>(null);
  const tone = new URLSearchParams(location.search).get("hero") === "white" ? "white" : "violet";
  useEffect(() => drawTexture(canvas.current!, TONES[tone]), [tone]);

  return (
    <div className="landing">
      <header className={`hero ${tone}`}>
        <canvas ref={canvas} aria-hidden="true" />
        <nav className="hero-nav">
          <Link href="/" className="brand"><Mark />QuarkPay</Link>
          <a href={links.code}>Source code</a>
        </nav>
        <div className="hero-words">
          <h1>Pay AI per token.<br />No answer, you get your money back.</h1>
          <p>Every block of the answer arrives locked. Stellar pays the provider only for the keys that open them.</p>
          <Link href="/console" className="button">Open the console</Link>
        </div>
        <LastPayment />
      </header>

      <main>
        <section>
          <h2>How one answer gets paid</h2>
          <ol className="steps">
            {STEPS.map(([title, text]) => <li key={title}><h3>{title}</h3><p>{text}</p></li>)}
          </ol>
        </section>
        <section>
          <h2>What happens when somebody cheats</h2>
          <dl className="cheats">
            {CHEATS.map(([cheat, result]) => <div key={cheat}><dt>{cheat}</dt><dd>{result}</dd></div>)}
          </dl>
        </section>
      </main>

      <footer>
        <p>QuarkPay runs on Stellar testnet, with test money. The contract has not been audited.</p>
        <a href={links.code}>Source code</a>
      </footer>
    </div>
  );
}

/** Proof that this works, taken from the network. Nothing is shown until there is one. */
function LastPayment() {
  const { snapshot } = useSnapshot();
  const last = snapshot?.events.find(({ type }) => type === "key_revealed");
  if (!last) return <p className="last-payment" />;
  return (
    <p className="last-payment">
      Last payment on testnet: {amount(BigInt(last.data["paid"] ?? 0))} USDC, {when(last.at)}.{" "}
      <a href={links.tx(last.tx)}>See the transaction</a>
    </p>
  );
}
