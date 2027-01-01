import { hash } from "@stellar/stellar-sdk";

export const KINDS = ["text", "image", "translation", "voice", "data"] as const;
export type Kind = (typeof KINDS)[number];

/** One thing that the buyer writes or chooses. */
export interface Field {
  name: string;
  label: string;
  /** A good value, to fill the form and to test the service. */
  example: string;
  /** Most characters. */
  max: number;
  /** The only values it takes. */
  options?: string[];
}

/** What a buyer sends to a service, by the name of each field. */
export type Input = Record<string, string>;

/**
 * Ties the signature to a request without having to keep it. It starts with its own name,
 * so a request to a service never passes as a question to a model.
 */
export function requestHash(service: string, input: Input): Uint8Array {
  const fields = Object.entries(input).sort(([a], [b]) => (a < b ? -1 : 1));
  return hash(new TextEncoder().encode(JSON.stringify(["quarkpay/request/v1", service, fields])));
}

/** What one call delivers. It travels locked, as the text of a block. */
export interface Delivery {
  /** Its content type. */
  type: string;
  /** Text as it is, and anything else in base64. */
  body: string;
}

export const isText = (type: string) => type.startsWith("text/") || type === "application/json";

export const writeDelivery = ({ type, body }: Delivery): string => JSON.stringify({ type, body });

/** Undefined if it is not something that `writeDelivery` wrote. */
export function readDelivery(text: string): Delivery | undefined {
  try {
    const { type, body } = JSON.parse(text) as Partial<Delivery>;
    return typeof type === "string" && typeof body === "string" ? { type, body } : undefined;
  } catch {
    return undefined;
  }
}
