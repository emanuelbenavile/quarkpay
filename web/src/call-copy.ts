import type { Field, Kind } from "../../protocol/request.ts";
import type { Service } from "./catalog.ts";
import type { Lang } from "./copy.ts";

interface Says { waiting: string; working: string; ready: string; go: string }

const EN = {
  says: {
    text: { waiting: "The answer will open here.", working: "Writing", ready: "Your answer is here", go: "Ask" },
    image: { waiting: "Your image will open here.", working: "Drawing your image", ready: "Your image is here", go: "Draw it" },
    translation: { waiting: "The translation will open here.", working: "Translating", ready: "Your translation is here", go: "Translate" },
    voice: { waiting: "You will hear it here.", working: "Recording the voice", ready: "Your audio is here", go: "Read it out loud" },
    data: { waiting: "What the API answers will open here.", working: "Calling the API", ready: "The API answered", go: "Call it" },
  } as Record<Kind, Says>,
  kinds: { text: "Text", image: "Images", translation: "Translation", voice: "Voice", data: "Web page" } as Record<Kind, string>,
  service: "Service", perCall: "per call", by: "by", fail: "Make it fail", buy: "What to buy",
  delivery: "Delivery", spent: "Spent on this call", payment: "Payment", of: "of",
  blocksPaid: (paid: number, all: number) => `${paid} of ${all} ${all === 1 ? "block" : "blocks"} paid`,
  vouchers: "Signed vouchers", block: "Block", checked: "Key checked", keyless: "Waiting for its key", total: "USDC in total",
  onStellar: "See it on Stellar", uncollected: "Not collected yet",
  together: (seller: string) => `${seller} collects them together, so several blocks can share one transaction.`,
  seller: "The seller",
  deposit: "Deposit in the contract", notYet: "Not yet", yours: "Still yours", returned: "Back in your account",
  unsigned: "You sign one when the answer is here, still locked. If nothing arrives, there is nothing to sign.",
  soldBy: (by: string) => `Sold by ${by}, which is not QuarkPay. They proved that the domain is theirs, and you pay them directly.`,
  soldByUs: "Sold by QuarkPay.",
  hasDeposit: (usd: string) => `Your deposit still has ${usd} USDC, so this call does not open another one.`,
  needs: (usd: string) => `This deposit needs ${usd} USDC and your account has less. Get test money first.`,
  depositing: (usd: string, calls: number, minutes: number) => `You deposit ${usd} USDC for up to ${calls} ${calls === 1 ? "call" : "calls"} during ${minutes} minutes. What you do not use comes back.`,
  notReady: "Your test account could not get ready, and nothing was paid.", preparing: "Getting your test account ready",
  signDeposit: (usd: string) => `Sign the deposit of ${usd} USDC in your wallet`, pricing: "Getting a price",
  opening: (usd: string) => `Putting ${usd} USDC in the contract`, missing: "It did not arrive",
  searching: "The seller kept the key. Looking for it on Stellar", locked: "It arrived locked. Signing the payment",
  blocked: "Your browser may have blocked the window of your wallet. Nothing was sent yet.", openWallet: "Open my wallet",
  free: "You paid 0 USDC.", freeDeposit: "Nothing arrived, so there was nothing to sign. Your deposit is still yours and pays for your next call.", unsent: "Nothing was sent to Stellar.",
  paid: "You paid because it arrived.", paidHow: (usd: string) => `It came locked, you signed ${usd} USDC and the key opened it. Had it failed, you would have paid nothing.`,
  add: "Add it to my app", sell: "Sell my own API",
  see: "See this payment", wait: (time: string) => `What is left is yours again in ${time}. Until then it pays for your next calls.`,
  taking: "Taking it back", take: "Take it back",
  unshown: "This answer came in a form that the page cannot show.", drawn: "What the service drew", recorded: "What the service recorded", download: "Download it",
};

const ES: typeof EN = {
  says: {
    text: { waiting: "La respuesta se abrirá aquí.", working: "Escribiendo", ready: "Tu respuesta llegó", go: "Preguntar" },
    image: { waiting: "Tu imagen se abrirá aquí.", working: "Dibujando tu imagen", ready: "Tu imagen llegó", go: "Dibujar" },
    translation: { waiting: "La traducción se abrirá aquí.", working: "Traduciendo", ready: "Tu traducción llegó", go: "Traducir" },
    voice: { waiting: "Aquí podrás escucharlo.", working: "Grabando la voz", ready: "Tu audio llegó", go: "Leer en voz alta" },
    data: { waiting: "El texto de la página se abrirá aquí.", working: "Leyendo la página", ready: "El texto llegó", go: "Leer la página" },
  },
  kinds: { text: "Texto", image: "Imágenes", translation: "Traducción", voice: "Voz", data: "Página web" },
  service: "Servicio", perCall: "por llamada", by: "de", fail: "Hacer que falle", buy: "Qué comprar",
  delivery: "Entrega", spent: "Gastado en esta llamada", payment: "Pago", of: "de",
  blocksPaid: (paid, all) => `${paid} de ${all} ${all === 1 ? "bloque pagado" : "bloques pagados"}`,
  vouchers: "Vales firmados", block: "Bloque", checked: "Llave revisada", keyless: "Esperando su llave", total: "USDC en total",
  onStellar: "Verlo en Stellar", uncollected: "Sin cobrar todavía",
  together: (seller) => `${seller} los cobra juntos, así que varios bloques pueden compartir una transacción.`,
  seller: "El vendedor",
  deposit: "En el contrato", notYet: "Todavía no", yours: "Sigue siendo tuyo", returned: "De vuelta en tu cuenta",
  unsigned: "Firmas uno cuando la respuesta ya llegó, todavía cerrada. Si no llega nada, no hay nada que firmar.",
  soldBy: (by) => `Lo vende ${by}, que no es QuarkPay. Comprobó que el dominio es suyo y le pagas directamente.`,
  soldByUs: "Lo vende QuarkPay.",
  hasDeposit: (usd) => `Tu depósito todavía tiene ${usd} USDC, así que esta llamada no abre otro.`,
  needs: (usd) => `Este depósito necesita ${usd} USDC y tu cuenta tiene menos. Consigue dinero de prueba primero.`,
  depositing: (usd, calls, minutes) => `Depositas ${usd} USDC para ${calls === 1 ? "una llamada" : `hasta ${calls} llamadas`} durante ${minutes} minutos. Lo que no uses vuelve a ti.`,
  notReady: "Tu cuenta de prueba no quedó lista y no se pagó nada.", preparing: "Preparando tu cuenta de prueba",
  signDeposit: (usd) => `Firma el depósito de ${usd} USDC en tu wallet`, pricing: "Pidiendo el precio",
  opening: (usd) => `Poniendo ${usd} USDC en el contrato`, missing: "No llegó",
  searching: "El vendedor se guardó la llave. Buscándola en Stellar", locked: "Llegó cerrado. Firmando el pago",
  blocked: "Puede que tu navegador haya bloqueado la ventana de tu wallet. Todavía no se envió nada.", openWallet: "Abrir mi wallet",
  free: "Pagaste 0 USDC.", freeDeposit: "No llegó nada, así que no hubo nada que firmar. Tu depósito sigue siendo tuyo y paga tu próxima llamada.", unsent: "No se envió nada a Stellar.",
  paid: "Pagaste porque llegó.", paidHow: (usd) => `Llegó cerrado, firmaste ${usd} USDC y la llave lo abrió. Si hubiera fallado, no habrías pagado nada.`,
  add: "Agregarlo a mi app", sell: "Vender mi propia API",
  see: "Ver este pago", wait: (time) => `Lo que queda vuelve a ser tuyo en ${time}. Mientras tanto paga tus próximas llamadas.`,
  taking: "Recuperando", take: "Recuperarlo",
  unshown: "Esta respuesta llegó en un formato que la página no puede mostrar.", drawn: "Lo que dibujó el servicio", recorded: "Lo que grabó el servicio", download: "Descargar",
};

const PT: typeof EN = {
  says: {
    text: { waiting: "A resposta vai se abrir aqui.", working: "Escrevendo", ready: "Sua resposta chegou", go: "Perguntar" },
    image: { waiting: "Sua imagem vai se abrir aqui.", working: "Desenhando sua imagem", ready: "Sua imagem chegou", go: "Desenhar" },
    translation: { waiting: "A tradução vai se abrir aqui.", working: "Traduzindo", ready: "Sua tradução chegou", go: "Traduzir" },
    voice: { waiting: "Você vai ouvir aqui.", working: "Gravando a voz", ready: "Seu áudio chegou", go: "Ler em voz alta" },
    data: { waiting: "O texto da página vai se abrir aqui.", working: "Lendo a página", ready: "O texto chegou", go: "Ler a página" },
  },
  kinds: { text: "Texto", image: "Imagens", translation: "Tradução", voice: "Voz", data: "Página web" },
  service: "Serviço", perCall: "por chamada", by: "de", fail: "Fazer falhar", buy: "O que comprar",
  delivery: "Entrega", spent: "Gasto nesta chamada", payment: "Pagamento", of: "de",
  blocksPaid: (paid, all) => `${paid} de ${all} ${all === 1 ? "bloco pago" : "blocos pagos"}`,
  vouchers: "Vales assinados", block: "Bloco", checked: "Chave conferida", keyless: "Esperando sua chave", total: "USDC no total",
  onStellar: "Ver na Stellar", uncollected: "Ainda não cobrado",
  together: (seller) => `${seller} cobra todos juntos, então vários blocos podem dividir uma transação.`,
  seller: "O vendedor",
  deposit: "No contrato", notYet: "Ainda não", yours: "Continua seu", returned: "De volta na sua conta",
  unsigned: "Você assina um quando a resposta já chegou, ainda fechada. Se nada chega, não há nada para assinar.",
  soldBy: (by) => `Vendido por ${by}, que não é a QuarkPay. O vendedor comprovou que o domínio é dele e você paga direto a ele.`,
  soldByUs: "Vendido pela QuarkPay.",
  hasDeposit: (usd) => `Seu depósito ainda tem ${usd} USDC, então esta chamada não abre outro.`,
  needs: (usd) => `Este depósito precisa de ${usd} USDC e sua conta tem menos. Pegue dinheiro de teste primeiro.`,
  depositing: (usd, calls, minutes) => `Você deposita ${usd} USDC para ${calls === 1 ? "uma chamada" : `até ${calls} chamadas`} durante ${minutes} minutos. O que você não usar volta.`,
  notReady: "Sua conta de teste não ficou pronta e nada foi pago.", preparing: "Preparando sua conta de teste",
  signDeposit: (usd) => `Assine o depósito de ${usd} USDC na sua carteira`, pricing: "Pedindo o preço",
  opening: (usd) => `Colocando ${usd} USDC no contrato`, missing: "Não chegou",
  searching: "O vendedor ficou com a chave. Procurando na Stellar", locked: "Chegou fechado. Assinando o pagamento",
  blocked: "Seu navegador pode ter bloqueado a janela da sua carteira. Nada foi enviado ainda.", openWallet: "Abrir minha carteira",
  free: "Você pagou 0 USDC.", freeDeposit: "Nada chegou, então não houve nada para assinar. Seu depósito continua seu e paga sua próxima chamada.", unsent: "Nada foi enviado para a Stellar.",
  paid: "Você pagou porque chegou.", paidHow: (usd) => `Chegou fechado, você assinou ${usd} USDC e a chave abriu. Se tivesse falhado, você não teria pago nada.`,
  add: "Adicionar ao meu app", sell: "Vender minha própria API",
  see: "Ver este pagamento", wait: (time) => `O que resta volta a ser seu em ${time}. Até lá, paga suas próximas chamadas.`,
  taking: "Recuperando", take: "Recuperar",
  unshown: "Esta resposta chegou em um formato que a página não consegue mostrar.", drawn: "O que o serviço desenhou", recorded: "O que o serviço gravou", download: "Baixar",
};

export const CALL: Record<Lang, typeof EN> = { en: EN, es: ES, pt: PT };

interface Ours { name?: string; about: string; labels: Record<string, string>; examples?: Record<string, string> }

/** The services of QuarkPay in the other languages of the demo. What others sell stays as they wrote it. */
const OURS: Record<Exclude<Lang, "en">, Record<string, Ours>> = {
  es: {
    "flux-1-schnell": { about: "Dibuja una imagen a partir de una descripción.", labels: { prompt: "Describe la imagen" }, examples: { prompt: "Un puerto tranquilo al amanecer, en acuarela suave" } },
    m2m100: { about: "Traduce un texto entre idiomas.", labels: { text: "Texto", from: "Desde", to: "A" } },
    "aura-2": { about: "Lee un texto en voz alta.", labels: { text: "Texto", language: "Idioma" }, examples: { text: "Hola. Esta voz se pagó en USDC, sobre Stellar.", language: "spanish" } },
    "read-page": { name: "Lector de páginas", about: "Trae el texto de una página web, sin menús ni código.", labels: { url: "Enlace" } },
  },
  pt: {
    "flux-1-schnell": { about: "Desenha uma imagem a partir de uma descrição.", labels: { prompt: "Descreva a imagem" }, examples: { prompt: "Um porto tranquilo ao amanhecer, em aquarela suave" } },
    m2m100: { about: "Traduz um texto entre idiomas.", labels: { text: "Texto", from: "De", to: "Para" }, examples: { to: "portuguese" } },
    "aura-2": { about: "Lê um texto em voz alta.", labels: { text: "Texto", language: "Idioma" } },
    "read-page": { name: "Leitor de páginas", about: "Traz o texto de uma página web, sem menus nem código.", labels: { url: "Link" } },
  },
};

const LANGUAGES: Record<Exclude<Lang, "en">, Record<string, string>> = {
  es: { english: "inglés", spanish: "español", portuguese: "portugués", french: "francés", german: "alemán", italian: "italiano", chinese: "chino", japanese: "japonés" },
  pt: { english: "inglês", spanish: "espanhol", portuguese: "português", french: "francês", german: "alemão", italian: "italiano", chinese: "chinês", japanese: "japonês" },
};

/** The service with the words of the page. What it sends to the server does not change. */
export function inWords(service: Service, lang: Lang): Service {
  const ours = lang === "en" || service.by ? undefined : OURS[lang][service.id];
  if (!ours) return service;
  const fields: Field[] = service.fields.map((field) => ({ ...field, label: ours.labels[field.name] ?? field.label, example: ours.examples?.[field.name] ?? field.example }));
  return { ...service, name: ours.name ?? service.name, about: ours.about, fields };
}

/** How the page writes one of the options of a field. */
export const optionIn = (option: string, lang: Lang) => (lang !== "en" && LANGUAGES[lang][option]) || option.charAt(0).toUpperCase() + option.slice(1);
