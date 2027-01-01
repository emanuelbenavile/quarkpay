import { type Delivery, type Input, isText } from "../protocol/request.ts";
import type { Service } from "../web/src/catalog.ts";
import { ChatError } from "./chat.ts";

/** What the app sends to a service, or the reason why it is refused before paying. */
export function readCall(body: unknown, { id, fields }: Pick<Service, "id" | "fields">): Input {
  const wrong = (message: string) => new ChatError(400, "invalid_request", message);
  if (typeof body !== "object" || body === null || Array.isArray(body)) throw wrong("The body has to be a JSON object with the fields of the service");
  const given = body as Record<string, unknown>;
  const names = fields.map(({ name }) => name);
  const extra = Object.keys(given).find((name) => !names.includes(name));
  if (extra !== undefined) throw wrong(`${id} does not take "${extra}". Its fields are: ${names.join(", ")}`);
  return Object.fromEntries(fields.map(({ name, max, options }) => {
    const value = Object.hasOwn(given, name) ? given[name] : undefined;
    if (typeof value !== "string" || !value.trim()) throw wrong(`"${name}" is missing, or it is not text`);
    if (value.length > max) throw wrong(`"${name}" can have up to ${max} characters`);
    if (options && !options.includes(value)) throw wrong(`"${name}" has to be one of: ${options.join(", ")}`);
    return [name, value];
  }));
}

/** The delivery as the app would have got it from the service itself. */
export const bytesOf = ({ type, body }: Delivery): Buffer => Buffer.from(body, isText(type) ? "utf8" : "base64");

/** What `GET /services` says of each one. */
export const listed = ({ id, name, kind, about, fields, price_per_block, by }: Service) => ({
  id, name, kind, about, sold_by: by ?? "quarkpay", price: Number(price_per_block) / 1e7,
  call: `POST /call/${id}`,
  example: Object.fromEntries(fields.map((field) => [field.name, field.example])),
  fields: fields.map(({ name, max, options }) => ({ name, max, ...(options && { options }) })),
});
