# QuarkPay

**Pay AI per block of tokens. If the block never comes, neither does the payment.**

A Stellar contract where an AI provider can only collect for a block of an answer by publishing the key that opens that block. Payment and key travel in one transaction: both happen or neither does.

**The problem.** Paying an AI per use means someone goes first. Pay up front and the answer may never come; answer first and the payment may never come. A meter counts tokens, but it does not fix that.

**Who it is for.** Agents and apps that buy inference from providers they do not know, and providers that sell without asking for accounts or credit cards.

## Status

| Part | State |
|---|---|
| Contract: open, claim, recover | Done, tested on the compiled file |
| Testnet deployment | Done, and the code on chain has the same hash as the local build |
| Payments on testnet | **Not yet.** So far they only run in the tests |
| Provider server that encrypts a real model's answer | Not built |
| Web page to ask, pay, read and recover | Not built |

Nothing here is audited. Do not use it with real money.

## How to run

Needs [Rust](https://rustup.rs) 1.91+ with the `wasm32v1-none` target, and [Stellar CLI](https://developers.stellar.org/docs/tools/cli/install-cli) 30+. No keys, accounts or environment variables to build and test.

```sh
rustup target add wasm32v1-none
./scripts/check.sh
```

It builds the contract, runs the tests on the Rust code and again on the compiled file, and prints that file's hash.

```sh
./scripts/break-it.py   # needs Python 3; run check.sh first
```

This one removes or weakens the contract's checks one at a time, in temporary copies, and confirms that a test fails each time. Today it catches 26 of 26.

### Check the deployed contract

| | |
|---|---|
| Contract on testnet | [`CD777B3XHTAO7BJ5LYIZQAQO66T246622YCBIK535ZRTWN4URK2IAFLK`](https://stellar.expert/explorer/testnet/contract/CD777B3XHTAO7BJ5LYIZQAQO66T246622YCBIK535ZRTWN4URK2IAFLK) |
| SHA-256 of its code | `081741a900f499bf05a8350f4572520d45379a23708bf1005d275107c13b5c97` |

`check.sh` prints the hash of your own build. It matches with Rust 1.100.1 and Stellar CLI 30.1.0 on macOS (arm64). Other versions or systems can produce a different file from the same code.

To deploy your own copy, run `./scripts/deploy-testnet.sh`. It creates a test account the first time, deploys, and stops if the code on chain is not the file you built.

| Variable | Used for |
|---|---|
| `STELLAR` | Optional. Path to another Stellar CLI binary |
| `IDENTITY` | Optional. Stellar CLI identity that deploys. Default: `quarkpay-deployer` |

## How it works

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
    B->>P: question
    P-->>B: price and anchor
    B->>C: open: deposit the cap (3 blocks = 0.03 USDC)
    loop each block, while the buyer wants more
        P-->>B: block i, encrypted with key i
        B->>P: voucher "i blocks", signed off chain
        P->>C: claim(voucher, key i)
        Note over C: checks both, pays and publishes key i
        C-->>B: key i, so the block opens
    end
    B->>C: recover, after the deadline
    C-->>B: everything that was not claimed
```

- **The blockchain is the exchange itself.** Without it, someone has to be trusted to hold the money or the key.
- **The wallet signs twice:** to open and to recover. A session key made for that channel signs the vouchers.
- **Vouchers are cumulative.** The newest one replaces the earlier ones, and one claim can cover several blocks.

### Contract

| Function | Who signs | What it does |
|---|---|---|
| `open(terms)` | Buyer | Deposits `price_per_block × max_blocks` and returns the channel id |
| `claim(id, blocks, signature, key)` | Provider | Before the deadline, pays the new blocks and publishes the key |
| `recover(id)` | Buyer | From the deadline on, returns what was not claimed |
| `get(id)` | Nobody | Reads a channel |
| `voucher_message(id, blocks)` | Nobody | Returns the exact bytes a voucher signs |

A voucher signs 103 bytes: the tag `quarkpay/voucher/v1`, the network id, the contract address as XDR, the channel id (`u64`) and the block count (`u32`), both big endian. It is not valid on another network, contract or channel.

A channel has at most 1,000 blocks and lasts at most 7 days. Claiming all 1,000 blocks at once takes about 9.1 million CPU instructions in the local test environment.

## What it does not guarantee

- **Quality.** The contract proves that the key is right, not that the text is. A provider can encrypt garbage or a wrong answer. The buyer finds out when the block opens and stops there, so with one voucher per block the loss is one block.
- **The provider's last block.** A buyer can receive an encrypted block and never sign for it. The buyer cannot read it, but the provider already spent the compute.
- **Late claims.** A claim sent close to the deadline can fail after its key is already visible. Providers must simulate first and leave time to spare.
- **Reused anchors.** The contract does not reject an anchor used before. A provider must serve only one channel per anchor, because keys published in one open the other.
- **Unknown tokens.** The buyer chooses the token. Providers must check the token, price and deadline on chain before serving. Tokens that charge a fee on transfer are not supported.

## Prior work

The idea of trading a key for a payment is not new. This project is a combination of known pieces, applied to AI answers sold by blocks of tokens on Stellar:

- [PayWord and MicroMint](https://people.csail.mit.edu/rivest/pubs/RS96a.pdf): the hash chain
- [FairSwap and FairStream](https://arxiv.org/pdf/2102.04685), [FairRelay](https://arxiv.org/html/2405.02973v1), [Fair Data Exchange](https://arxiv.org/pdf/2506.14944): fair exchange of data for payment
- [A402](https://arxiv.org/abs/2603.01179): atomic exchange for agent payments

It borrows cumulative vouchers from MPP payment channels, but it is **not** a standard MPP channel. The start of the flow, a price sent before paying, is planned to follow x402.

All the code in this repository was written during Stellar Hacks: Full Orbit, in December 2026.

## License

[Apache 2.0](LICENSE)
