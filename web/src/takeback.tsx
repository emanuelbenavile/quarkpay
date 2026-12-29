import { useState } from "react";
import type { Lang } from "./copy.ts";
import { links } from "./data.ts";
import { explain } from "./errors.ts";
import type { Wallet } from "./network.ts";

const TEXT = {
  en: { recover: "Take it back", back: "Back in your account" },
  es: { recover: "Recuperar", back: "De vuelta en tu cuenta" },
  pt: { recover: "Recuperar", back: "De volta na sua conta" },
};

/** Only the buyer can take the rest back, and only once the deadline has passed. */
export function TakeBack({ channel, contract, wallet, lang, busy, onDone }: {
  channel: string; contract: string; wallet: Wallet; lang: Lang; busy: string; onDone?: () => void;
}) {
  const t = TEXT[lang];
  const [status, setStatus] = useState<{ busy?: boolean; tx?: string; error?: unknown }>({});
  const takeBack = async () => {
    setStatus({ busy: true });
    try {
      // It brings the whole Stellar SDK, which the tables of the console do not need.
      const { recover } = await import("./buyer.ts");
      setStatus({ tx: (await recover(wallet, contract, channel)).tx });
      onDone?.();
    } catch (error) {
      setStatus({ error });
    }
  };
  if (status.tx) return <a href={links.tx(status.tx)} target="_blank" rel="noreferrer">{t.back}</a>;
  return (
    <>
      <button type="button" className="quiet" disabled={status.busy} onClick={takeBack}>{status.busy ? busy : t.recover}</button>
      {status.error !== undefined && <span className="note" role="alert">{explain(status.error, lang)}</span>}
    </>
  );
}
