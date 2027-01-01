import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import path from "node:path";

const ip = process.argv[2] || "127.0.0.1";
const port = Number(process.env.RP_HTTP_PORT || "12067");
if (!/^(?:\d{1,3}\.){3}\d{1,3}$/.test(ip) || !Number.isInteger(port) || port < 1 || port > 65535) {
  throw new Error("Invalid local IP or port.");
}

const args = [
  "dev", "--config", "dist/server/wrangler.json",
  "--ip", ip, "--port", String(port),
  "--persist-to", path.resolve(".wrangler/state"),
  "--show-interactive-dev-session=false",
  "--var", "P:master-users"
];
for (const file of [".env", ".dev.vars"]) {
  if (existsSync(file)) args.push("--env-file", file);
}
const wrangler = spawn(process.execPath, ["node_modules/wrangler/bin/wrangler.js", ...args], { stdio: "inherit" });
wrangler.on("exit", (code) => { process.exitCode = code ?? 0; });
wrangler.on("error", (error) => { console.error(error.message); process.exitCode = 1; });
