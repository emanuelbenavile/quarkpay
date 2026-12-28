// Creates the provider's testnet account and leaves its secret key where
// `wrangler dev` reads it. That file is ignored by git.
import { writeFile } from "node:fs/promises";
import { newParty, trustUsdc } from "./testnet.ts";

const provider = await newParty("provider");
await trustUsdc(provider);
await writeFile(new URL("../server/.dev.vars", import.meta.url), `PROVIDER_SECRET=${provider.keys.secret()}\n`, {
  flag: "wx", // never replaces an account that already exists
  mode: 0o600,
});
console.log(`Provider ${provider.keys.publicKey()} is ready. Its key is in server/.dev.vars`);
