<p align="center">
  <a href="https://quarkpay.emanuel-benavides.workers.dev"><img src=".github/assets/banner.svg" width="100%" alt="QuarkPay. Pay AI on delivery. Each block of the answer opens only when it is paid. Stellar settles it."></a>
</p>

<p align="center">
  <a href="https://quarkpay.emanuel-benavides.workers.dev"><b>Website</b></a> ·
  <a href="https://quarkpay.emanuel-benavides.workers.dev/demo"><b>Demo, no wallet needed</b></a> ·
  <a href="https://quarkpay.emanuel-benavides.workers.dev/console"><b>Console</b></a> ·
  <a href="https://quarkpay.emanuel-benavides.workers.dev/docs"><b>Docs</b></a>
</p>

<p align="center">
  <a href="https://github.com/emanuelbenavile/quarkpay/actions"><img alt="Checks" src="https://img.shields.io/github/actions/workflow/status/emanuelbenavile/quarkpay/checks.yml?branch=main&label=checks&style=flat-square&labelColor=00021e"></a>
  <a href="https://stellar.expert/explorer/testnet/contract/CCDLDOG35XVFCRT7VRJ5FXYG54U7MZSZ42Z3YTGZS3KUAP67RMEZL3NC"><img alt="Runs on Stellar testnet" src="https://img.shields.io/badge/Stellar-testnet-61177c?logo=stellar&logoColor=f1c9fe&style=flat-square&labelColor=00021e"></a>
  <a href="#use-it-from-your-app"><img alt="API in the OpenAI format" src="https://img.shields.io/badge/API-OpenAI_format-61177c?x=1&style=flat-square&labelColor=00021e"></a>
  <a href="LICENSE"><img alt="License: Apache 2.0" src="https://img.shields.io/badge/license-Apache_2.0-61177c?x=1&style=flat-square&labelColor=00021e"></a>
</p>

# QuarkPay

**Pay AI on delivery. Each block of the answer opens only when it is paid, and Stellar settles it.**

**What it is.** A way to buy AI answers block by block, in USDC. The answer arrives locked, in blocks of up to 100 tokens. The buyer signs a voucher for a block and gets the key that opens it.

**The problem.** Paying an AI per use means someone goes first. Pay up front and the answer may never come; answer first and the payment may never come. A meter counts tokens, but it does not fix that.

**Why it needs Stellar.** If the provider keeps the key, a Soroban contract settles it: the only way to collect is to publish that key on chain, in the same transaction as the payment. Without the contract, someone has to be trusted to hold the money or the key.

**Who it is for.** Agents and apps that buy inference from providers they do not know, and providers that sell without asking for accounts or credit cards.

**Try it.** The [demo](https://quarkpay.emanuel-benavides.workers.dev/demo) creates a test account for you. Ask something, watch each block get paid, then try to cheat. From a terminal, with Node.js 22.18+:

```sh
npm install
node scripts/first-answer.ts "What is a payment channel?"
```

<table>
  <tr>
    <td width="50%"><a href="https://quarkpay.emanuel-benavides.workers.dev/demo"><img src=".github/assets/demo.png" alt="The demo: an answer with 0.04 USDC deposited, what was paid for its blocks, and what comes back"></a></td>
    <td width="50%"><a href="https://quarkpay.emanuel-benavides.workers.dev/console"><img src=".github/assets/console.png" alt="The console: payments, blocks and channels read from Stellar testnet"></a></td>
  </tr>
  <tr>
    <td><b>Demo.</b> A real answer, what it cost and what comes back.</td>
    <td><b>Console.</b> Every payment, read from Stellar testnet.</td>
  </tr>
</table>

## How it works

<img src=".github/assets/payment.svg" width="100%" alt="Four steps: set a cap, get the answer locked, pay to open each block, settle once.">

1. **Set a cap.** The buyer deposits the most it can spend in a Stellar contract.
2. **Get it locked.** The answer arrives in blocks of up to 100 tokens, all closed.
3. **Pay to open.** A signed voucher for a block brings the key that opens it. No transaction is needed for each block.
4. **Settle once.** One transaction pays every open block. After the deadline, the buyer recovers the rest.

| | Who goes first | If the answer never comes | On-chain transactions |
|---|---|---|---|
| Pay up front | The buyer | The buyer already paid | One per payment |
| Pay at the end | The provider | Nothing to pay, but the buyer can also keep a good answer and not pay | One per payment |
| Pay by meter | Whoever trusts the count | Tokens are counted, delivery is not proven | Depends on the meter |
| **QuarkPay** | **Nobody, beyond one block** | **The provider cannot collect a block without publishing its key** | **Open, claim and, if something is left, recover** |

## Proof on testnet

| | |
|---|---|
| Contract on testnet | [`CCDLDOG35XVFCRT7VRJ5FXYG54U7MZSZ42Z3YTGZS3KUAP67RMEZL3NC`](https://stellar.expert/explorer/testnet/contract/CCDLDOG35XVFCRT7VRJ5FXYG54U7MZSZ42Z3YTGZS3KUAP67RMEZL3NC) |
| SHA-256 of its code | `e8cf6e00de70192651341d57546c364c16e3140a31e0e818c3ce09ef7aac3b83` |

One command has two buyers open a channel each at the same moment, then pays, cheats and recovers on the real testnet. It compares USDC balances after every step and stops if one is off. These are the transactions of one run:

| Step | Result | Transaction |
|---|---|---|
| Buyer A opens: 3 blocks at 0.01 USDC | 0.03 deposited | [`597b3272`](https://stellar.expert/explorer/testnet/tx/597b3272721e02b3f5803159a93c942de8550247f5827ee233504ce35650583f) |
| Buyer B opens in the same ledger: 4 blocks at 0.025 USDC | 0.10 deposited | [`f8b3f65d`](https://stellar.expert/explorer/testnet/tx/f8b3f65df578f0b83b7cb08a0c53ec847f093e6ddf23eee7b479d2ec4025352e) |
| **Cheat:** claim with a fake key | Rejected | [`58b08f7c`](https://stellar.expert/explorer/testnet/tx/58b08f7ca153cbc1874262550f39e1bfacdf71178af003914743a51072a2cf54) |
| **Cheat:** use a voucher from the other channel | Rejected | [`72203324`](https://stellar.expert/explorer/testnet/tx/7220332415bd6aaf741d156384fa0ca0a1b375611d480dd5d611c414c3c4a6ce) |
| Claim 1 block | 0.01 paid | [`4245f283`](https://stellar.expert/explorer/testnet/tx/4245f2838a231c4a84587dd11074efd756aef892861f40a6cdd0d35f10bb67cf) |
| Claim 2 blocks at once | 0.05 paid | [`4aa771d9`](https://stellar.expert/explorer/testnet/tx/4aa771d9d36653d2704697b7d42a8ca9a5404ccd9964b17d1624ddc93be8ab80) |
| **Cheat:** collect the same block twice | Rejected | [`bb3f1136`](https://stellar.expert/explorer/testnet/tx/bb3f1136f6126d848686807925d170af49a395d200a1f1af23ae29038868d2f9) |
| Buyer A recovers | 0.02 back | [`00d02978`](https://stellar.expert/explorer/testnet/tx/00d029781a6c2d9b37fcf43f05cfbc0d926c2c4af1a6d73d6eb0215b740e7885) |
| Buyer B recovers | 0.05 back | [`8add2e7f`](https://stellar.expert/explorer/testnet/tx/8add2e7fe4f646562ccbd12de5f425163c59381212ff620bdf8f0f2260d71ad2) |

Each buyer started with 1 USDC. They ended with 0.99 and 0.95, and the providers were paid 0.01 and 0.05.

Run it yourself with `npm run testnet:payments`. The contract's tests also catch 27 of 27 checks removed or weakened on purpose.

## What works today

| Part | State |
|---|---|
| Contract: open, claim, recover | Done, tested on the compiled file |
| Testnet deployment | Done, and the code on chain has the same hash as the local build |
| Payments and cheats on testnet | Done, every balance checked. [Transactions above](#proof-on-testnet) |
| Provider server: sells a real model's answer in locked blocks | Done, tested on testnet. [How to check it](#architecture) |
| [Demo](https://quarkpay.emanuel-benavides.workers.dev/demo): ask, pay, read, recover, and try to cheat | Done. It creates a test account for you and every payment is a real testnet transaction |
| [Console](https://quarkpay.emanuel-benavides.workers.dev/console): ask, pay, read and recover with your own wallet, and see your usage, models and channels | Done. Opens with Varial (formerly Freighter), xBull, LOBSTR, Albedo and five more. Paid on testnet with simulated Varial and Rabet extensions, not yet with the real ones. Google, or a wallet from another network such as MetaMask or Phantom, gives you a Stellar wallet through Privy. MetaMask and Phantom were tested with simulated extensions, Google not yet with a real account |
| [Local endpoint](#use-it-from-your-app) in the OpenAI format, so an app only changes its base URL | Done, tested on testnet with OpenAI's own client, unmodified |
| [Checks on every pull request](https://github.com/emanuelbenavile/quarkpay/actions): contract, server and web | Done |

**Unfinished**

- **Money back for a wrong answer** ([#24](https://github.com/emanuelbenavile/quarkpay/issues/24)). Today you are protected if a block does not come, not if it is wrong.
- **Starting a purchase with x402** ([#22](https://github.com/emanuelbenavile/quarkpay/issues/22)).

Nothing here is audited. It runs on testnet only: do not use it with real money.

## Use it from your app

One command starts an endpoint in the OpenAI format on your own machine:

```sh
npm run proxy -- --cap 0.5
```

Then point your app to it. With OpenAI's client only the base URL changes:

```js
import OpenAI from "openai";

const client = new OpenAI({ baseURL: "http://localhost:4020/v1", apiKey: "not-used" });

const stream = await client.chat.completions.create({
  model: "granite-4-micro",
  messages: [{ role: "user", content: "What is a payment channel?" }],
  max_tokens: 300,
  stream: true,
});
for await (const part of stream) process.stdout.write(part.choices[0]?.delta.content ?? "");
```

The program opens the channel, checks each key, signs a voucher per block and gives your app plain text. The first time, it creates a testnet account with test money and keeps its key in `.quarkpay/`, which git ignores.

<details>
<summary><b>Options and limits of the local endpoint</b></summary>

| Option | What it does |
|---|---|
| `--cap 0.5` | The most USDC this run can spend. Default: 1. When it is reached, requests get a 429 and nothing is signed |
| `--model <id>` | Answers every request with this model, for apps where you cannot change the name |
| `--port 4020` | Port on your machine |
| `--server <url>` | Another provider |

- **If a block does not open,** your app gets an error and nothing more is signed. At most one block is at risk.
- **What you do not use comes back on its own** when the deposit expires, after 5 minutes. If the program was closed, it does it the next time it starts.
- **`max_tokens` becomes blocks** of up to 100 tokens, and that sets the deposit.
- **Not supported:** tools, images, audio, `n` above 1, `stop`, `logprobs` and JSON mode. Those requests get a 400 before any payment.
- **Only programs on your machine can use it.** Web pages are refused.
- **Run one at a time.** Two of them would send transactions from the same account and get in each other's way.

</details>

## Architecture

<img src=".github/assets/architecture.svg" width="100%" alt="The buyer and the AI provider exchange questions, vouchers, locked blocks and keys off chain. The Stellar contract holds the deposit and settles.">

The buyer and the provider talk over HTTP: question and vouchers one way, locked blocks and keys the other. The contract on Stellar holds the USDC deposit. The buyer calls `open` and `recover`, and the provider calls `claim`, which publishes the key.

<details>
<summary><b>The protocol, step by step</b></summary>

[PayWord](https://people.csail.mit.edu/rivest/pubs/RS96a.pdf) (Rivest and Shamir, 1996) is a chain of hashes where each value the **buyer** reveals is a payment. QuarkPay reverses it: the **provider** owns the chain, and each value it reveals is a delivery.

The provider picks a random last key and hashes it backwards. Hashing is easy in one direction only, so a key gives away the earlier ones and never the next one.

```
key 3  ──sha256──▶  key 2  ──sha256──▶  key 1  ──sha256──▶  anchor
```

```mermaid
sequenceDiagram
    participant B as Buyer
    participant P as AI provider
    participant C as Contract
    B->>P: model and number of blocks
    P-->>B: price and anchor
    B->>C: open: deposit the cap (3 blocks = 0.03 USDC)
    B->>P: question
    loop each block, while the buyer wants more
        P-->>B: block i, locked with key i
        B->>P: voucher "i blocks", signed off chain
        P-->>B: key i, so the block opens
    end
    P->>C: claim(newest voucher, newest key)
    Note over C: checks both, pays every block and publishes the key
    opt the provider kept key i
        C-->>B: key i, if the provider collected for it
    end
    B->>C: recover, after the deadline
    C-->>B: everything that was not claimed
```

- **The blockchain is the judge, not the messenger.** Keys travel over HTTP in milliseconds. If one is missing, the provider can only collect by publishing it, and the buyer reads it there. If it does not collect, the buyer recovers the money.
- **Without the contract,** someone has to be trusted to hold the money or the key.
- **The wallet signs twice:** to open and to recover. A session key made for that channel signs the vouchers.
- **A wallet from another network only signs you in.** MetaMask, Phantom and others sign a message, which costs nothing, and Privy gives you a Stellar wallet that is the same every time you come back with that wallet. No money moves between networks: you pay from the Stellar wallet.
- **Google and other networks are optional:** they need a Privy app ID in `VITE_PRIVY_APP_ID` (`web/.env.local`, which git ignores) when the site is built. Without it the console only offers Stellar wallets. The ID is public, and Privy's app secret is not used anywhere. A wallet from Privy signs without a window of its own, so the button you press in the console is the confirmation.
- **Vouchers are cumulative.** The newest one replaces the earlier ones, and one claim can cover several blocks.

</details>

<details>
<summary><b>The contract: functions, vouchers and limits</b></summary>

| Function | Who signs | What it does |
|---|---|---|
| `open(terms)` | Buyer | Deposits `price_per_block × max_blocks` and returns the channel id, the SHA-256 of the terms. The same terms cannot open twice |
| `claim(id, blocks, signature, key)` | Provider | Before the deadline, pays the new blocks and publishes the key |
| `recover(id)` | Buyer | From the deadline on, returns what was not claimed |
| `get(id)` | Nobody | Reads a channel |
| `voucher_message(id, blocks)` | Nobody | Returns the exact bytes a voucher signs |

A voucher signs 127 bytes: the tag `quarkpay/voucher/v1`, the network id, the contract address as XDR, the channel id (32 bytes) and the block count (`u32`, big endian). It is not valid on another network, contract or channel.

A channel has at most 1,000 blocks and lasts at most 7 days. Claiming all 1,000 blocks at once takes about 9.1 million CPU instructions in the local test environment.

</details>

<details>
<summary><b>The provider server: requests, rules and variables</b></summary>

A Cloudflare Worker that quotes a price, runs an open model and sells its answer block by block. To check the one that is live, in about a minute:

```sh
WORKER_URL=https://quarkpay.emanuel-benavides.workers.dev npm run testnet:worker
```

It buys two real answers, one from each model. In one the buyer pays one block and leaves, and the provider must collect it with nobody calling the server again. In the other the buyer pays every block, checks each key against the one before it, and tries a changed quote, a second channel for the same quote, a voucher from another channel and a block that is not written yet. At the end the provider's balance must have grown by exactly the blocks that were opened.

| Request | Body | Answer |
|---|---|---|
| `GET /provider` | | The contract, the provider's address, and the models with their prices |
| `GET /channels` | | What the network recorded in the last days: channels opened, claims and recoveries, each with its transaction |
| `POST /quotes` | `model`, `max_blocks`, optional `seconds` | A `quote` and its `anchor`. Open the channel with exactly those terms |
| `POST /answers/:anchor` | `quote`, `channel`, `messages`, optional `temperature` | One JSON object per line, as the model writes: `{"block":1,"sealed":"..."}`, and at the end `{"end":{"blocks":2}}`. Asking again returns the same blocks |
| `POST /answers/:anchor/vouchers` | `blocks`, `signature` | The `key` of that block, which also gives the earlier ones |

- **The server reads the channel from the contract before running the model:** token, price, anchor, number of blocks, provider and deadline.
- **No quote is stored.** The last key is an HMAC of the quote, so a changed quote leads to another anchor.
- **Each block is locked with AES-GCM.** Its key goes through HKDF first, because a plain SHA-256 of it is the previous key, which the buyer already has.
- **One claim per answer.** The server collects when every block is paid, or after 30 quiet seconds, or one minute before the deadline. If Stellar does not answer, it tries again every 5 seconds.
- **Claims go through a queue,** because Stellar numbers the transactions of an account and two sent at once would take the same number.
- **Questions and unlocked text are not stored.** The locked blocks are deleted at the deadline.
- **Each visitor has a limit:** 10 questions and 300 requests a minute. Past it the server answers 429, and the page says to wait.
- **When the free quota of the models runs out, the server stops quoting** (503) until 00:00 UTC, so nobody deposits for an answer that cannot be written. The page says so and never shows a prepared answer.

| Variable | Used for |
|---|---|
| `PROVIDER_SECRET` | The provider's secret key. `server:account` writes it to `server/.dev.vars`, which git ignores |
| `QUOTE_SECRET` | Secret behind the quotes. `server:account` writes it too. Whoever has it can open any answer |
| `WORKER_URL` | Optional. Server that `testnet:worker` checks. Default: `http://localhost:8787` |

</details>

## Run it

<details>
<summary><b>Build and test the contract</b></summary>

Needs [Rust](https://rustup.rs) 1.91+ with the `wasm32v1-none` target, and [Stellar CLI](https://developers.stellar.org/docs/tools/cli/install-cli) 30+. No keys, accounts or environment variables to build and test.

```sh
rustup target add wasm32v1-none
./scripts/check.sh
```

It builds the contract, runs the tests on the Rust code and again on the compiled file, and prints that file's hash.

```sh
./scripts/break-it.py   # needs Python 3; run check.sh first
```

This one removes or weakens the contract's checks one at a time, in temporary copies, and confirms that a test fails each time. Today it catches 27 of 27.

</details>

<details>
<summary><b>Check the deployed contract, or deploy your own</b></summary>

`check.sh` prints the hash of your own build. It matches with Rust 1.100.1 and Stellar CLI 30.1.0, both on macOS (arm64) and on Linux (x64), where [every pull request is checked](https://github.com/emanuelbenavile/quarkpay/actions). Other versions can produce a different file from the same code.

To deploy your own copy, run `./scripts/deploy-testnet.sh`. It creates a test account the first time, deploys, and stops if the code on chain is not the file you built.

| Variable | Used for |
|---|---|
| `STELLAR` | Optional. Path to another Stellar CLI binary |
| `IDENTITY` | Optional. Stellar CLI identity that deploys. Default: `quarkpay-deployer` |

</details>

<details>
<summary><b>Repeat the payments and the cheats on testnet</b></summary>

Needs [Node.js](https://nodejs.org) 22.18+. No keys to set up: it creates its own accounts and buys test USDC.

```sh
npm install
npm test                    # key chain, vouchers and locked blocks
npm run testnet:payments    # about 1.5 minutes
```

</details>

<details>
<summary><b>Buy your first answer from a script</b></summary>

Buys one answer from the live server with a new account and prints it. It is the shortest complete buyer, and the one the [docs](https://quarkpay.emanuel-benavides.workers.dev/docs) explain:

```sh
node scripts/first-answer.ts "What is a payment channel?"
```

</details>

<details>
<summary><b>Run the website and the server</b></summary>

You need a free Cloudflare account, because the model runs on [Workers AI](https://developers.cloudflare.com/workers-ai/) even in local development:

```sh
npm install
npx wrangler login
npm run server:account    # once: creates the provider's testnet account
npm run build             # the website
npm run server            # leave it running, then open http://localhost:8787
npm run testnet:worker    # optional, in another terminal: the check above, on your server
```

To deploy your own copy to Cloudflare Workers, after those steps:

```sh
npx wrangler deploy -c server/wrangler.jsonc --secrets-file server/.dev.vars
```

The secrets are uploaded to Cloudflare and never enter the repository. Later deploys do not need `--secrets-file`. The website and the server share one address, so there is nothing else to set up.

</details>

## What it does not guarantee

- **Quality.** The contract proves that the key is right, not that the text is. A provider can encrypt garbage or a wrong answer. The buyer finds out when the block opens and stops there, so with one voucher per block the loss is one block.
- **The provider's compute.** The model writes the whole answer, and a buyer can stop signing at any block. The buyer cannot read the rest, but the provider already spent the compute.
- **The size of a block.** A block has up to 100 tokens and costs the same if it is shorter, as the last one usually is. The buyer cannot check the count before paying.
- **A provider that never collects.** Keys are given before the claim. If the server is down until the deadline, the buyer keeps the answer and recovers the money.
- **Late claims.** A claim sent close to the deadline can fail after its key is already visible. Providers must simulate first and leave time to spare.
- **Reused anchors.** The contract does not reject an anchor used before. A provider must serve only one channel per anchor, because keys published in one open the other.
- **Unknown tokens.** The buyer chooses the token. Providers must check the token, price and deadline on chain before serving. Tokens that charge a fee on transfer are not supported.

## Prior work

The idea of trading a key for a payment is not new. This project is a combination of known pieces, applied to AI answers sold by blocks of tokens on Stellar:

- [PayWord and MicroMint](https://people.csail.mit.edu/rivest/pubs/RS96a.pdf): the hash chain
- [FairSwap and FairStream](https://arxiv.org/pdf/2102.04685), [FairRelay](https://arxiv.org/html/2405.02973v1), [Fair Data Exchange](https://arxiv.org/pdf/2506.14944): fair exchange of data for payment
- [A402](https://arxiv.org/abs/2603.01179): atomic exchange for agent payments

It borrows cumulative vouchers from MPP payment channels, but it is **not** a standard MPP channel.

All the code in this repository was written during Stellar Hacks: Full Orbit, in December 2026.

## License

[Apache 2.0](LICENSE)
