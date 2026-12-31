// Buys answers with a new testnet account, all with one deposit: node scripts/first-answer.ts "a question" "another one"
import "../proxy/http1.ts";
import { Keypair } from "@stellar/stellar-sdk";
import { openBlock } from "../protocol/block.ts";
import { calls } from "../protocol/channel.ts";
import { fromHex, toHex } from "../protocol/hex.ts";
import { hashTimes } from "../protocol/keychain.ts";
import { contentHash, signQuestion } from "../protocol/question.ts";
import { signVoucher } from "../protocol/voucher.ts";
import { buyUsdc, invoke, newParty, passphrase } from "./testnet.ts";

const server = process.env.WORKER_URL ?? "https://quarkpay.emanuel-benavides.workers.dev";
const questions = process.argv.length > 2 ? process.argv.slice(2) : ["What is a payment channel?"];
const BLOCKS = 4; // the longest answer
const TEMPERATURE = 0.6;

async function send(path: string, body?: object): Promise<Response> {
  const response = await fetch(server + path, body && { method: "POST", body: JSON.stringify(body) });
  if (!response.ok) throw new Error(`${response.status}: ${await response.text()}`);
  return response;
}

async function* lines(response: Response): AsyncGenerator<any> {
  let rest = "";
  for await (const text of response.body!.pipeThrough(new TextDecoderStream())) {
    const found = (rest + text).split("\n");
    rest = found.pop()!;
    for (const line of found) yield JSON.parse(line);
  }
}

// 1. A buyer with test USDC, and a quote with enough blocks for every question.
const buyer = await newParty("buyer");
await buyUsdc(buyer);
const { contract, provider, token, models }: any = await (await send("/provider")).json();
const model = models[0].id;
const { quote, anchor }: any = await (await send("/quotes", { model, max_blocks: BLOCKS * questions.length })).json();

// 2. The deposit: one transaction that sets the most all of this can cost.
const session = Keypair.random();
const { value } = await invoke(buyer, calls.open(contract, {
  buyer: buyer.keys.publicKey(),
  provider,
  token,
  session_key: session.rawPublicKey(),
  anchor: fromHex(anchor, 32)!,
  price_per_block: BigInt(quote.price_per_block),
  max_blocks: quote.max_blocks,
  deadline: BigInt(quote.deadline),
}));
const channel = value as Uint8Array;

let paid = 0;
let previous = fromHex(anchor, 32)!;
for (const [index, text] of questions.entries()) {
  // 3. Sign the question. Its answer starts at the block after the last one paid.
  const messages = [{ role: "user", content: text }];
  const content = contentHash(model, messages, TEMPERATURE);
  const question = { number: index + 1, first: paid + 1, blocks: BLOCKS, content };
  const answer = await send(`/answers/${anchor}`, {
    quote, channel: toHex(channel), number: question.number, first_block: question.first, max_blocks: BLOCKS,
    messages, temperature: TEMPERATURE, signature: toHex(signQuestion(session, passphrase, contract, channel, question)),
  });

  // 4. For each locked block: sign a voucher, get its key, check it against the key before it, and read.
  for await (const { block, sealed, end } of lines(answer)) {
    if (end?.error) throw new Error(end.error);
    if (end) break;
    if (block !== paid + 1) throw new Error("that is not the next block: stop signing");
    const signature = toHex(signVoucher(session, passphrase, contract, channel, block));
    const { key }: any = await (await send(`/answers/${anchor}/vouchers`, { blocks: block, signature })).json();
    const bytes = fromHex(key, 32)!;
    if (toHex(hashTimes(bytes, 1)) !== toHex(previous)) throw new Error("wrong key: stop signing");
    process.stdout.write(await openBlock(bytes, fromHex(anchor, 32)!, block, fromHex(sealed, sealed.length / 2)!));
    previous = bytes;
    paid = block;
  }
  console.log("\n");
}
