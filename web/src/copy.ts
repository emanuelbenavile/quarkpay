import { useEffect, useState } from "react";

export type Lang = "es" | "en" | "pt";
export const LANGS: [Lang, string][] = [["es", "Español"], ["en", "English"], ["pt", "Português"]];

interface Copy {
  menu: string; language: string; how: string; console: string; panel: string; demo: string;
  promise: string; heroStellar: string; closing: string; fine: string; notice: string;
  problem: { title: string; text: string[] };
  steps: { title: string; text: string }[];
  /** What the moving drawing says: its description, the name under the contract, one word group per open block. */
  scene: string; theContract: string; words: string[]; pause: string; play: string;
  benefits: { title: string; line: string; proof: string }[];
  who: { title: string; cases: [string, string][] };
  stellar: { title: string; text: string; contract: string; last: string; network: string; testnet: string };
}

export const TEXTS: Record<Lang, Copy> = {
  es: {
    menu: "Secciones", language: "Idioma", how: "Cómo funciona", console: "Consola", panel: "Abrir el panel", demo: "Probar la demo",
    promise: "Paga la IA por lo que responde, a tu medida.",
    heroStellar: "El contrato en Stellar guarda el dinero hasta que llega la respuesta.",
    problem: {
      title: "Pagó 3 veces y no recibió nada",
      text: [
        "Lo mostró un builder en testnet: un cliente x402 estándar pagó tres veces y la respuesta nunca llegó.",
        "Cuando una petición pagada falla, tu app no sabe si el dinero salió. Y hoy la IA se paga antes de leerla.",
      ],
    },
    steps: [
      { title: "Pones un tope", text: "Eliges lo máximo que puede costar la respuesta. Ese dinero queda en el contrato, no en manos de la IA." },
      { title: "Pagas por partes", text: "La respuesta llega cerrada, en bloques de hasta 100 tokens. Firmas el pago de un bloque y recibes la llave que lo abre." },
      { title: "Recuperas lo que no usaste", text: "Pagaste solo los bloques que abriste. El resto lo recuperas cuando vence el plazo." },
    ],
    scene: "Una respuesta cerrada en cuatro bloques. El depósito queda en el contrato. Cada pago se vuelve la llave que abre un bloque, y lo que no se usa regresa.",
    theContract: "El contrato", words: ["La luz azul", "se dispersa", "en el aire"], pause: "Pausar", play: "Reproducir",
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
    heroStellar: "A Stellar contract holds the money until the answer arrives.",
    problem: {
      title: "Paid 3 times. Got nothing.",
      text: [
        "A builder showed it on testnet: a stock x402 client paid three times and the answer never came.",
        "When a paid request fails, your app can’t tell whether the money moved. And today you pay for AI before you read it.",
      ],
    },
    steps: [
      { title: "Set a cap", text: "Choose the most an answer can cost. The money sits in the contract, not with the AI." },
      { title: "Pay piece by piece", text: "The answer arrives locked, in blocks of up to 100 tokens. Sign for one block and you get the key that opens it." },
      { title: "Take back the rest", text: "You paid only for the blocks you opened. Once the deadline passes, the rest is yours to collect." },
    ],
    scene: "An answer locked in four blocks. The deposit sits in the contract. Each payment turns into the key that opens one block, and what is not used goes back.",
    theContract: "The contract", words: ["Blue light", "scatters", "in the air"], pause: "Pause", play: "Play",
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
    heroStellar: "O contrato na Stellar guarda o dinheiro até a resposta chegar.",
    problem: {
      title: "Pagou 3 vezes e não recebeu nada",
      text: [
        "Um builder mostrou isso na testnet: um cliente x402 padrão pagou três vezes e a resposta nunca chegou.",
        "Quando uma requisição paga falha, seu app não sabe se o dinheiro saiu. E hoje a IA é paga antes de ser lida.",
      ],
    },
    steps: [
      { title: "Você define um teto", text: "Escolha o máximo que a resposta pode custar. Esse dinheiro fica no contrato, não nas mãos da IA." },
      { title: "Paga por partes", text: "A resposta chega fechada, em blocos de até 100 tokens. Você assina o pagamento de um bloco e recebe a chave que o abre." },
      { title: "Recupera o que não usou", text: "Você pagou só pelos blocos que abriu. O resto você recupera quando o prazo vence." },
    ],
    scene: "Uma resposta fechada em quatro blocos. O depósito fica no contrato. Cada pagamento vira a chave que abre um bloco, e o que não é usado volta.",
    theContract: "O contrato", words: ["A luz azul", "se espalha", "no ar"], pause: "Pausar", play: "Reproduzir",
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
