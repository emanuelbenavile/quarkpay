import { links } from "./data.ts";

export const PROXY = `git clone ${links.code}
cd quarkpay && npm install
npm run proxy -- --cap 0.5`;

export const CLIENT = `import OpenAI from "openai";

const client = new OpenAI({ baseURL: "http://localhost:4020/v1", apiKey: "not-used" });

const stream = await client.chat.completions.create({
  model: "granite-4-micro",
  messages: [{ role: "user", content: "What is a payment channel?" }],
  max_tokens: 300,
  stream: true,
});
for await (const part of stream) process.stdout.write(part.choices[0]?.delta.content ?? "");`;
