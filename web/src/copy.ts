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
  who: { title: string; cases: [string, string][]; sell: string };
  stellar: { title: string; text: string; contract: string; last: string; network: string; testnet: string };
}

export const TEXTS: Record<Lang, Copy> = {
  es: {
    menu: "Secciones", language: "Idioma", how: "Cómo funciona", console: "Consola", panel: "Abrir el panel", demo: "Probar la demo",
    promise: "IA y APIs: paga solo por lo que llega.",
    pray: {
      lines: ["¿Pagar primero", "y rezar?"], answer: "Pagas contra entrega.",
      text: "El proveedor solo cobra si entrega la llave que abre lo que compraste.",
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
      { title: "Sin respuesta, no hay cobro", line: "Lo que no te llega vuelve a ti.",
        proof: "Para cobrar un bloque, el proveedor tiene que publicar la llave que lo abre. Si se la guarda, no cobra." },
      { title: "Tú pones el tope", line: "El contrato no deja cobrar ni un centavo más.",
        proof: "Un bloque de Llama 3.1 8B cuesta 0,01 USDC. Con un tope de 20 bloques, lo máximo que pagas es 0,20 USDC." },
      { title: "Sin API keys. Sin suscripciones.", line: "Tu billetera es tu cuenta.",
        proof: "Firmas y preguntas. No hay registro, ni clave que cuidar, ni plan mensual." },
    ],
    who: {
      title: "Para quien compra IA y para quien la vende",
      cases: [
        ["Apps con IA", "Texto, imágenes, voz, traducción y páginas web, sin guardar otra API key. Si una llamada falla, no la pagas."],
        ["Agentes", "Tu agente paga solo cada compra, con un tope que no puede pasar aunque se equivoque."],
        ["Proveedores", "Publica tu API, pon el precio y cobra en tu propia cuenta de Stellar. Recibes el 98% de cada venta."],
      ],
      sell: "Vender mi API",
    },
    stellar: {
      title: "El dinero lo cuida un contrato en Stellar",
      text: "Ni tú ni el proveedor pueden moverlo por su cuenta. El contrato paga cuando ve la llave y la firma correctas, y devuelve lo demás.",
      contract: "Contrato", last: "Último pago", network: "Red", testnet: "Testnet, con dinero de prueba",
    },
    closing: "Pide lo que necesites. Paga solo lo que llegue.",
    fine: "QuarkPay funciona en Stellar testnet, con dinero de prueba. El contrato no está auditado.",
    notice: "QuarkPay es un software independiente. No está afiliado a la Stellar Development Foundation, ni patrocinado o respaldado por ella.",
  },
  en: {
    menu: "Sections", language: "Language", how: "How it works", console: "Console", panel: "Open the console", demo: "Try the demo",
    promise: "AI and APIs: pay only for what arrives.",
    pray: {
      lines: ["Pay first,", "then pray?"], answer: "Pay on delivery.",
      text: "The provider only gets paid by handing over the key that opens what you bought.",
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
      { title: "No answer, no charge", line: "What doesn’t arrive comes back to you.",
        proof: "To collect for a block, the provider has to publish the key that opens it. If it keeps the key, it doesn’t get paid." },
      { title: "You set the cap", line: "The contract won’t let anyone charge a cent more.",
        proof: "A block of Llama 3.1 8B costs 0.01 USDC. With a cap of 20 blocks, the most you can pay is 0.20 USDC." },
      { title: "No API keys. No subscriptions.", line: "Your wallet is your account.",
        proof: "Sign and ask. No sign-up, no secret to look after, no monthly plan." },
    ],
    who: {
      title: "For those who buy AI and those who sell it",
      cases: [
        ["AI apps", "Text, images, voice, translation and web pages, without storing another API key. If a call fails, you don’t pay for it."],
        ["Agents", "Your agent pays for each purchase by itself, under a cap it can’t break even when it gets things wrong."],
        ["Providers", "Publish your API, set the price and get paid in your own Stellar account. You receive 98% of every sale."],
      ],
      sell: "Sell my API",
    },
    stellar: {
      title: "A Stellar contract looks after the money",
      text: "Neither you nor the provider can move it alone. The contract pays when it sees the right key and the right signature, and gives back the rest.",
      contract: "Contract", last: "Last payment", network: "Network", testnet: "Testnet, with test money",
    },
    closing: "Ask for what you need. Pay only for what arrives.",
    fine: "QuarkPay runs on Stellar testnet, with test money. The contract has not been audited.",
    notice: "This is independent software, not affiliated with, sponsored or endorsed by the Stellar Development Foundation.",
  },
  pt: {
    menu: "Seções", language: "Idioma", how: "Como funciona", console: "Console", panel: "Abrir o console", demo: "Testar a demo",
    promise: "IA e APIs: pague só pelo que chega.",
    pray: {
      lines: ["Pagar primeiro", "e rezar?"], answer: "Paga na entrega.",
      text: "O provedor só recebe se entregar a chave que abre o que você comprou.",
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
      { title: "Sem resposta, sem cobrança", line: "O que não chega volta para você.",
        proof: "Para cobrar um bloco, o provedor precisa publicar a chave que o abre. Se ficar com ela, não recebe." },
      { title: "Você define o teto", line: "O contrato não deixa cobrar nem um centavo a mais.",
        proof: "Um bloco do Llama 3.1 8B custa 0,01 USDC. Com um teto de 20 blocos, o máximo que você paga é 0,20 USDC." },
      { title: "Sem API keys. Sem assinaturas.", line: "Sua carteira é sua conta.",
        proof: "Assine e pergunte. Sem cadastro, sem chave para guardar, sem plano mensal." },
    ],
    who: {
      title: "Para quem compra IA e para quem vende",
      cases: [
        ["Apps com IA", "Texto, imagens, voz, tradução e páginas web, sem guardar mais uma API key. Se uma chamada falha, você não paga."],
        ["Agentes", "Seu agente paga sozinho cada compra, com um teto que não pode passar nem quando erra."],
        ["Provedores", "Publique sua API, defina o preço e receba na sua própria conta Stellar. Você fica com 98% de cada venda."],
      ],
      sell: "Vender minha API",
    },
    stellar: {
      title: "Um contrato na Stellar cuida do dinheiro",
      text: "Nem você nem o provedor podem movê-lo por conta própria. O contrato paga quando vê a chave e a assinatura corretas, e devolve o resto.",
      contract: "Contrato", last: "Último pagamento", network: "Rede", testnet: "Testnet, com dinheiro de teste",
    },
    closing: "Peça o que precisar. Pague só pelo que chegar.",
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
