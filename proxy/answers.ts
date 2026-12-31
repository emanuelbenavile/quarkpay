import { createHash } from "node:crypto";
import { ChatError } from "./chat.ts";

/** How long an answer waits for an app whose connection was cut. Meanwhile nothing is paid. */
export const COMES_BACK_MS = 10_000;
/** How long an answer that ended can be asked for again. */
export const KEPT_MS = 120_000;

/**
 * An answer that is bought once, however many times it is asked for. Its text is kept, so an
 * app that lost the connection gets what was already paid and then the rest.
 */
export class Answer<Details> {
  readonly details: Details;
  readonly #parts: string[] = [];
  readonly #stop = new AbortController();
  #apps = 0;
  #ended = false;
  #error: unknown;
  #leaving: NodeJS.Timeout | undefined;
  #waiting: (() => void)[] = [];

  constructor(details: Details) {
    this.details = details;
  }

  get read(): boolean {
    return this.#apps > 0;
  }

  /** Aborts when no app wants the rest. */
  get left(): AbortSignal {
    return this.#stop.signal;
  }

  /** Waits until an app is there to get what is paid next, or until none will come back. */
  async wanted(): Promise<void> {
    while (!this.#apps && !this.left.aborted) await this.#change();
  }

  /** Takes the text as it is bought, whether an app is reading it or not. */
  async keep(text: AsyncIterable<string>): Promise<void> {
    try {
      for await (const part of text) {
        this.#parts.push(part);
        this.#wake();
      }
    } catch (error) {
      this.#error = error;
    }
    this.#ended = true;
    this.#wake();
  }

  /** The whole text from its start, for one app. `gone` aborts when its connection closes. */
  async *follow(gone: AbortSignal, comesBack: () => boolean): AsyncGenerator<string> {
    const wake = () => this.#wake();
    gone.addEventListener("abort", wake);
    this.#apps++;
    clearTimeout(this.#leaving);
    wake();
    try {
      for (let given = 0; !gone.aborted; ) {
        if (given < this.#parts.length) yield this.#parts[given++]!;
        else if (this.#error !== undefined) throw this.#error;
        else if (this.#ended) return;
        else await this.#change();
      }
    } finally {
      gone.removeEventListener("abort", wake);
      this.#apps--;
      if (!this.#apps && !this.#ended) {
        this.#leaving = setTimeout(() => {
          this.#stop.abort();
          wake();
        }, comesBack() ? COMES_BACK_MS : 0);
      }
    }
  }

  #change(): Promise<void> {
    return new Promise((resolve) => this.#waiting.push(resolve));
  }

  #wake(): void {
    for (const resolve of this.#waiting.splice(0)) resolve();
  }
}

interface Known<Details> { key: string | undefined; body: string; answer: Answer<Details> }

/** The answers of the last minutes, to tell a question that comes again from a new one. */
export class Answers<Details> {
  #known: Known<Details>[] = [];

  /**
   * The answer that this request already has. It is the one with the same `key`. OpenAI's
   * clients do not send one, but say when they repeat a request: then it is the last one with
   * the same body, first among those that nobody is reading.
   */
  find(body: string, key: string | undefined, repeated: boolean): Answer<Details> | undefined {
    const same = hashOf(body);
    if (key !== undefined) {
      const found = this.#known.find((one) => one.key === key);
      if (found && found.body !== same) {
        throw new ChatError(422, "idempotency_key_reused", "That Idempotency-Key was used with another request. Nothing was paid");
      }
      return found?.answer;
    }
    if (!repeated) return undefined;
    const alike = this.#known.filter((one) => one.key === undefined && one.body === same).map(({ answer }) => answer);
    return alike.findLast((answer) => !answer.read) ?? alike.at(-1);
  }

  /** Keeps an answer until some time after `bought` ends. It gives whether something was paid. */
  add(body: string, key: string | undefined, answer: Answer<Details>, bought: Promise<boolean>): void {
    const known = { key, body: hashOf(body), answer };
    const forget = () => { this.#known = this.#known.filter((one) => one !== known); };
    this.#known.push(known);
    // If nothing was paid, asking again has to be a new try.
    void bought.then((paid) => paid ? setTimeout(forget, KEPT_MS).unref() : forget());
  }
}

const hashOf = (body: string) => createHash("sha256").update(body).digest("hex");
