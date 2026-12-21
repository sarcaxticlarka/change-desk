// Runs the API and the web dev server side by side; Ctrl+C stops both.
import { spawn } from "node:child_process";

const procs = [
  ["api", ["run", "dev", "-w", "apps/api"]],
  ["web", ["run", "dev", "-w", "apps/web"]],
].map(([name, args]) => {
  const p = spawn("npm", args, { stdio: ["ignore", "pipe", "pipe"], env: process.env });
  const tag = (s) => s.toString().split("\n").filter(Boolean).map((l) => `[${name}] ${l}`).join("\n");
  p.stdout.on("data", (d) => console.log(tag(d)));
  p.stderr.on("data", (d) => console.error(tag(d)));
  p.on("exit", (code) => {
    console.log(`[${name}] exited with ${code}`);
    procs.forEach((o) => o.kill());
    process.exit(code ?? 0);
  });
  return p;
});

process.on("SIGINT", () => procs.forEach((p) => p.kill("SIGINT")));
