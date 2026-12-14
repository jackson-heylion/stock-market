import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { spawn } from "node:child_process";
const installed = `${homedir()}/sdk/go1.26.11/bin/go`;
const go = process.env.GO_BINARY || (existsSync(installed) ? installed : "go");
const testing = process.argv[2] === "test";
const child = spawn(go, testing ? ["test", "./..."] : ["run", "./cmd/server"], {
  cwd: new URL("../backend/", import.meta.url),
  stdio: "inherit",
  env: process.env,
});
for (const signal of ["SIGINT", "SIGTERM"])
  process.on(signal, () => child.kill(signal));
child.on("exit", (code) => process.exit(code ?? 1));
