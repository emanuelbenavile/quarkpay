/** Most tokens a block can hold. The buyer pays the same for a shorter one. */
export const TOKENS_PER_BLOCK = 100;
/** Most blocks in one answer. */
export const MAX_BLOCKS = 20;
/** Most blocks in one channel, which can have several answers. */
export const MAX_CHANNEL_BLOCKS = 100;

export interface Message {
  role: "system" | "user" | "assistant";
  content: string;
}

interface Model {
  id: string;
  name: string;
  /** Its name in Workers AI. */
  run: string;
  price_per_block: bigint;
}

/** The only place with prices, in units of USDC with 7 decimals. They are for testnet. */
export const models: Model[] = [
  { id: "llama-3.1-8b", name: "Llama 3.1 8B", run: "@cf/meta/llama-3.1-8b-instruct-fp8-fast", price_per_block: 100_000n },
  { id: "granite-4-micro", name: "Granite 4.0 Micro", run: "@cf/ibm-granite/granite-4.0-h-micro", price_per_block: 50_000n },
];

/** What the model sends in each event. `completion_tokens` counts only that event. */
interface Chunk {
  choices?: { delta?: { content?: string | null } }[];
  usage?: { completion_tokens?: number };
}

/** Asks the model and cuts its answer in blocks while it is being written. */
export async function* answerInBlocks(
  ai: Ai,
  modelId: string,
  maxBlocks: number,
  messages: Message[],
  temperature: number,
): AsyncGenerator<string> {
  const model = models.find(({ id }) => id === modelId);
  if (!model) throw new Error(`unknown model ${modelId}`);
  const stream = await ai.run(model.run, {
    messages, temperature, max_tokens: maxBlocks * TOKENS_PER_BLOCK, stream: true,
  });

  if (!(stream instanceof ReadableStream)) throw new Error("the model did not stream");

  let text = "";
  let tokens = 0;
  let sold = 0;
  for await (const chunk of events(stream)) {
    const added = chunk.usage?.completion_tokens ?? 0;
    if (text && tokens + added > TOKENS_PER_BLOCK) {
      yield text;
      if (++sold === maxBlocks) return;
      text = "";
      tokens = 0;
    }
    text += chunk.choices?.[0]?.delta?.content ?? "";
    tokens += added;
  }
  if (text) yield text;
}

async function* events(stream: ReadableStream<Uint8Array>): AsyncGenerator<Chunk> {
  let pending = "";
  const decoder = new TextDecoder();
  for await (const bytes of stream) {
    pending += decoder.decode(bytes, { stream: true });
    const lines = pending.split("\n");
    pending = lines.pop() ?? "";
    for (const line of lines) {
      const data = line.startsWith("data:") ? line.slice(5).trim() : "";
      if (data && data !== "[DONE]") yield JSON.parse(data) as Chunk;
    }
  }
}
