import type { Field, Kind } from "../../protocol/request.ts";
import type { Provider } from "./data.ts";

/** How the page calls each kind. */
export const KIND_NAMES: Record<Kind, string> = { text: "Text", image: "Images", translation: "Translation", voice: "Voice", data: "Web and data" };

export interface Model { id: string; name: string; price_per_block: string }

/** Sold by the call, and one call is one block. */
export interface Service extends Model {
  kind: Kind;
  about: string;
  fields: Field[];
  /** The contract that the channel pays, when somebody else sells it. */
  pay_to?: string;
  /** The domain that its seller proved to own. */
  by?: string;
}

type Catalog = Pick<Provider, "models" | "services">;

export const serviceOf = ({ services }: Catalog, id: string): Service | undefined => services.find((one) => one.id === id);

export const productOf = (catalog: Catalog, id: string): Model | undefined =>
  catalog.models.find((one) => one.id === id) ?? serviceOf(catalog, id);
