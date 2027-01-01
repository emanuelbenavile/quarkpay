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
  1: { en: "This deposit is not on Stellar. It may already be back in your account.", es: "Este depósito no está en Stellar. Puede que ya esté de vuelta en tu cuenta.", pt: "Este depósito não está na Stellar. Talvez já esteja de volta na sua conta." },
  4: { en: "The time to answer already passed. Ask again to get a new one.", es: "El tiempo para responder ya pasó. Pregunta de nuevo para tener otro.", pt: "O tempo para responder já passou. Pergunte de novo para ter outro." },
  6: { en: "There is nothing left to collect in this deposit.", es: "No queda nada por cobrar en este depósito.", pt: "Não resta nada para cobrar neste depósito." },
  9: { en: "The deadline has not passed on Stellar yet. Try again in a few seconds.", es: "El plazo todavía no vence en Stellar. Intenta de nuevo en unos segundos.", pt: "O prazo ainda não venceu na Stellar. Tente de novo em alguns segundos." },
  10: { en: "Your account does not have enough USDC for this deposit. Get test money or pick a shorter answer.", es: "Tu cuenta no tiene USDC suficiente para este depósito. Consigue dinero de prueba o elige una respuesta más corta.", pt: "Sua conta não tem USDC suficiente para este depósito. Pegue dinheiro de teste ou escolha uma resposta mais curta." },
  11: { en: "This deposit was already made. Ask again to start a new one.", es: "Este depósito ya se hizo. Pregunta de nuevo para empezar otro.", pt: "Este depósito já foi feito. Pergunte de novo para começar outro." },
  13: { en: "Your account cannot hold USDC yet. Get test money first.", es: "Tu cuenta todavía no puede tener USDC. Consigue dinero de prueba primero.", pt: "Sua conta ainda não pode ter USDC. Pegue dinheiro de teste primeiro." },
};

const WHO: Record<string, Text> = {
  "The API": { en: "The API", es: "La API", pt: "A API" },
  "The page": { en: "The page", es: "La página", pt: "A página" },
};
const of = (who: string, { en, es, pt }: Text): Text => ({ en: `${WHO[who]!.en} ${en}`, es: `${WHO[who]!.es} ${es}`, pt: `${WHO[who]!.pt} ${pt}` });

/** Messages of the browser, of the server and of this page, and what to do about each one. */
const KNOWN: [RegExp, Text | ((found: RegExpExecArray) => Text)][] = [
  [/failed to fetch|load failed|network ?error/i, { en: "The page could not connect. Check your internet and try again.", es: "La página no pudo conectarse. Revisa tu internet e intenta de nuevo.", pt: "A página não conseguiu se conectar. Verifique sua internet e tente de novo." }],
  [/too many (questions|requests)/, { en: "You tried too many times in a row. Wait a minute and try again.", es: "Lo intentaste muchas veces seguidas. Espera un minuto e intenta de nuevo.", pt: "Você tentou muitas vezes seguidas. Espere um minuto e tente de novo." }],
  [/free quota of today/, { en: "The AI used up its free quota for today. It comes back at 00:00 UTC. If you already made a deposit, you can take it back at the deadline.", es: "La IA agotó su cuota gratis de hoy. Vuelve a las 00:00 UTC. Si ya hiciste un depósito, puedes recuperarlo al vencer el plazo.", pt: "A IA usou toda a cota grátis de hoje. Ela volta às 00:00 UTC. Se você já fez um depósito, pode recuperá-lo quando o prazo vencer." }],
  [/Stellar did not answer|signal timed out|^Timeout$/, { en: "Stellar did not answer. Try again in a minute.", es: "Stellar no respondió. Intenta de nuevo en un minuto.", pt: "A Stellar não respondeu. Tente de novo em um minuto." }],
  [/quote does not match|quote is not valid|quote was changed/, { en: "The seller changed the price it had shown, so nothing was paid. Try again.", es: "El vendedor cambió el precio que había mostrado, así que no se pagó nada. Intenta de nuevo.", pt: "O vendedor mudou o preço que tinha mostrado, então nada foi pago. Tente de novo." }],
  [/deadline asked for/, { en: "The seller tried to hold your deposit for a different time than the one shown, so nothing was paid. If this happens again, check the clock of your device.", es: "El vendedor quiso retener tu depósito por un tiempo distinto al que se mostró, así que no se pagó nada. Si vuelve a pasar, revisa la hora de tu dispositivo.", pt: "O vendedor quis reter seu depósito por um tempo diferente do mostrado, então nada foi pago. Se acontecer de novo, verifique a hora do seu dispositivo." }],
  [/did not answer in time/, { en: "The seller took too long to answer. Try again.", es: "El vendedor tardó demasiado en responder. Intenta de nuevo.", pt: "O vendedor demorou demais para responder. Tente de novo." }],
  [/never gave the key/, { en: "The seller never gave the last key, and it was not paid for it.", es: "El vendedor nunca entregó la última llave, y esa parte no se pagó.", pt: "O vendedor nunca entregou a última chave, e essa parte não foi paga." }],
  [/stopped before finishing|answer was interrupted|model stopped|model returned nothing/, { en: "The seller stopped before it finished. Try again.", es: "El vendedor se detuvo antes de terminar. Intenta de nuevo.", pt: "O vendedor parou antes de terminar. Tente de novo." }],
  [/did not take the payment/, { en: "The seller had no time left to collect this payment, so it did not take it. That block was not read or paid. What you did not spend comes back at the deadline.", es: "El vendedor ya no tenía tiempo para cobrar este pago, así que no lo aceptó. Ese bloque no se leyó ni se pagó. Lo que no gastaste vuelve al vencer el plazo.", pt: "O vendedor não tinha mais tempo para cobrar este pagamento, então não o aceitou. Esse bloco não foi lido nem pago. O que você não gastou volta quando o prazo vencer." }],
  [/no room to collect another payment/, { en: "The seller has too many payments to collect right now, so nothing was paid. Try again in a few minutes.", es: "El vendedor tiene demasiados pagos por cobrar en este momento, así que no se pagó nada. Intenta de nuevo en unos minutos.", pt: "O vendedor tem pagamentos demais para cobrar agora, então nada foi pago. Tente de novo em alguns minutos." }],
  [/another question took its place/, { en: "This deposit moved on to another question.", es: "Este depósito pasó a otra pregunta.", pt: "Este depósito passou para outra pergunta." }],
  [/too close to the deadline/, { en: "The time to answer ran out. Try again.", es: "Se acabó el tiempo para responder. Intenta de nuevo.", pt: "O tempo para responder acabou. Tente de novo." }],
  [/accepted a claim that it had to refuse/, { en: "The contract accepted a collection that it had to refuse.", es: "El contrato aceptó un cobro que tenía que rechazar.", pt: "O contrato aceitou uma cobrança que tinha que rejeitar." }],
  [/not shown the key yet/, { en: "Stellar has not shown the key yet. Try again in a minute.", es: "Stellar todavía no muestra la llave. Intenta de nuevo en un minuto.", pt: "A Stellar ainda não mostra a chave. Tente de novo em um minuto." }],
  [/^(The API|The page) answered (\d{3})$/, ([, who, status]) => of(who!, { en: `answered with error ${status}.`, es: `respondió con el error ${status}.`, pt: `respondeu com o erro ${status}.` })],
  [/^(The API|The page) took too long$/, ([, who]) => of(who!, { en: "took too long to answer.", es: "tardó demasiado en responder.", pt: "demorou demais para responder." })],
  [/^(The API|The page) could not be reached$/, ([, who]) => of(who!, { en: "could not be reached.", es: "no se pudo alcanzar.", pt: "não pôde ser alcançada." })],
  [/^(The API|The page) sent us to another address$/, ([, who]) => of(who!, { en: "sent the call to another address.", es: "mandó la llamada a otra dirección.", pt: "mandou a chamada para outro endereço." })],
  [/^(The API|The page) sent more than (\d+) KB$/, ([, who, size]) => of(who!, { en: `sent more than ${size} KB.`, es: `envió más de ${size} KB.`, pt: `enviou mais de ${size} KB.` })],
  [/The API (did not answer with|answered with(out| nothing))/, { en: "The API answered without what it sells.", es: "La API respondió sin lo que vende.", pt: "A API respondeu sem o que vende." }],
  [/Nothing was (made|written)/, { en: "The model answered with nothing.", es: "El modelo no entregó nada.", pt: "O modelo não entregou nada." }],
  [/not a public https link/, { en: "That is not a public https link.", es: "Ese no es un enlace https público.", pt: "Esse não é um link https público." }],
  [/not a page with text/, { en: "That link is not a page with text.", es: "Ese enlace no es una página con texto.", pt: "Esse link não é uma página com texto." }],
  [/the result is too large/, { en: "The result is too large to deliver.", es: "El resultado es demasiado grande para entregarlo.", pt: "O resultado é grande demais para entregar." }],
];

/** Says what went wrong and what to do, in the language of the page. */
export function explain(error: unknown, lang: Lang): string {
  const message = error instanceof Error ? error.message : String(error);
  for (const [pattern, text] of KNOWN) {
    const found = pattern.exec(message);
    if (found) return (typeof text === "function" ? text(found) : text)[lang];
  }
  if (!(error instanceof Rejected)) return message;
  if (typeof error.code === "number") {
    return CODES[error.code]?.[lang]
      ?? { en: `Stellar rejected the transaction (error ${error.code}).`, es: `Stellar rechazó la transacción (error ${error.code}).`, pt: `A Stellar rejeitou a transação (erro ${error.code}).` }[lang];
  }
  const detail = message.replace(/^HostError: /, "");
  return {
    en: `Stellar could not complete the transaction (${detail}). Try again in a minute.`,
    es: `Stellar no pudo completar la transacción (${detail}). Intenta de nuevo en un minuto.`,
    pt: `A Stellar não conseguiu completar a transação (${detail}). Tente de novo em um minuto.`,
  }[lang];
}
