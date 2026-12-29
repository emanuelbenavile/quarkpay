import type { Provider } from "../web/src/data.ts";

export interface Message { role: "system" | "user" | "assistant"; content: string }

export interface Ask {
  model: string;
  messages: Message[];
  maxBlocks: number;
  temperature: number | undefined;
  stream: boolean;
}

/** An answer in the shape that OpenAI clients read as an error. */
export class ChatError extends Error {
  status: number;
  code: string;
  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

const bad = (message: string, code = "invalid_request") => new ChatError(400, code, message);

/** What the provider takes in one question. Past it, it would refuse after the deposit was made. */
const MAX_CHARACTERS = 8_000;
const MAX_BYTES = 18_000;

const ROLES: Record<string, Message["role"]> = {
  system: "system", developer: "system", user: "user", assistant: "assistant",
};

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const isEmpty = (value: unknown) =>
  value === undefined || value === null || value === false || (Array.isArray(value) && value.length === 0);

/** Text, or a list of parts that are all text. */
function textOf(content: unknown): string {
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) throw bad("Every message needs text in `content`");
  return content.map((part: unknown) => {
    if (!isObject(part) || part["type"] !== "text" || typeof part["text"] !== "string") {
      throw bad("Only text is supported in `content`");
    }
    return part["text"];
  }).join("\n");
}

function toMessage(value: unknown): Message {
  const role = isObject(value) && typeof value["role"] === "string" ? ROLES[value["role"]] : undefined;
  if (!isObject(value) || !role) throw bad("Messages can be from `system`, `developer`, `user` or `assistant`");
  if (!isEmpty(value["tool_calls"])) throw bad("Tools are not supported");
  const content = textOf(value["content"]);
  if (!content) throw bad("A message has no text");
  return { role, content };
}

/**
 * Reads a request to `/v1/chat/completions`. What would change the answer and
 * cannot be done is refused here, before any deposit. `only` answers every
 * request with that model.
 */
export function readAsk(body: unknown, provider: Pick<Provider, "models" | "max_blocks" | "tokens_per_block">, only?: string): Ask {
  if (!isObject(body)) throw bad("The body has to be a JSON object");

  for (const name of ["tools", "functions", "stop", "logprobs", "audio"]) {
    if (!isEmpty(body[name])) throw bad(`\`${name}\` is not supported`);
  }
  if ((body["n"] ?? 1) !== 1) throw bad("Only one answer per request is supported");
  const format = body["response_format"];
  if (!isEmpty(format) && !(isObject(format) && format["type"] === "text")) throw bad("Only text answers are supported");

  const model = only ?? body["model"];
  if (typeof model !== "string" || !provider.models.some(({ id }) => id === model)) {
    const names = provider.models.map(({ id }) => id).join(", ");
    throw new ChatError(404, "model_not_found", `There is no model "${String(model)}". This provider has: ${names}`);
  }

  if (!Array.isArray(body["messages"]) || body["messages"].length === 0) throw bad("`messages` is empty");
  const messages = body["messages"].map(toMessage);
  const characters = messages.reduce((total, { content }) => total + content.length, 0);
  if (characters > MAX_CHARACTERS || Buffer.byteLength(JSON.stringify(messages)) > MAX_BYTES) {
    throw bad(`The messages are too long: this provider takes up to ${MAX_CHARACTERS} characters`, "context_length_exceeded");
  }

  const temperature = body["temperature"] ?? undefined;
  if (temperature !== undefined && !(typeof temperature === "number" && temperature >= 0 && temperature <= 2)) {
    throw bad("`temperature` goes from 0 to 2");
  }

  const tokens = body["max_completion_tokens"] ?? body["max_tokens"] ?? undefined;
  if (tokens !== undefined && !(typeof tokens === "number" && Number.isInteger(tokens) && tokens > 0)) {
    throw bad("`max_tokens` has to be a whole number above 0");
  }
  const maxBlocks = Math.min(
    tokens === undefined ? provider.max_blocks : Math.ceil(tokens / provider.tokens_per_block),
    provider.max_blocks,
  );

  return { model, messages, maxBlocks, temperature, stream: body["stream"] === true };
}

/**
 * Why the answer ended. The provider does not say how many tokens the last block has.
 * With fewer letters than tokens fit in a block, it was not full: the model finished.
 */
export function finishReason(blocks: string[], maxBlocks: number, tokensPerBlock: number): "stop" | "length" {
  return blocks.length === maxBlocks && blocks.at(-1)!.length >= tokensPerBlock ? "length" : "stop";
}
