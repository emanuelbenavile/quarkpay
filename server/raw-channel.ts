import { Keypair } from "@stellar/stellar-sdk";
import { toHex } from "../protocol/hex.ts";
import { contentHash, type Question, signQuestion } from "../protocol/question.ts";
import { signVoucher } from "../protocol/voucher.ts";
import type { OpenChannel } from "../web/src/buyer.ts";
import { contractId, PASSPHRASE, walletOf, type World } from "./simulated.ts";

const MODEL = "llama-3.1-8b";
const wallet = walletOf(Keypair.random());

/** Talks to the server without the buyer's code, as an attacker would. */
export async function rawChannel(world: World, blocks = 40, seconds = 900) {
  const session = Keypair.random();
  const provider = await world.provider();
  const post = async (path: string, body: object) => {
    const response = await world.fetch(path, { method: "POST", body: JSON.stringify(body) });
    return { status: response.status, response };
  };
  const { response } = await post("/quotes", { model: MODEL, max_blocks: blocks, seconds });
  const { quote, anchor } = (await response.json()) as { quote: OpenChannel["quote"]; anchor: string };
  const channel = world.open({
    buyer: wallet.address, provider: provider.provider, token: provider.token, session_key: session.rawPublicKey(),
    anchor: Buffer.from(anchor, "hex"), price_per_block: BigInt(quote.price_per_block), max_blocks: blocks, deadline: BigInt(quote.deadline),
  });
  const sign = (question: Omit<Question, "content">, text: string, by = session, id = channel) =>
    signQuestion(by, PASSPHRASE, contractId, id, { ...question, content: contentHash(MODEL, [{ role: "user", content: text }], 0.6) });
  const order = (number: number, first: number, text: string, change: object = {}) => ({
    quote, channel: toHex(channel), number, first_block: first, max_blocks: 8, messages: [{ role: "user", content: text }],
    signature: toHex(sign({ number, first, blocks: 8 }, text)), ...change,
  });
  const send = async (body: object) => {
    const { status, response } = await post(`/answers/${anchor}`, body);
    const refusal = status === 200 ? undefined : ((await response.json()) as { error: string; unpaid?: { block: number; sealed: string } });
    const reader = status === 200 ? response.body!.getReader() : undefined;
    const next = async () => JSON.parse(new TextDecoder().decode((await reader!.read()).value));
    return { status, ...refusal, next };
  };
  const pay = async (block: number, last = false) => {
    const signature = toHex(signVoucher(session, PASSPHRASE, contractId, channel, block));
    const { status, response } = await post(`/answers/${anchor}/vouchers`, { blocks: block, signature, last });
    return { status, ...((await response.json()) as { key?: string; error?: string }) };
  };
  return { session, anchor, channel, sign, order, send, pay };
}
