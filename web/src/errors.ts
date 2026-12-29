import type { Lang } from "./copy.ts";

/** `code` is the number of the contract's error, or "signature" when the voucher is not valid. */
export class Rejected extends Error {
  code: number | "signature" | undefined;
  tx: string | undefined;
  constructor(message: string, code?: number | "signature", tx?: string) {
    super(message);
    this.code = code;
    this.tx = tx;
  }
}

type Text = Record<Lang, string>;

/** What the contract, or the USDC contract behind it, means when it says no to a buyer. */
const CODES: Record<number, Text> = {
  1: { en: "This deposit is not on Stellar. It may already be back in your account.", es: "Este depósito no está en Stellar. Puede que ya esté de vuelta en tu cuenta." },
  4: { en: "The time to answer already passed. Ask again to get a new one.", es: "El tiempo para responder ya pasó. Pregunta de nuevo para tener otro." },
  6: { en: "There is nothing left to collect in this deposit.", es: "No queda nada por cobrar en este depósito." },
  9: { en: "The deadline has not passed on Stellar yet. Try again in a few seconds.", es: "El plazo todavía no vence en Stellar. Intenta de nuevo en unos segundos." },
  10: { en: "Your account does not have enough USDC for this deposit. Get test money or pick a shorter answer.", es: "Tu cuenta no tiene USDC suficiente para este depósito. Consigue dinero de prueba o elige una respuesta más corta." },
  11: { en: "This deposit was already made. Ask again to start a new one.", es: "Este depósito ya se hizo. Pregunta de nuevo para empezar otro." },
  13: { en: "Your account cannot hold USDC yet. Get test money first.", es: "Tu cuenta todavía no puede tener USDC. Consigue dinero de prueba primero." },
};

/** Messages of the browser, of the server and of this page, and what to do about each one. */
const KNOWN: [RegExp, Text][] = [
  [/failed to fetch|load failed|network ?error/i, { en: "The page could not connect. Check your internet and try again.", es: "La página no pudo conectarse. Revisa tu internet e intenta de nuevo." }],
  [/too many (questions|requests)/, { en: "You asked too many times in a row. Wait a minute and try again.", es: "Preguntaste muchas veces seguidas. Espera un minuto e intenta de nuevo." }],
  [/free quota of today/, { en: "The AI used up its free quota for today. It comes back at 00:00 UTC. If you already made a deposit, you can take it back at the deadline.", es: "La IA agotó su cuota gratis de hoy. Vuelve a las 00:00 UTC. Si ya hiciste un depósito, puedes recuperarlo al vencer el plazo." }],
  [/Stellar did not answer/, { en: "Stellar did not answer. Try again in a minute.", es: "Stellar no respondió. Intenta de nuevo en un minuto." }],
  [/quote does not match|quote is not valid|quote was changed/, { en: "The AI changed the price it had shown, so nothing was paid. Ask again.", es: "La IA cambió el precio que había mostrado, así que no se pagó nada. Pregunta de nuevo." }],
  [/never gave the key/, { en: "The AI never gave the last key, and it was not paid for it.", es: "La IA nunca entregó la última llave, y esa parte no se pagó." }],
  [/stopped before finishing|answer was interrupted|model stopped|model returned nothing/, { en: "The AI stopped before it finished. Ask again.", es: "La IA se detuvo antes de terminar. Pregunta de nuevo." }],
  [/too close to the deadline/, { en: "The time to answer ran out. Ask again.", es: "Se acabó el tiempo para responder. Pregunta de nuevo." }],
  [/accepted a claim that it had to refuse/, { en: "The contract accepted a collection that it had to refuse.", es: "El contrato aceptó un cobro que tenía que rechazar." }],
  [/not shown the key yet/, { en: "Stellar has not shown the key yet. Try again in a minute.", es: "Stellar todavía no muestra la llave. Intenta de nuevo en un minuto." }],
];

/** Says what went wrong and what to do, in the language of the page. */
export function explain(error: unknown, lang: Lang): string {
  const message = error instanceof Error ? error.message : String(error);
  const known = KNOWN.find(([pattern]) => pattern.test(message));
  if (known) return known[1][lang];
  if (!(error instanceof Rejected)) return message;
  if (typeof error.code === "number") {
    return CODES[error.code]?.[lang]
      ?? { en: `Stellar rejected the transaction (error ${error.code}).`, es: `Stellar rechazó la transacción (error ${error.code}).` }[lang];
  }
  const detail = message.replace(/^HostError: /, "");
  return {
    en: `Stellar could not complete the transaction (${detail}). Try again in a minute.`,
    es: `Stellar no pudo completar la transacción (${detail}). Intenta de nuevo en un minuto.`,
  }[lang];
}
