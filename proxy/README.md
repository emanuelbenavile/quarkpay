# quarkpay

Pay AI on delivery. This opens an endpoint in OpenAI's format on your machine. Your app gets plain text, and each block of the answer opens only when it is paid.

**Stellar testnet only.** It creates a test account with test money. Do not use real funds or keys.

```sh
npx quarkpay --cap 0.5
```

Then change the base URL and the model of your client:

```js
const client = new OpenAI({ baseURL: "http://localhost:4020/v1", apiKey: "not-used" });
// model: "granite-4-micro" or "llama-3.1-8b"
```

Your terminal shows every payment and a link to check it:

```
Block 1  signed 0.005 USDC  key checked
Block 2  signed 0.01 USDC  key checked
Answer complete. Spent 0.01 USDC, 0.01 USDC of 0.5 USDC in this run
See the payment: https://quarkpay.emanuel-benavides.workers.dev/console/payments/...
```

| Option | What it does |
|---|---|
| `--cap 0.5` | The most USDC this run can spend. Default: 1 |
| `--max-price 0.01` | The most USDC to pay per block |
| `--model <id>` | Answers every request with this model |
| `--port 4020` | Port on your machine |
| `--server <url>` | Another provider |
| `--project <id>` | Pays from an account of its own for a project of the [console](https://quarkpay.emanuel-benavides.workers.dev/console/api), and prints a link that connects them |

The key of the test account stays in `~/.quarkpay`, and only your user can read it. What you do not use of a deposit comes back when it expires, or the next time you start the program.

[Limits, protocol and code](https://github.com/emanuelbenavile/quarkpay)
