import { Agent, setGlobalDispatcher } from "undici";

/**
 * From version 26 on, Node's `fetch` uses HTTP/2, and there a POST waits until the one before
 * it ends. An answer stays open until its blocks are paid, so the payment would wait for the
 * answer and the answer for the payment. With HTTP/1.1 each one has its own connection.
 */
setGlobalDispatcher(new Agent({ allowH2: false }));
