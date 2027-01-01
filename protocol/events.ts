/** One event of the contract. Amounts are strings, in units with 7 decimals. */
export interface ChannelEvent {
  type: "opened" | "key_revealed" | "recovered";
  /** The channel's id in hex. */
  channel: string;
  /** Unix time in seconds. */
  at: number;
  tx: string;
  /** What the network charged for the transaction, in stroops of XLM. Null until it is read. */
  fee: number | null;
  data: Record<string, string | number>;
}

export interface Synced {
  /** Unix time of the last ledger that was read. */
  as_of: number;
  events: ChannelEvent[];
  /** What each channel buys, by its id. Only the server knows it: the contract does not. */
  sold: Record<string, string>;
}
