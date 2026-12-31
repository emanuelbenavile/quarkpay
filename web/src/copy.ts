import { useEffect, useState } from "react";

export type Lang = "es" | "en" | "pt";
export const LANGS: [Lang, string][] = [["es", "Español"], ["en", "English"], ["pt", "Português"]];

interface Copy {
  menu: string; language: string; how: string; console: string; panel: string; demo: string;
  promise: string; closing: string; fine: string; notice: string;
  /** The two lines the scroll strikes out, and what takes their place. */
  pray: { lines: [string, string]; answer: string; text: string };
  steps: { title: string; text: string }[];
  /** The purchase the scroll plays: its description, the question, and one word group per open block. */
  story: { scene: string; question: string; words: string[]; contract: string; held: string; spent: string; paid: string; back: string };
  benefits: { title: string; line: string; proof: string }[];
  who: { title: string; cases: [string, string][] };
  stellar: { title: string; text: string; contract: string; last: string; network: string; testnet: string };
}

export const TEXTS: Record<Lang, Copy> = {
  es: {
    menu: "Secciones", language: "Idioma", how: "Cómo funciona", console: "Consola", panel: "Abrir el panel", demo: "Probar la demo",
    promise: "Paga la IA por lo que responde, a tu medida.",
    pray: {
      lines: ["¿Pagar primero", "y rezar?"], answer: "Pagas contra entrega.",
      text: "El proveedor solo cobra si entrega la llave que abre tu respuesta.",
    },
    steps: [
      { title: "Pones un tope", text: "Guardas 0,05 USDC en el contrato. Te sirve para varias preguntas y nunca pagas más que eso." },
      { title: "Pagas por partes", text: "Cada 0,01 USDC trae la llave de un bloque: hasta 100 tokens de tu respuesta." },
      { title: "Recuperas lo que no usaste", text: "Pagaste 0,03 USDC. Los otros 0,02 vuelven a ti cuando vence el plazo." },
    ],
    story: {
      scene: "Preguntas por qué pagar por partes. Cinco monedas de 0,01 USDC entran al contrato. Tres se vuelven llaves y cada una abre un bloque de la respuesta. Los bloques forman la Q de QuarkPay y las dos monedas que no usaste vuelven a ti.",
      question: "¿Por qué pagar por partes?", words: ["Solo arriesgas", "la parte", "que sigue"],
      contract: "El contrato", held: "Guardado", spent: "Gastado", paid: "Pagaste", back: "Vuelven",
    },
    benefits: [
      { title: "Sin respuesta, no hay cobro", line: "Lo que la IA no entrega vuelve a ti.",
        proof: "Para cobrar un bloque, el proveedor tiene que publicar la llave que lo abre. Si se la guarda, no cobra." },
      { title: "Tú pones el tope", line: "El contrato no deja cobrar ni un centavo más.",
        proof: "Un bloque de Llama 3.1 8B cuesta 0,01 USDC. Con un tope de 20 bloques, lo máximo que pagas es 0,20 USDC." },
      { title: "Sin API keys. Sin suscripciones.", line: "Tu billetera es tu cuenta.",
        proof: "Firmas y preguntas. No hay registro, ni clave que cuidar, ni plan mensual." },
    ],
    who: {
      title: "Para quien tiene una app con IA",
      cases: [
        ["Soporte al cliente", "Una consulta corta cuesta poco y una larga, lo que duró. No pagas un plan para los días tranquilos."],
        ["Agentes", "Tu agente paga solo cada respuesta, con un tope que no puede pasar aunque se equivoque."],
        ["Apps con IA", "Ofrece un modelo sin guardar otra API key. Si se cae a mitad de respuesta, pagas hasta donde llegó."],
      ],
    },
    stellar: {
      title: "El dinero lo cuida un contrato en Stellar",
      text: "Ni tú ni el proveedor pueden moverlo por su cuenta. El contrato paga cuando ve la llave y la firma correctas, y devuelve lo demás.",
      contract: "Contrato", last: "Último pago", network: "Red", testnet: "Testnet, con dinero de prueba",
    },
    closing: "Haz una pregunta. Paga solo lo que llegue.",
    fine: "QuarkPay funciona en Stellar testnet, con dinero de prueba. El contrato no está auditado.",
    notice: "QuarkPay es un software independiente. No está afiliado a la Stellar Development Foundation, ni patrocinado o respaldado por ella.",
  },
  en: {
    menu: "Sections", language: "Language", how: "How it works", console: "Console", panel: "Open the console", demo: "Try the demo",
    promise: "Pay AI for what it answers, on your terms.",
    pray: {
      lines: ["Pay first,", "then pray?"], answer: "Pay on delivery.",
      text: "The provider only gets paid by handing over the key that opens your answer.",
    },
    steps: [
      { title: "Set a cap", text: "Put 0.05 USDC in the contract. It covers several questions, and you never pay more than that." },
      { title: "Pay piece by piece", text: "Each 0.01 USDC brings the key to one block: up to 100 tokens of your answer." },
      { title: "Get back what you didn’t use", text: "You paid 0.03 USDC. The other 0.02 comes back to you once the deadline passes." },
    ],
    story: {
      scene: "You ask why to pay part by part. Five coins of 0.01 USDC go into the contract. Three turn into keys, and each one opens a block of the answer. The blocks form the QuarkPay Q and the two coins you didn’t use come back to you.",
      question: "Why pay part by part?", words: ["You only risk", "the next", "part"],
      contract: "The contract", held: "Held", spent: "Spent", paid: "You paid", back: "Back to you",
    },
    benefits: [
      { title: "No answer, no charge", line: "What the AI doesn’t deliver comes back to you.",
        proof: "To collect for a block, the provider has to publish the key that opens it. If it keeps the key, it doesn’t get paid." },
      { title: "You set the cap", line: "The contract won’t let anyone charge a cent more.",
        proof: "A block of Llama 3.1 8B costs 0.01 USDC. With a cap of 20 blocks, the most you can pay is 0.20 USDC." },
      { title: "No API keys. No subscriptions.", line: "Your wallet is your account.",
        proof: "Sign and ask. No sign-up, no secret to look after, no monthly plan." },
    ],
    who: {
      title: "For anyone running an app with AI",
      cases: [
        ["Customer support", "A short question costs little and a long one costs what it took. No plan to pay for on quiet days."],
        ["Agents", "Your agent pays for each answer by itself, under a cap it can’t break even when it gets things wrong."],
        ["AI apps", "Offer a model without storing another API key. If it dies halfway, you pay up to where it got."],
      ],
    },
    stellar: {
      title: "A Stellar contract looks after the money",
      text: "Neither you nor the provider can move it alone. The contract pays when it sees the right key and the right signature, and gives back the rest.",
      contract: "Contract", last: "Last payment", network: "Network", testnet: "Testnet, with test money",
    },
    closing: "Ask a question. Pay for what arrives.",
    fine: "QuarkPay runs on Stellar testnet, with test money. The contract has not been audited.",
    notice: "This is independent software, not affiliated with, sponsored or endorsed by the Stellar Development Foundation.",
  },
  pt: {
    menu: "Seções", language: "Idioma", how: "Como funciona", console: "Console", panel: "Abrir o console", demo: "Testar a demo",
    promise: "Pague a IA pelo que ela responde, na sua medida.",
    pray: {
      lines: ["Pagar primeiro", "e rezar?"], answer: "Paga na entrega.",
      text: "O provedor só recebe se entregar a chave que abre a sua resposta.",
    },
    steps: [
      { title: "Você define um teto", text: "Guarda 0,05 USDC no contrato. Serve para várias perguntas, e você nunca paga mais do que isso." },
      { title: "Paga por partes", text: "Cada 0,01 USDC traz a chave de um bloco: até 100 tokens da sua resposta." },
      { title: "Recupera o que não usou", text: "Você pagou 0,03 USDC. Os outros 0,02 voltam para você quando o prazo vence." },
    ],
    story: {
      scene: "Você pergunta por que pagar por partes. Cinco moedas de 0,01 USDC entram no contrato. Três viram chaves e cada uma abre um bloco da resposta. Os blocos formam o Q da QuarkPay e as duas moedas que você não usou voltam para você.",
      question: "Por que pagar por partes?", words: ["Você só arrisca", "a próxima", "parte"],
      contract: "O contrato", held: "Guardado", spent: "Gasto", paid: "Você pagou", back: "Voltam",
    },
    benefits: [
      { title: "Sem resposta, sem cobrança", line: "O que a IA não entrega volta para você.",
        proof: "Para cobrar um bloco, o provedor precisa publicar a chave que o abre. Se ficar com ela, não recebe." },
      { title: "Você define o teto", line: "O contrato não deixa cobrar nem um centavo a mais.",
        proof: "Um bloco do Llama 3.1 8B custa 0,01 USDC. Com um teto de 20 blocos, o máximo que você paga é 0,20 USDC." },
      { title: "Sem API keys. Sem assinaturas.", line: "Sua carteira é sua conta.",
        proof: "Assine e pergunte. Sem cadastro, sem chave para guardar, sem plano mensal." },
    ],
    who: {
      title: "Para quem tem um app com IA",
      cases: [
        ["Atendimento ao cliente", "Uma pergunta curta custa pouco e uma longa, o que durou. Você não paga um plano pelos dias tranquilos."],
        ["Agentes", "Seu agente paga sozinho cada resposta, com um teto que não pode passar nem quando erra."],
        ["Apps com IA", "Ofereça um modelo sem guardar mais uma API key. Se ele cair no meio da resposta, você paga até onde chegou."],
      ],
    },
    stellar: {
      title: "Um contrato na Stellar cuida do dinheiro",
      text: "Nem você nem o provedor podem movê-lo por conta própria. O contrato paga quando vê a chave e a assinatura corretas, e devolve o resto.",
      contract: "Contrato", last: "Último pagamento", network: "Rede", testnet: "Testnet, com dinheiro de teste",
    },
    closing: "Faça uma pergunta. Pague só pelo que chegar.",
    fine: "O QuarkPay funciona na testnet da Stellar, com dinheiro de teste. O contrato não foi auditado.",
    notice: "O QuarkPay é um software independente. Não é afiliado à Stellar Development Foundation, nem patrocinado ou endossado por ela.",
  },
};

// A browser can refuse to keep anything. The page still has to work.
function savedLang(): string | null {
  try { return localStorage.getItem("quarkpay/lang"); } catch { return null; }
}
function saveLang(lang: Lang) {
  try { localStorage.setItem("quarkpay/lang", lang); } catch { /* It lasts until the page is closed. */ }
}

/** The language in the address, or the last one picked, or the browser's. */
export function useLang(): [Lang, (lang: Lang) => void] {
  const [lang, setLang] = useState<Lang>(() => {
    const wanted = new URLSearchParams(location.search).get("lang") ?? savedLang() ?? navigator.language;
    return LANGS.find(([code]) => wanted.startsWith(code))?.[0] ?? "en";
  });
  useEffect(() => { document.documentElement.lang = lang; }, [lang]);
  return [lang, (next) => { saveLang(next); setLang(next); }];
}
