import { randomInt } from "node:crypto";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789";
const config = path.resolve("dist/server/wrangler.json");
const passwordFile = path.resolve(".wrangler/production-password");

if (!existsSync(config)) throw new Error("Build output is missing. Run npm run build first.");

let password = existsSync(passwordFile) ? readFileSync(passwordFile, "utf8").trim() : "";
if (!/^[A-Za-z0-9]{8}$/.test(password)) {
  do {
    password = Array.from({ length: 8 }, () => alphabet[randomInt(alphabet.length)]).join("");
  } while (!/[A-Za-z]/.test(password) || !/\d/.test(password));
  mkdirSync(path.dirname(passwordFile), { recursive: true });
  writeFileSync(passwordFile, password + "\n", { encoding: "utf8", mode: 0o600 });
  console.log(`Generated production password and saved it locally: ${passwordFile}`);
} else {
  console.log(`Reusing production password from: ${passwordFile}`);
}

const wrangler = path.resolve("node_modules/wrangler/bin/wrangler.js");
const result = spawnSync(process.execPath, [wrangler, "secret", "put", "P", "--config", config], {
  input: password + "\n",
  stdio: ["pipe", "inherit", "inherit"]
});
if (result.error) throw result.error;
if (result.status !== 0) process.exit(result.status ?? 1);

console.log("Production admin password was written to Cloudflare Secret P.");
