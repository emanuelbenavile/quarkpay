import type { Claim } from "../../protocol/channel.ts";
import { contractId, providerAddress, readChannel, Rejected } from "./stellar.ts";

export { ClaimQueue } from "./claim-queue.ts";

export default {
  async fetch(request, env): Promise<Response> {
    const { pathname } = new URL(request.url);
    try {
      if (request.method === "GET" && pathname === "/provider") {
        return json({ contract: contractId, provider: providerAddress(env) });
      }

      const id = /^\/channels\/([0-9a-f]{64})$/.exec(pathname)?.[1];
      if (request.method === "GET" && id) return json(await readChannel(env, fromHex(id)));

      if (request.method === "POST" && pathname === "/claims") {
        const claim = parseClaim(await request.text());
        if (!claim) return json({ error: "expected id, blocks, signature and key" }, 400);
        const outcome = await env.CLAIM_QUEUE.getByName("provider").claim(claim);
        return "hash" in outcome ? json({ contract: contractId, hash: outcome.hash }, 202) : json(outcome, 422);
      }
      return json({ error: "not found" }, 404);
    } catch (error) {
      if (error instanceof Rejected) return json({ error: error.message, code: error.code }, 422);
      console.error(JSON.stringify({ path: pathname, error: String(error) }));
      return json({ error: "Stellar did not answer. Try again." }, 502);
    }
  },
} satisfies ExportedHandler<Env>;

function parseClaim(body: string): Claim | undefined {
  if (body.length > 1_000) return undefined;
  try {
    const { id, blocks, signature, key } = JSON.parse(body) as Record<string, unknown>;
    if (typeof id !== "string" || !/^[0-9a-f]{64}$/.test(id)) return undefined;
    if (typeof blocks !== "number" || !Number.isInteger(blocks) || blocks < 1 || blocks > 1_000) return undefined;
    if (typeof signature !== "string" || !/^[0-9a-f]{128}$/.test(signature)) return undefined;
    if (typeof key !== "string" || !/^[0-9a-f]{64}$/.test(key)) return undefined;
    return { id: fromHex(id), blocks, signature: fromHex(signature), key: fromHex(key) };
  } catch {
    return undefined;
  }
}

const fromHex = (text: string) => Uint8Array.from(text.match(/../g) ?? [], (pair) => parseInt(pair, 16));
const toHex = (value: Uint8Array) => Array.from(value, (byte) => byte.toString(16).padStart(2, "0")).join("");

function json(value: unknown, status = 200): Response {
  const body = JSON.stringify(value, (_, item: unknown) => {
    if (typeof item === "bigint") return item.toString();
    return item instanceof Uint8Array ? toHex(item) : item;
  });
  return new Response(body, { status, headers: { "content-type": "application/json" } });
}
