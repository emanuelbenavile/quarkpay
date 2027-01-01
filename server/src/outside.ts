/** The most that one call can take, and the most that it can bring. */
export const CALL_MS = 30_000;
export const MAX_BYTES = 256 * 1_024;
const MAX_REDIRECTS = 3;

/** Nothing worth paying for arrived. The buyer reads the message, so it says nothing about the provider's server. */
export class NotDelivered extends Error {}

/**
 * An address that the server may call: https, with a domain and nothing else that could lead
 * somewhere private. With `local`, which is only for a computer, also http on localhost.
 */
export function publicUrl(value: unknown, local = false): URL | undefined {
  if (typeof value !== "string" || value.length > 2_000) return undefined;
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return undefined;
  }
  if (url.username || url.password) return undefined;
  if (local && url.protocol === "http:" && url.hostname === "localhost") return url;
  // `URL` writes every form of an IPv4 address with dots and numbers, and IPv6 in brackets.
  const isName = /^([a-z0-9]([a-z0-9-]*[a-z0-9])?\.)+[a-z][a-z0-9-]*[a-z0-9]$/.test(url.hostname);
  const isPrivate = /\.(local|localhost|internal|lan|home|arpa|test|invalid|onion)$/.test(url.hostname);
  return url.protocol === "https:" && !url.port && isName && !isPrivate ? url : undefined;
}

export interface Reply { type: string; text: string; url: URL }

/**
 * Calls an address and reads its answer as text. Anything but a complete 2xx is a `NotDelivered`.
 * With `redirects`, each new address goes through `publicUrl` too. Without them, they are a failure.
 */
export async function callOutside(
  first: URL, init: { method?: string; headers?: Record<string, string>; body?: string },
  { who, redirects = false, maxBytes = MAX_BYTES }: { who: string; redirects?: boolean; maxBytes?: number },
): Promise<Reply> {
  const signal = AbortSignal.timeout(CALL_MS);
  try {
    let url = first;
    for (let hops = 0; ; hops++) {
      const response = await fetch(url.href, { ...init, redirect: "manual", signal });
      if (response.status >= 300 && response.status < 400) {
        await response.body?.cancel();
        const next = redirects && hops < MAX_REDIRECTS ? publicUrl(new URL(response.headers.get("location") ?? "", url).href) : undefined;
        if (!next) throw new NotDelivered(`${who} sent us to another address`);
        url = next;
        continue;
      }
      if (!response.ok) {
        await response.body?.cancel();
        throw new NotDelivered(`${who} answered ${response.status}`);
      }
      const type = (response.headers.get("content-type") ?? "").split(";")[0]!.trim().toLowerCase();
      return { type, text: await readText(response, maxBytes, who), url };
    }
  } catch (error) {
    if (error instanceof NotDelivered) throw error;
    throw new NotDelivered(signal.aborted ? `${who} took too long` : `${who} could not be reached`);
  }
}

async function readText(response: Response, maxBytes: number, who: string): Promise<string> {
  const decoder = new TextDecoder();
  const reader = response.body?.getReader();
  let text = "";
  for (let size = 0; reader; ) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > maxBytes) {
      await reader.cancel();
      throw new NotDelivered(`${who} sent more than ${Math.floor(maxBytes / 1_024)} KB`);
    }
    text += decoder.decode(value, { stream: true });
  }
  return text + decoder.decode();
}
