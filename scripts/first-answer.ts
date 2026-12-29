// Buys one answer with a new testnet account: node scripts/first-answer.ts "your question"
import { Keypair } from "@stellar/stellar-sdk";
import { openBlock } from "../protocol/block.ts";
import { calls } from "../protocol/channel.ts";
import { fromHex, toHex } from "../protocol/hex.ts";
import { hashTimes } from "../protocol/keychain.ts";
import { signVoucher } from "../protocol/voucher.ts";
import { buyUsdc, invoke, newParty, passphrase } from "./testnet.ts";

const server = process.env.WORKER_URL ?? "https://quarkpay.emanuel-benavides.workers.dev";
const question = process.argv[2] ?? "What is a payment channel?";

async function send(path: string, body?: object): Promise<Response> {
  const response = await fetch(server + path, body && { method: "POST", body: JSON.stringify(body) });
  if (!response.ok) throw new Error(`${response.status}: ${await response.text()}`);
  return response;
}

// 1. A buyer with test USDC, and a quote for up to 4 blocks.
const buyer = await newParty("buyer");
await buyUsdc(buyer);
const { contract, provider, token, models }: any = await (await send("/provider")).json();
const { quote, anchor }: any = await (await send("/quotes", { model: models[0].id, max_blocks: 4 })).json();

// 2. The deposit: one transaction that sets the most this answer can cost.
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

// 3. The answer arrives locked, one line of JSON for each block.
const messages = [{ role: "user", content: question }];
const locked = await (await send(`/answers/${anchor}`, { quote, channel: toHex(channel), messages })).text();

// 4. Sign a voucher for a block, get its key, check it against the key before it, and read.
let previous = fromHex(anchor, 32)!;
for (const line of locked.trim().split("\n")) {
  const { block, sealed, end } = JSON.parse(line);
  if (end) break;
  const signature = toHex(signVoucher(session, passphrase, contract, channel, block));
  const { key }: any = await (await send(`/answers/${anchor}/vouchers`, { blocks: block, signature })).json();
  const bytes = fromHex(key, 32)!;
  if (toHex(hashTimes(bytes, 1)) !== toHex(previous)) throw new Error("wrong key: stop signing");
  process.stdout.write(await openBlock(bytes, fromHex(anchor, 32)!, block, fromHex(sealed, sealed.length / 2)!));
  previous = bytes;
}
console.log();
