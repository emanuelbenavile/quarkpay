import type { Delivery, Field, Input, Kind } from "../../protocol/request.ts";
import { callOutside, NotDelivered, publicUrl } from "./outside.ts";

/** What anybody can see of a service. One call is one block. */
export interface Service {
  id: string;
  name: string;
  kind: Kind;
  about: string;
  price_per_block: bigint;
  fields: Field[];
  /** The contract that the channel pays, when the service is not QuarkPay's own. */
  pay_to?: string;
  /** The domain that its provider proved to own. */
  by?: string;
}

interface OwnService extends Service {
  /** It uses the free quota of Workers AI. */
  ai: boolean;
  call: (ai: Ai, input: Input, local: boolean) => Promise<Delivery>;
}

const LANGUAGES = ["english", "spanish", "portuguese", "french", "german", "italian", "chinese", "japanese"];
const MAX_PAGE_BYTES = 1_024 * 1_024;
const MAX_PAGE_TEXT = 20_000;

/**
 * The services of QuarkPay itself. Prices are for testnet, in units of USDC with 7 decimals, and
 * no two products of this provider share one: a channel that bought nothing is told apart by it.
 */
export const ownServices: OwnService[] = [
  {
    id: "flux-1-schnell", name: "FLUX.1 schnell", kind: "image", about: "Draws an image from a description.",
    price_per_block: 200_000n, ai: true,
    fields: [{ name: "prompt", label: "Describe the image", example: "A quiet harbor at dawn, soft watercolor", max: 1_000 }],
    call: async (ai, { prompt = "" }) => {
      const { image } = (await ai.run("@cf/black-forest-labs/flux-1-schnell", { prompt, steps: 4 })) as { image?: string };
      return media(image, "image/jpeg");
    },
  },
  {
    id: "m2m100", name: "M2M100", kind: "translation", about: "Translates a text between languages.",
    price_per_block: 40_000n, ai: true,
    fields: [
      { name: "text", label: "Text", example: "You only pay for what arrives.", max: 2_000 },
      { name: "from", label: "From", example: "english", max: 20, options: LANGUAGES },
      { name: "to", label: "To", example: "spanish", max: 20, options: LANGUAGES },
    ],
    call: async (ai, { text = "", from = "", to = "" }) => {
      const answer = await ai.run("@cf/meta/m2m100-1.2b", { text, source_lang: from, target_lang: to });
      const { translated_text } = answer as { translated_text?: string };
      return written(translated_text);
    },
  },
  {
    id: "aura-2", name: "Aura 2", kind: "voice", about: "Reads a text out loud.",
    price_per_block: 150_000n, ai: true,
    fields: [
      // It uses more of the free quota than the others: 200 characters are about 5% of a day.
      { name: "text", label: "Text", example: "Hello. This voice was paid for in USDC, on Stellar.", max: 200 },
      { name: "language", label: "Language", example: "english", max: 20, options: ["english", "spanish"] },
    ],
    call: async (ai, { text = "", language = "" }) => {
      const input = { text, encoding: "mp3" } as const;
      const answer: unknown = language === "spanish"
        ? await ai.run("@cf/deepgram/aura-2-es", input)
        : await ai.run("@cf/deepgram/aura-2-en", input);
      const audio = new Uint8Array(await new Response(answer as ReadableStream).arrayBuffer());
      return media(toBase64(audio), "audio/mpeg");
    },
  },
  {
    id: "read-page", name: "Page reader", kind: "data", about: "Brings the text of a web page, without menus or code.",
    price_per_block: 80_000n, ai: false,
    fields: [{ name: "url", label: "Link", example: "https://example.com/", max: 500 }],
    call: async (_, { url = "" }, local) => {
      const address = publicUrl(url, local);
      if (!address) throw new NotDelivered("That is not a public https link");
      const headers = { accept: "text/html,text/plain", "user-agent": "QuarkPay page reader" };
      const page = await callOutside(address, { headers }, { who: "The page", redirects: true, maxBytes: MAX_PAGE_BYTES });
      if (!/^(text\/|application\/xhtml)/.test(page.type)) throw new NotDelivered("That link is not a page with text");
      return written((page.type === "text/plain" ? page.text : textOf(page.text)).slice(0, MAX_PAGE_TEXT));
    },
  },
];

function written(text: string | undefined): Delivery {
  if (!text?.trim()) throw new NotDelivered("Nothing was written");
  return { type: "text/plain", body: text.trim() };
}

function toBase64(bytes: Uint8Array): string {
  let text = "";
  for (let at = 0; at < bytes.length; at += 8_192) text += String.fromCharCode(...bytes.subarray(at, at + 8_192));
  return btoa(text);
}

/** Workers AI does not always say the format, so the first bytes do. */
function media(base64: string | undefined, usual: string): Delivery {
  if (!base64) throw new NotDelivered("Nothing was made");
  const type = base64.startsWith("iVBOR") ? "image/png" : base64.startsWith("UklGR") ? "audio/wav" : usual;
  return { type, body: base64 };
}

/** The text of a page, one line per paragraph. */
export function textOf(html: string): string {
  const [, title = ""] = /<title[^>]*>([^<]*)<\/title>/i.exec(html) ?? [];
  const body = html
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<(script|style|noscript|svg|head|title|nav|footer|template)\b[\s\S]*?<\/\1\s*>/gi, " ")
    .replace(/<(br|\/p|\/div|\/li|\/h[1-6]|\/tr|\/section|\/article)\b[^>]*>/gi, "\n")
    .replace(/<[^>]*>/g, " ");
  const lines = plain(body).split("\n").map((line) => line.replace(/\s+/g, " ").trim()).filter(Boolean);
  const name = plain(title).replace(/\s+/g, " ").trim();
  // A page whose text is made by its own code has nothing here, and its title alone is not worth paying for.
  if (!lines.length) return "";
  return (name && lines[0] !== name ? [name, ...lines] : lines).join("\n");
}

const NAMED: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };
const plain = (text: string) => text.replace(/&(#x?[0-9a-f]+|\w+);/gi, (all, code: string) => {
  if (!code.startsWith("#")) return NAMED[code.toLowerCase()] ?? all;
  const number = /^#x/i.test(code) ? parseInt(code.slice(2), 16) : parseInt(code.slice(1), 10);
  return number > 0 && number <= 0x10ffff ? String.fromCodePoint(number) : all;
});

/** Undefined unless it has every field, each with a value it takes, and nothing else. */
export function parseInput(fields: Field[], value: unknown): Input | undefined {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return undefined;
  const given = value as Record<string, unknown>;
  if (Object.keys(given).length !== fields.length) return undefined;
  const input: Input = {};
  for (const { name, max, options } of fields) {
    const text = Object.hasOwn(given, name) ? given[name] : undefined;
    if (typeof text !== "string" || !text.trim() || text.length > max || (options && !options.includes(text))) return undefined;
    input[name] = text;
  }
  return input;
}
