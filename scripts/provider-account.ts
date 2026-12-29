// Creates the provider's testnet account and the secret behind its quotes, and leaves
// both where `wrangler dev` reads them. That file is ignored by git.
import { randomBytes } from "node:crypto";
import { writeFile } from "node:fs/promises";
import { newParty, trustUsdc } from "./testnet.ts";

const provider = await newParty("provider");
await trustUsdc(provider);
const secrets = `PROVIDER_SECRET=${provider.keys.secret()}\nQUOTE_SECRET=${randomBytes(32).toString("hex")}\n`;
await writeFile(new URL("../server/.dev.vars", import.meta.url), secrets, {
  flag: "wx", // never replaces an account that already exists
  mode: 0o600,
});
console.log(`Provider ${provider.keys.publicKey()} is ready. Its secrets are in server/.dev.vars`);
