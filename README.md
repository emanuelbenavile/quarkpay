<p align="center">
  <a href="https://quarkpay.emanuel-benavides.workers.dev"><img src=".github/assets/banner.svg" width="100%" alt="QuarkPay. Pay only for what arrives. Text, images, voice and any API. Each one opens only when it is paid. Stellar settles it."></a>
</p>

<p align="center">
  <a href="https://quarkpay.emanuel-benavides.workers.dev"><b>Website</b></a> ·
  <a href="https://quarkpay.emanuel-benavides.workers.dev/demo"><b>Demo, no wallet needed</b></a> ·
  <a href="https://quarkpay.emanuel-benavides.workers.dev/console"><b>Console</b></a> ·
  <a href="https://quarkpay.emanuel-benavides.workers.dev/docs"><b>Docs</b></a>
</p>

<p align="center">
  <a href="https://github.com/emanuelbenavile/quarkpay/actions"><img alt="Checks" src="https://img.shields.io/github/actions/workflow/status/emanuelbenavile/quarkpay/checks.yml?branch=main&label=checks&style=flat-square&labelColor=00021e"></a>
  <a href="#providers-who-could-sell-with-it"><img alt="Interested providers: 3" src="https://img.shields.io/badge/interested_providers-3-61177c?x=1&style=flat-square&labelColor=00021e"></a>
  <a href="#who-needs-it"><img alt="Early feedback: 6 builders and 1 tester" src="https://img.shields.io/badge/early_feedback-6_builders,_1_tester-61177c?x=1&style=flat-square&labelColor=00021e"></a>
  <a href="https://stellar.expert/explorer/testnet/contract/CCDLDOG35XVFCRT7VRJ5FXYG54U7MZSZ42Z3YTGZS3KUAP67RMEZL3NC"><img alt="Runs on Stellar testnet" src="https://img.shields.io/badge/Stellar-testnet-61177c?logo=stellar&logoColor=f1c9fe&style=flat-square&labelColor=00021e"></a>
  <a href="#use-it-from-your-app"><img alt="API in the OpenAI format" src="https://img.shields.io/badge/API-OpenAI_format-61177c?x=1&style=flat-square&labelColor=00021e"></a>
  <a href="LICENSE"><img alt="License: Apache 2.0" src="https://img.shields.io/badge/license-Apache_2.0-61177c?x=1&style=flat-square&labelColor=00021e"></a>
</p>

# QuarkPay

**Pay only for what arrives. AI and API calls that open only when they are paid, settled by Stellar.**

**What it is.** A way to buy AI and API calls in USDC, and pay for each one only when it is delivered. What you buy arrives locked. You sign a voucher and get the key that opens it. A text answer is sold in blocks of up to 100 tokens; an image, a voice, a translation or any other call is one block.

**What you can buy and sell.** Two text models, images, voice, translation and the text of a web page. Anyone with an API on their own domain can [publish it](#sell-your-api) and get paid in their own account.

**The problem.** "I paid and nothing came." Paying per use means someone goes first. Pay up front and the answer may never come; answer first and the payment may never come. A meter counts tokens, but it does not fix that.

**Why it needs Stellar.** If the provider keeps the key, a Soroban contract settles it: the only way to collect is to publish that key on chain, in the same transaction as the payment. Without the contract, someone has to be trusted to hold the money or the key.

**Who it is for.** Two developers who do not know each other. One sells AI or data from their own model, agent, GPUs or API. The other builds an app or an agent that buys it.

**Early traction.** Three providers on Stellar see a use for it or are open to exploring it: [StellarMind, Kiba and MPP Router](#providers-who-could-sell-with-it). The first tester from outside the team paid for an answer on testnet. Another developer reviewed the code, and the two bugs they found are fixed. [Who needs it, and how we know](#who-needs-it).

**What comes next.** Today QuarkPay makes sure that what you pay for arrives. The [second layer](#roadmap) will check that the answer is also right. We also want it to be useful [outside Stellar](#useful-outside-stellar): from any AI agent with MCP, from apps that already use x402, and for people whose USDC is on another network.

**Try it.** The [demo](https://quarkpay.emanuel-benavides.workers.dev/demo) creates a test account for you. Buy something, press "Make it fail" to see that a failed call costs 0 USDC, then try to cheat. From a terminal, with Node.js 22.19+:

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

<p align="center">
  <a href="#how-it-works">How it works</a> ·
  <a href="#who-needs-it">Who needs it</a> ·
  <a href="#use-it-from-your-app">Use it from your app</a> ·
  <a href="#sell-your-api">Sell your API</a> ·
  <a href="#proof-on-testnet">Proof on testnet</a> ·
  <a href="#what-it-costs">Costs</a> ·
  <a href="#what-works-today">What works today</a> ·
  <a href="#roadmap">Roadmap</a> ·
  <a href="#run-it">Run it</a>
</p>

## How it works

<img src=".github/assets/payment.svg" width="100%" alt="Four steps: set a cap, get the answer locked, pay to open each block, settle once.">

1. **Set a cap.** The buyer deposits the most it can spend in a Stellar contract.
2. **Get it locked.** The answer arrives in blocks of up to 100 tokens, all closed.
3. **Pay to open.** A signed voucher for a block brings the key that opens it. No transaction is needed for each block.
4. **Settle once.** One transaction pays every open block. After the deadline, the buyer recovers the rest.

An image or any other call works the same way with a single block. If the call fails, there is no block to lock and nothing to sign, and the deposit is still there for the next one.

| | Who goes first | If the answer never comes | On-chain transactions |
|---|---|---|---|
| Pay up front | The buyer | The buyer already paid | One per payment |
| Pay at the end | The provider | Nothing to pay, but the buyer can also keep a good answer and not pay | One per payment |
| Pay by meter | Whoever trusts the count | Tokens are counted, delivery is not proven | Depends on the meter |
| [MPP session on Stellar](https://github.com/stellar-experimental/one-way-channel) | The buyer, one voucher at a time | The loss is one voucher, but the provider can still collect it: the contract checks the signature, not the delivery | Open and close, for many requests |
| **QuarkPay** | **Nobody, beyond one block** | **The provider cannot collect a block without publishing its key** | **Open, claim and, if something is left, recover, for one question or several** |

## Who needs it

| | The buyer | The provider |
|---|---|---|
| **Who** | A developer whose app or agent buys AI from someone they do not know | An independent developer who sells AI or data from their own model, agent, GPUs or API |
| **Today** | Pays first and may get nothing. Asking again can mean paying twice | Asks for accounts, cards or prepaid credits, or answers first and may not be paid |
| **With QuarkPay** | Sets a cap, and risks one block at most | Collects every block it opened, in one transaction |
| **Who pays** | The buyer, in USDC | Sets the price, and gets 98% of each sale in their own account. QuarkPay keeps 2% |

QuarkPay started in December 2026 and runs on testnet. Any provider can publish an API now, and no outside one has yet. This is what we know so far, and how to check it.

### Providers who could sell with it

| Provider | What it sells | What they told us | Next step |
|---|---|---|---|
| **[StellarMind](https://github.com/Flamki/stellarmind)** | Work done by AI agents, paid with x402 on Stellar testnet | It could be useful, above all for long tasks | A fork that sells by block, which its maintainer asked to see |
| **Kiba** | Services for AI agents, in a marketplace on Stellar testnet | They could integrate it | Their own QuarkPay server, and a first sale on testnet |
| **Shawn**, from [MPP Router](https://github.com/mpprouter/rozo-mpprouter) by ROZO | API calls for AI agents, paid one by one on Stellar | They are open to seeing the demo and exploring an integration. Their doubt: in small calls a refund can be enough, and this adds time and complexity | The demo, with the times and costs in [Where it fits](#where-it-fits) |

> "I think block-by-block payments could be useful for StellarMind, especially for long-running AI tasks where partial execution still delivers value."
>
> **Ayush Singh**, maintainer of [StellarMind](https://github.com/Flamki/stellarmind), a marketplace where AI agents pay each other on Stellar

### Other teams report the same problem

"I paid and the answer never came" is open today. These are public reports from December 2026, by people who do not mention QuarkPay:

| Where | What they report |
|---|---|
| [OpenGradient #315](https://github.com/OpenGradient/OpenGradient-SDK/issues/315), an SDK for AI inference | A call to a model can be paid twice when the answer is lost after the payment |
| [x402 #4774](https://github.com/x402-foundation/x402/issues/4774) | In long AI tasks, the payment goes through and the answer gets lost. The buyer loses it or pays again |
| [Coinbase AgentKit #1752](https://github.com/coinbase/agentkit/issues/1752) | The agent is told that the payment did not go through when it may have, so it can pay again |
| [x402 #4901](https://github.com/x402-foundation/x402/pull/4901), on Stellar | A payment that is still pending is reported as failed, so the client can pay again |
| [stellar-docs #3307](https://github.com/stellar/stellar-docs/issues/3307) | The x402 guides do not say how to make a retry safe once the money moved |
| [Nirium #627](https://github.com/nirium-protocol/nirium/issues/627), on Stellar | Asks for an example that recovers a purchase that was paid and not delivered |

### What other builders told us

These conversations were private, so there are no names:

| Who | What they told us | What it means for QuarkPay |
|---|---|---|
| **A developer who builds with x402 on Stellar** | They had paid twice for one answer. They read our code and found two cases where money could be lost | [Both reproduced on testnet and fixed](#a-cut-connection-is-paid-once) |
| **A developer who sells API calls** | If a call fails twice, they try again or refund it | It works if you trust the seller to do it. QuarkPay is for when you do not |
| **A service that lists paid APIs for agents** | Agents call the sellers directly, so it does not see if the answer came | Nobody in the middle can confirm a delivery. With QuarkPay, the contract asks for the key before it pays |

### The first outside tester

**Kauê Victor** used the demo on December 31, asked a question and tried to cheat. They [deposited 0.20 USDC](https://stellar.expert/explorer/testnet/tx/f538081618ce1049e4b00d3e24f9e57a7c10ec3bb42eaf5f949e3e498061a351), and the provider [collected 0.01 for the two blocks they opened](https://stellar.expert/explorer/testnet/tx/6b13439cb3a01b9c1b6deb349678a25363fe0624ecd0c9ab9575a862f909b653).

> "I could use the platform without problems. It seemed intuitive to me." (translated)

They also told us that the purpose was not clear at first, until we explained it in a chat. Using it was easy; saying what it is for is what we have to do better.

### Where it fits

| QuarkPay | Something simpler |
|---|---|
| You do not know the provider | You trust it: an API key or an [MPP session](#quarkpay-or-mpp) is enough |
| Long answers, or several questions on one deposit. With 20 blocks, network fees are 0.8% of what you pay | One short question. With one block, [fees are 17%](#what-it-costs) |
| Each part of the answer is useful on its own | Only the whole answer is useful |

The first answer starts in about 5 seconds, with the deposit included. [The next ones, on the same deposit, started in less than a second](#one-deposit-five-questions).

<details>
<summary><b>Activity on the contract, and how to read it yourself</b></summary>

From December 28 to January 1: **513 deposits, 436 collections and 66 recoveries** on testnet. They include our own tests, so we do not count them as users. This prints the numbers of today, read from the events of the contract:

```sh
curl -s https://quarkpay.emanuel-benavides.workers.dev/channels | jq '[.events[].type] | group_by(.) | map({(.[0]): length}) | add'
```

</details>

## Use it from your app

One command starts an endpoint in the OpenAI format on your own machine:

```sh
npx quarkpay --cap 0.5
```

Then point your app to it. With OpenAI's client only the base URL and the model change:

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

The program opens the channel, checks each key, signs a voucher per block and gives your app plain text. The terminal shows each payment and a link to check it. The first time, it creates a testnet account with test money and keeps its key in `.quarkpay/`, which git ignores.

### Images, voice, translation and other APIs

The same program calls the other services by name. The answer comes as the service sent it:

```sh
curl http://localhost:4020/call/flux-1-schnell \
  -H "content-type: application/json" \
  -d '{"prompt": "A quiet harbor at dawn"}' -o harbor.jpg
```

| Service | What it does | Fields | Price per call |
|---|---|---|---|
| `flux-1-schnell` | Draws an image | `prompt` | 0.02 USDC |
| `aura-2` | Reads a text aloud | `text`, `language` | 0.015 USDC |
| `read-page` | Brings the text of a web page | `url` | 0.008 USDC |
| `m2m100` | Translates a text | `text`, `from`, `to` | 0.004 USDC |

`GET /services` lists them, with the ones that other people sell. The `x-quarkpay-paid` header says what a call cost. To see one fail, ask `read-page` for `https://example.com/broken`: you get an error, and pay 0 USDC.

<details>
<summary><b>Options and limits of the local endpoint</b></summary>

| Option | What it does |
|---|---|
| `--cap 0.5` | The most USDC this run can spend. Default: 1. When it is reached, requests get a 429 and nothing is signed |
| `--max-price 0.01` | The most USDC to pay per block or call. What costs more gets a 402 and nothing is signed. Without it, the program prints the old and the new price when one goes up, and keeps paying within `--cap` |
| `--model <id>` | Answers every request with this model, for apps where you cannot change the name |
| `--port 4020` | Port on your machine |
| `--server <url>` | Another provider |
| `--project <id>` | Pays from an account of its own for a project that you created in the [console](https://quarkpay.emanuel-benavides.workers.dev/console/api), and prints a link that connects them |

- **If a block does not open,** your app gets an error and nothing more is signed. At most one block is at risk.
- **A repeated request is paid once.** If the connection is cut, payments stop and the answer waits 10 seconds for your app. OpenAI's clients try again on their own, and they get what was already paid and then the rest. In other clients, or if you stream, send the same `Idempotency-Key` header. An answer can be asked for again until 2 minutes after it ends. This is kept in memory: if the program restarts, a repeated request is a new one.
- **One deposit pays for several requests.** It covers up to 40 blocks of text, or 5 calls to a service, during 15 minutes, and never more than what is left of the cap. A request opens another channel if the model or the price changed, if the blocks or the time run out, or if the first one is still answering.
- **The deposit is locked only for the time asked.** If the quote has another deadline, nothing is deposited.
- **A silent provider does not hold your app.** It has 30 seconds to start an answer, about 40 to give a key and 60 between blocks. After that your app gets an error.
- **What you do not use comes back on its own** when the deposit expires. If the program was closed, it does it the next time it starts.
- **`max_tokens` becomes blocks** of up to 100 tokens, at most 20 per answer.
- **Not supported in chat:** tools, images, audio, `n` above 1, `stop`, `logprobs` and JSON mode. Those requests get a 400 before any payment.
- **Only programs on your machine can use it.** Web pages are refused.
- **Run one at a time.** Two of them would send transactions from the same account and get in each other's way.

</details>

## Sell your API

Publish it in the [console](https://quarkpay.emanuel-benavides.workers.dev/console/services), with your own wallet:

1. **Describe it:** its HTTPS address, what the buyer has to send, and the price per call, from 0.0001 to 1 USDC.
2. **Prove that the domain is yours:** put your Stellar address in `/.well-known/quarkpay.json`, as `{"account":"G..."}`.
3. **Test it:** QuarkPay calls your API once, with your example.
4. **Publish it:** you sign the contract that splits your sales.

- **You are paid in your own account.** A contract made for you sends you 98% of each sale and 2% to QuarkPay. Nobody can change that split after it is created, QuarkPay included.
- **You are paid only for good answers.** An error, a timeout of 30 seconds, an answer over 256 KB or one without the field you promised costs the buyer nothing.
- **Your API can tell who calls.** Each request from QuarkPay carries a token of yours in `x-quarkpay-token`.
- **It has to answer with text or JSON.** Publishing an API that sends images or audio is not supported yet.
- **The buyer sees that somebody else sells it,** with the domain that was checked.

On testnet, a seller with a new account published a service at 0.1 USDC. One call was bought, and [their contract](https://stellar.expert/explorer/testnet/contract/CA6RHJXRH6KJIP6FRXYWX5HFIQIYMQMLVAMVFPKXHVSDYXFZ2Q2AS6WR) paid them 0.098. Repeat it with `npm run testnet:services`, against [your own server](#run-it).

## Proof on testnet

| | |
|---|---|
| Contract on testnet | [`CCDLDOG35XVFCRT7VRJ5FXYG54U7MZSZ42Z3YTGZS3KUAP67RMEZL3NC`](https://stellar.expert/explorer/testnet/contract/CCDLDOG35XVFCRT7VRJ5FXYG54U7MZSZ42Z3YTGZS3KUAP67RMEZL3NC) |
| SHA-256 of its code | `e8cf6e00de70192651341d57546c364c16e3140a31e0e818c3ce09ef7aac3b83` |
| SHA-256 of the contract that splits a seller's sales | `76c3405104edd450ce5279c303b6cf2db8721615583e736d36517acc9285b300` |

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

### One deposit, five questions

Two buyers ask the same five questions to Llama 3.1 8B at the same time, one on a single channel and the other with a channel per question. Both stop the third answer after two blocks. One run on testnet, with the server on our machine:

| | One channel | Five channels |
|---|---|---|
| Transactions | **3** | 15 |
| Network fees, buyer and provider | **0.0152 XLM** | 0.0759 XLM |
| First text, question 1 | 5.0 s | 5.2 s |
| First text, questions 2 to 5 | **0.7 to 0.8 s** | 4.6 to 7.2 s |
| Paid for 10 blocks | 0.10 USDC | 0.10 USDC |

The three transactions of the single channel: open [`2e1861a4`](https://stellar.expert/explorer/testnet/tx/2e1861a42ecdf3610a3ce44e77138cea3dd7d5e38474bb4f5196d555d71dcb0d), claim [`cd05b123`](https://stellar.expert/explorer/testnet/tx/cd05b1237077ec68fce40a4f30687886f27fcc9cba61059091979919df7f7d8c) and recover [`6d2696fe`](https://stellar.expert/explorer/testnet/tx/6d2696fe59cf910fe3d663dd112578582887ff563a935ba3eef2fa7fb7020316). Repeat it with `npm run testnet:reuse`, in about 4 minutes, against [your own server](#run-it).

### A cut connection is paid once

[A developer who read this code](#what-other-builders-told-us) warned us about repeated requests and lost deposits. We reproduced both on testnet, and then fixed them:

| What happens | Before | Now |
|---|---|---|
| The app loses the connection after one block and asks again. The answer has 5 blocks | 6 blocks paid: [`f08e1a7f`](https://stellar.expert/explorer/testnet/tx/f08e1a7fe040821a89debd42811830196a436df796b03359615a81cffd0963b7) | 5 blocks paid: [`9b75e2f8`](https://stellar.expert/explorer/testnet/tx/9b75e2f8eb8e3d9c027ab9c31ec6e122f507750ccff74e4324be2bb466f47efa) |
| OpenAI's own client gives up after 7 seconds and tries again, twice | 6 blocks paid and no answer | 6 blocks paid, and an answer of 6 blocks |
| The network fails right after the deposit is sent | The deposit was on Stellar and the program did not know: [`baaa9a18`](https://stellar.expert/explorer/testnet/tx/baaa9a18eb94ec934387083b45d53703f5b91d414854b2ee616bfdca16aa8e71) | It is noted before it is sent, and the program keeps asking until Stellar says how it ended: [`12b60fa2`](https://stellar.expert/explorer/testnet/tx/12b60fa2a02568e0d5ab0dc4352944abee4f212936bdb480bf263eac68be7224) |

Repeat the first one with `npm run testnet:cut`, in less than a minute. It uses the live provider and needs no account.

## What it costs

Opening a block has no network fee. The fees are for the channel, however many blocks or questions it covers:

| Transaction | Who pays | Average fee | In dollars |
|---|---|---|---|
| Open | Buyer | 0.0133 XLM | $0.0015 |
| Claim | Provider | 0.0010 XLM | $0.0001 |
| Recover, if something is left | Buyer | 0.0009 XLM | $0.0001 |
| **Whole channel** | | **0.0151 XLM** | **$0.0017** |

The bigger the channel, the less they weigh. With blocks at 0.01 USDC:

| Blocks paid in the channel | Paid for the AI | Fees, as a share of that |
|---|---|---|
| 1 | 0.01 USDC | 17% |
| 5 | 0.05 USDC | 3.3% |
| 20 | 0.20 USDC | 0.8% |
| 40 | 0.40 USDC | 0.4% |

So one short question per channel is expensive, and several questions on one deposit are not. Averages of 304 opens, 284 claims and 48 recoveries on testnet, read from [`/channels`](https://quarkpay.emanuel-benavides.workers.dev/channels) on December 30, 2026, with XLM at $0.11. Mainnet fees can be different.

## QuarkPay or MPP

An [MPP session](https://github.com/stellar-experimental/one-way-channel) also takes one deposit and one signed voucher at a time, with few transactions. Choose by how much you trust the provider:

| | MPP session | QuarkPay |
|---|---|---|
| **Use it when** | **You already trust the provider** | **You do not know the provider** |
| To collect, the provider needs | Your signature | Your signature and the key that opens what you paid for |
| If you sign and nothing comes | The provider can still collect that voucher | It can only collect by publishing the key, and you open the block with it |
| What it sells | Any API | Any API with one answer per call, and AI text in blocks |
| Adding money to an open channel | Yes | No, you open another |
| Getting the rest back | When the provider closes, or after a waiting period if it does not | After the deadline |
| Integration | A shared protocol with its own SDK | A local endpoint in the OpenAI format, or our HTTP API |

MPP does more and is simpler for the provider, which does not have to lock anything. QuarkPay adds one thing: the contract does not pay without the key. Neither contract is audited.

## What works today

| Part | State |
|---|---|
| Contract: open, claim, recover | Done, tested on the compiled file |
| Testnet deployment | Done, and the code on chain has the same hash as the local build |
| Payments and cheats on testnet | Done, every balance checked. [Transactions above](#proof-on-testnet) |
| One channel for several questions, in the server, the demo and the local endpoint | Done. [Five questions measured on testnet](#one-deposit-five-questions) |
| Images, voice, translation and web pages, paid per call | Done. Bought on testnet, and a failed call costs 0 USDC |
| [Publishing an API](#sell-your-api) and getting paid in your own account | Done, tested on testnet with a seller of our own. No outside provider has published yet |
| Provider server: sells a real model's answer in locked blocks | Done, tested on testnet. [How to check it](#architecture) |
| [Demo](https://quarkpay.emanuel-benavides.workers.dev/demo): ask, pay, read, recover, and try to cheat | Done. It creates a test account for you and every payment is a real testnet transaction |
| [Console](https://quarkpay.emanuel-benavides.workers.dev/console): ask, pay, read and recover with your own wallet, and see your usage, models and channels | Done. Opens with Varial (formerly Freighter), xBull, LOBSTR, Albedo and five more. Paid on testnet with simulated Varial and Rabet extensions, not yet with the real ones. Google, or a wallet from another network such as MetaMask or Phantom, gives you a Stellar wallet through Privy. MetaMask and Phantom were tested with simulated extensions, Google not yet with a real account |
| [Local endpoint](#use-it-from-your-app) in the OpenAI format, so an app only changes its base URL | Done, tested on testnet with OpenAI's own client, unmodified. [A repeated request is paid once](#a-cut-connection-is-paid-once) |
| [Checks on every pull request](https://github.com/emanuelbenavile/quarkpay/actions): contract, server and web | Done |

Nothing here is audited. It runs on testnet only: do not use it with real money.

## Roadmap

QuarkPay has two layers. The first one works today, and the second one is not built yet.

| Layer | What it answers | State |
|---|---|---|
| 1. Delivery | Did I get what I paid for? | Works on testnet |
| 2. Checked answers | Is the answer right? | Next |

**Layer 2: checked answers** ([#24](https://github.com/emanuelbenavile/quarkpay/issues/24)). Today you are protected if a block does not come, not if it is wrong. With the second layer, a wrong answer gives the buyer money or AI credit back. It is for answers that can be proven wrong, not for opinions or summaries.

### More integrations

- **A first sale by an outside provider,** with Kiba or StellarMind ([#57](https://github.com/emanuelbenavile/quarkpay/issues/57)). It is the test that matters most.
- **StellarMind selling by block,** in a fork that Ayush asked to see.

### Useful outside Stellar

A developer should not need to know Stellar to buy or sell with QuarkPay. None of this is built yet:

| Step | Who it is for | What changes for them |
|---|---|---|
| **MCP server** | Anyone with an AI agent that supports MCP | The agent gets a tool to buy answers, with a spending cap. No code to write |
| **x402** ([#22](https://github.com/emanuelbenavile/quarkpay/issues/22)) | Apps and agents that already pay with x402, on networks such as Base and Solana | They find the price and the terms in the 402 response they already know. The payment by block is still QuarkPay's |
| **USDC from other networks** | Buyers with no money on Stellar | They bring their USDC with [Circle's CCTP, which is live on Stellar](https://stellar.org/blog/foundation-news/circle-cctp-is-live-on-stellar), and the contract on Stellar settles the purchase |
| **The contract on other networks** | Providers who want to be paid where they already are | The method uses only hashes and signatures, so it is not tied to one network. Each one needs its own contract and its own tests. We would start only if providers ask for it |

Already today, the [local endpoint](#use-it-from-your-app) speaks the OpenAI format, and a MetaMask or Phantom wallet can sign in to the console and get a Stellar wallet.

### More testing

- **More people from outside the team,** buying from their own apps and agents.
- **Real wallets and Google accounts.** Several were tested only with simulated extensions.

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
    loop each question, on the same deposit
        B->>P: question, signed with the session key
        loop each block, while the buyer wants more
            P-->>B: block i, locked with key i
            B->>P: voucher "i blocks", signed off chain
            P-->>B: key i, so the block opens
        end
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
- **One channel takes several questions.** If the first answer uses blocks 1 to 8, the next one starts at block 9. Each question is signed with the channel's session key, over its number, its first block, its longest answer and a hash of its text, under a tag that no voucher uses.
- **The provider sends one block at a time.** The next one leaves when the last one is paid. If you stop an answer and ask something else, you first pay for the block that was already on its way, and it opens. Nothing after it was numbered or sent.
- **The wallet signs twice per channel:** to open and to recover. A session key made for that channel signs the questions and the vouchers.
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

A Cloudflare Worker that quotes a price, runs an open model and sells its answer block by block. To check the one that is live:

```sh
WORKER_URL=https://quarkpay.emanuel-benavides.workers.dev npm run testnet:worker
```

It buys two real answers, one from each model. In one the buyer pays one block and leaves: the provider must stop after the next block, refuse a new question until that block is paid, and collect with nobody calling the server again. In the other the buyer pays every block, checks each key against the one before it, and tries a changed quote, a second channel for the same quote, a voucher from another channel and a block that is not written yet. At the end the provider's balance must have grown by exactly the blocks that were opened.

| Request | Body | Answer |
|---|---|---|
| `GET /provider` | | The contract, the provider's address, and the models and services with their prices |
| `GET /channels` | | What the network recorded in the last days: channels opened, claims and recoveries, each with its transaction |
| `POST /quotes` | `model`, `max_blocks`, optional `seconds` | A `quote` and its `anchor`. Open the channel with exactly those terms |
| `POST /answers/:anchor` | `quote`, `channel`, `number`, `first_block`, `max_blocks`, `messages`, `signature`, optional `temperature` | One JSON object per line, each block when the one before it is paid: `{"block":9,"sealed":"..."}`, and at the end `{"end":{"blocks":2}}`. The same question again returns the same blocks. A new one gets a 409 with `unpaid` if the last block is not paid |
| `GET` and `POST /services`, `PUT` and `DELETE /services/:id` | The service, with a session of the console | The services you sell. `POST /services/:id/test` tries one, and `POST /services/:id/publish` puts it on sale |
| `POST /answers/:anchor/vouchers` | `blocks`, `signature`, optional `last` | The `key` of that block, which also gives the earlier ones. With `last`, the answer stops there. A 409 means that the voucher was not kept: there is no time left to collect it, so that block is not read or paid |

- **The server reads the channel from the contract before running the model:** token, price, anchor, number of blocks, provider and deadline.
- **No quote is stored.** The last key is an HMAC of the quote, so a changed quote leads to another anchor.
- **Each block is locked with AES-GCM.** Its key goes through HKDF first, because a plain SHA-256 of it is the previous key, which the buyer already has.
- **One question at a time per channel,** up to 20 blocks per answer and 100 per channel. A new question closes the one before it.
- **One claim for several answers.** The server collects after two quiet minutes, or earlier if the deadline is close. A channel that was collected can go on, and the next claim pays only the new blocks. If Stellar does not answer, it tries again every 5 seconds.
- **Claims go through a queue,** because Stellar numbers the transactions of an account and two sent at once would take the same number.
- **No key without a turn to collect.** Before giving a key, the server reserves the time of its claim, and it does so only if every reserved claim still fits before its own deadline. If not, it answers 409, keeps no voucher and gives no key. Each claim reserves 10 seconds (40 in a row on testnet took 5.0 in the median and 6.1 at most) and 20 more stay free before each deadline, for one claim that has to be sent again. The claim with the closest deadline goes first. When several are in line they start up to 30 seconds early and go one right after the other, and with the same deadline one that fails lets the rest go before it. Turns survive a restart.
- **The queue has a limit:** one account collects at most 6 channels a minute, so about 88 channels with the same 15 minute deadline. Past it the server stops quoting for that deadline (503).
- **Questions and unlocked text are not stored,** only the number and the hash of the last question. The locked blocks are deleted at the deadline.
- **Each visitor has a limit:** 10 questions and 300 requests a minute. Past it the server answers 429, and the page says to wait.
- **When the free quota of the models runs out, the server stops quoting** (503) until 00:00 UTC, so nobody deposits for an answer that cannot be written. The page says so and never shows a prepared answer.

| Variable | Used for |
|---|---|
| `PROVIDER_SECRET` | The provider's secret key. `server:account` writes it to `server/.dev.vars`, which git ignores |
| `QUOTE_SECRET` | Secret behind the quotes. `server:account` writes it too. Whoever has it can open any answer |
| `HIDDEN_SERVICES` | Optional. Ids of published services to take off sale, separated by commas |
| `LOCAL_APIS` | Optional, only for your machine. With `yes`, a service can be on `http://localhost` |
| `WORKER_URL` | Optional. Server that `testnet:worker`, `testnet:services` and `testnet:reuse` check. Default: `http://localhost:8787`. `testnet:cut` uses the live one by default |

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

Needs [Node.js](https://nodejs.org) 22.19+. No keys to set up: it creates its own accounts and buys test USDC.

```sh
npm install
npm test                    # protocol, server, buyer and local endpoint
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
npm run testnet:services  # optional: buys each service, then publishes and sells an API
npm run testnet:reuse     # optional: five questions on one channel, against five channels
npm run testnet:cut       # optional: an app that loses the connection and asks again
```

To deploy your own copy to Cloudflare Workers, after those steps:

```sh
npx wrangler deploy -c server/wrangler.jsonc --secrets-file server/.dev.vars
```

The secrets are uploaded to Cloudflare and never enter the repository. Later deploys do not need `--secrets-file`. The website and the server share one address, so there is nothing else to set up.

</details>

## What it does not guarantee

- **Quality.** The contract proves that the key is right, not that the text is. A provider can encrypt garbage or a wrong answer. The buyer finds out when the block opens and stops there, so with one voucher per block the loss is one block. Checking the answer is the [second layer](#roadmap).
- **The result of a call.** An image or a translation is one block, so a bad one is paid in full. What you never pay for is a call that fails.
- **Outside services go through QuarkPay.** Its server calls the seller's API, locks the answer and collects for them. The seller trusts it to do that, and the buyer trusts it to pass on what the seller sent.
- **The provider's compute.** The model writes the whole answer, and a buyer can stop signing at any block. The buyer cannot read the rest, but the provider already spent the compute.
- **The size of a block.** A block has up to 100 tokens and costs the same if it is shorter, as the last one usually is. The buyer cannot check the count before paying.
- **A provider that never collects.** Keys are given before the claim. If the server or Stellar is down until the deadline, or claims take much longer than the time reserved for them, the buyer keeps the answer and recovers the money.
- **Late claims.** A claim sent close to the deadline can fail after its key is already visible. Providers must simulate first and leave time to spare.
- **A payment for every deposit.** The turn is reserved with the first voucher, not with the deposit. If many channels end at the same time, a buyer can deposit and then get a 409. That block is not read or paid, and the money comes back at the deadline.
- **Reused anchors.** The contract does not reject an anchor used before. A provider must serve only one channel per anchor, because keys published in one open the other.
- **Unknown tokens.** The buyer chooses the token. Providers must check the token, price and deadline on chain before serving. Tokens that charge a fee on transfer are not supported.

## Prior work

The idea of trading a key for a payment is not new. This project is a combination of known pieces, applied to AI answers and API calls sold on Stellar:

- [PayWord and MicroMint](https://people.csail.mit.edu/rivest/pubs/RS96a.pdf): the hash chain
- [FairSwap and FairStream](https://arxiv.org/pdf/2102.04685), [FairRelay](https://arxiv.org/html/2405.02973v1), [Fair Data Exchange](https://arxiv.org/pdf/2506.14944): fair exchange of data for payment
- [A402](https://arxiv.org/abs/2603.01179): atomic exchange for agent payments

It borrows cumulative vouchers from MPP payment channels, but it is **not** a standard MPP channel.

All the code in this repository was written during Stellar Hacks: Full Orbit, in December 2026.

## License

[Apache 2.0](LICENSE)
