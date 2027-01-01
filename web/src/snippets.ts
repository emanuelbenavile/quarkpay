export const ENDPOINT = "http://localhost:4020/v1";

/** Where the program buys when nobody says another thing. */
const SERVER = "https://quarkpay.emanuel-benavides.workers.dev";

/** Each choice of the project ends up in the command that starts it. */
export const commandOf = ({ model, cap, id }: { model?: string; cap?: string; id?: string }) => `npx quarkpay ${[
  cap && `--cap ${cap}`, model && `--model ${model}`, id && `--project ${id}`, location.origin !== SERVER && `--server ${location.origin}`,
].filter(Boolean).join(" ")}`;

/** The command already says the model, so the address is the only change. */
export const agent = (model: string, command: string) => `Add QuarkPay to this project so it pays for AI per block.
1. Outside this project, run this and keep it running:
   ${command.replaceAll("\n", "\n   ")}
2. Show me the link that it prints to connect my project.
3. Find where this project creates its OpenAI client.
4. Change only baseURL to ${ENDPOINT}. Every answer comes from ${model}.
5. Send one short streaming request and show me what it cost.
This is Stellar testnet. Don't use real funds or keys.`;

export const javascript = (model: string) => `import OpenAI from "openai";

const client = new OpenAI({
  baseURL: "${ENDPOINT}",
  apiKey: "not-used",
});

const stream = await client.chat.completions.create({
  model: "${model}",
  messages: [{ role: "user", content: "What is a payment channel?" }],
  max_tokens: 300,
  stream: true,
});
for await (const part of stream) {
  process.stdout.write(part.choices[0]?.delta.content ?? "");
}`;

export const python = (model: string) => `from openai import OpenAI

client = OpenAI(
    base_url="${ENDPOINT}",
    api_key="not-used",
)

stream = client.chat.completions.create(
    model="${model}",
    messages=[{"role": "user", "content": "What is a payment channel?"}],
    max_tokens=300,
    stream=True,
)
for part in stream:
    print(part.choices[0].delta.content or "", end="", flush=True)`;

export const curl = (model: string) => `curl -N ${ENDPOINT}/chat/completions \\
  -H 'content-type: application/json' \\
  -d '{"model":"${model}","stream":true,
       "messages":[{"role":"user","content":"Hello"}]}'`;
