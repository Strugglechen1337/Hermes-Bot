import fs from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";
import os from "node:os";
import path from "node:path";
import type { ServerConfig } from "./config.js";
import { verifyHermesSession } from "./push.js";

/** Hermes and `bin/find-login` both read the service account token under this name. */
export const ONE_PASSWORD_TOKEN = "OP_SERVICE_ACCOUNT_TOKEN";

/** True when the bots can look into 1Password: the `op` program is there and a token is stored. */
export function onePasswordReady(
  home = process.env.HERMES_HOME?.trim() || path.join(os.homedir(), ".hermes"),
  dirs = [...(process.env.PATH || "").split(path.delimiter), path.join(os.homedir(), ".local/bin"), "/usr/local/bin", "/usr/bin"]
): boolean {
  if (!dirs.some((d) => d && fs.existsSync(path.join(d, "op")))) return false;
  try {
    return new RegExp(`^\\s*(?:export\\s+)?${ONE_PASSWORD_TOKEN}=["']?\\S{8,}`, "m").test(fs.readFileSync(path.join(home, ".env"), "utf8"));
  } catch {
    return false;
  }
}

export async function handleOnePasswordRoute(req: IncomingMessage, res: ServerResponse, config: ServerConfig): Promise<boolean> {
  const reading = (req.method || "GET").toUpperCase() === "GET";
  const allowed = reading && (await verifyHermesSession(req, config));
  res.writeHead(!reading ? 405 : allowed ? 200 : 401, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
  res.end(JSON.stringify(allowed ? { ready: onePasswordReady() } : { error: reading ? "unauthorized" : "method_not_allowed" }));
  return true;
}
