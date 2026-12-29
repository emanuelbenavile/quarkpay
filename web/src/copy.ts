import { useEffect, useState } from "react";

export type Lang = "es" | "en";

interface Copy {
  menu: string; how: string; code: string; panel: string; demo: string;
  promise: string; heroStellar: string; onStellar: string; closing: string; fine: string;
  problem: { title: string; text: string[] };
  steps: { title: string; text: string; stellar: string }[];
  benefits: { title: string; line: string; proof: string }[];
  who: { title: string; cases: [string, string][] };
  /** What the guide says in each scene. */
  says: { hero: string; problem: string; cap: string; pay: string; back: string; closing: string };
  example: { label: string; question: string; answer: string[]; of: string };
  stellar: { title: string; text: string; contract: string; last: string; network: string; testnet: string };
}

export const TEXTS: Record<Lang, Copy> = {
  es: {
    menu: "Secciones", how: "Cómo funciona", code: "Código", panel: "Abrir el panel", demo: "Probar la demo",
    promise: "Paga la IA por lo que responde, a tu medida.",
    heroStellar: "El contrato en Stellar guarda el dinero hasta que llega la respuesta.",
    onStellar: "En Stellar:",
    problem: {
      title: "Pagó 3 veces y no recibió nada",
      text: [
        "Lo mostró un builder en testnet: un cliente x402 estándar pagó tres veces y la respuesta nunca llegó.",
        "Cuando una petición pagada falla, tu app no sabe si el dinero salió. Y hoy la IA se paga antes de leerla.",
      ],
    },
    steps: [
      { title: "Pones un tope", text: "Eliges lo máximo que puede costar la respuesta. Ese dinero queda en el contrato, no en manos de la IA.",
        stellar: "el contrato guarda el depósito y la fecha límite." },
      { title: "Pagas por partes", text: "La respuesta llega cerrada, en bloques de hasta 100 tokens. Firmas el pago de un bloque y recibes la llave que lo abre.",
        stellar: "nada que esperar. Cada firma vale ante el contrato, y todas se cobran en una sola transacción." },
      { title: "Recuperas lo que no usaste", text: "Pagaste solo los bloques que abriste. El resto lo recuperas cuando vence el plazo.",
        stellar: "el contrato te devuelve el resto. Nadie tiene que aprobarlo." },
    ],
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
    says: {
      hero: "Hola, soy Quark. Baja y te muestro cómo funciona.",
      problem: "Tres pagos salieron. Los tres bloques siguen vacíos.",
      cap: "Siete monedas guardadas. Más de eso no se puede gastar.",
      pay: "Cada moneda abre un bloque.",
      back: "Usaste cuatro. Las otras tres son tuyas.",
      closing: "¿Qué quieres preguntar?",
    },
    example: {
      label: "Ejemplo", question: "¿Qué es un quark?", of: "de",
      answer: ["Es una de las piezas más pequeñas que conocemos.", "Tres de ellos forman un protón.", "Nunca se ha visto uno solo:", "si intentas separarlo, aparecen otros."],
    },
    closing: "Haz una pregunta. Paga solo lo que llegue.",
    fine: "QuarkPay funciona en Stellar testnet, con dinero de prueba. El contrato no está auditado.",
  },
  en: {
    menu: "Sections", how: "How it works", code: "Code", panel: "Open the console", demo: "Try the demo",
    promise: "Pay AI for what it answers, on your terms.",
    heroStellar: "A Stellar contract holds the money until the answer arrives.",
    onStellar: "On Stellar:",
    problem: {
      title: "Paid 3 times. Got nothing.",
      text: [
        "A builder showed it on testnet: a stock x402 client paid three times and the answer never came.",
        "When a paid request fails, your app can’t tell whether the money moved. And today you pay for AI before you read it.",
      ],
    },
    steps: [
      { title: "Set a cap", text: "Choose the most an answer can cost. The money sits in the contract, not with the AI.",
        stellar: "the contract holds the deposit and the deadline." },
      { title: "Pay piece by piece", text: "The answer arrives locked, in blocks of up to 100 tokens. Sign for one block and you get the key that opens it.",
        stellar: "nothing to wait for. The contract honors every signature, and one transaction collects them all." },
      { title: "Take back the rest", text: "You paid only for the blocks you opened. Once the deadline passes, the rest is yours to collect.",
        stellar: "the contract returns the rest. Nobody has to approve it." },
    ],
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
    says: {
      hero: "Hi, I’m Quark. Scroll down and I’ll show you how it works.",
      problem: "Three payments left. The three blocks are still empty.",
      cap: "Seven coins inside. Nobody can spend more than that.",
      pay: "Each coin opens one block.",
      back: "You used four. The other three are yours.",
      closing: "What do you want to ask?",
    },
    example: {
      label: "Example", question: "What is a quark?", of: "of",
      answer: ["It is one of the smallest pieces we know.", "Three of them make a proton.", "Nobody has seen one alone:", "try to pull it apart and more appear."],
    },
    closing: "Ask a question. Pay for what arrives.",
    fine: "QuarkPay runs on Stellar testnet, with test money. The contract has not been audited.",
  },
};

/** The language in the address, or the last one picked, or the browser's. */
export function useLang(): [Lang, (lang: Lang) => void] {
  const [lang, setLang] = useState<Lang>(() => {
    const wanted = new URLSearchParams(location.search).get("lang") ?? localStorage.getItem("quarkpay/lang") ?? navigator.language;
    return wanted.startsWith("es") ? "es" : "en";
  });
  useEffect(() => { document.documentElement.lang = lang; }, [lang]);
  return [lang, (next) => { localStorage.setItem("quarkpay/lang", next); setLang(next); }];
}
