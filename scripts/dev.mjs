#!/usr/bin/env node
import { spawn } from "node:child_process";

const extraArgs = process.argv.slice(2);
const hasSiteFlag = extraArgs.includes("--site");
const cliArgs = [
  "--filter",
  "@newsdify/cli",
  "exec",
  "tsx",
  "watch",
  "src/bin.ts",
  "dev",
  ...(hasSiteFlag ? [] : ["--site", "../../site"]),
  ...extraArgs
];

function runOnce(cmd, args) {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, { stdio: "inherit" });
    child.on("error", reject);
    child.on("exit", (code) => {
      if (code === 0) resolve();
      else reject(new Error(`Command failed (${code}): ${cmd} ${args.join(" ")}`));
    });
  });
}

// 1. Fast initial Vite build so dev works with zero pre-built dist/ folders
console.info("[dev] Running initial Vite build for sdk & core...");
await runOnce("pnpm", ["--filter", "@newsdify/sdk", "exec", "vite", "build"]);
await Promise.all([
  runOnce("pnpm", ["--filter", "@newsdify/core", "exec", "vite", "build"]),
  runOnce("pnpm", [
    "--filter",
    "@newsdify/core",
    "exec",
    "vite",
    "build",
    "--config",
    "vite.ui.config.ts"
  ])
]);

// 2. Start watchers + tsx watch dev server in parallel
const children = [
  spawn("pnpm", ["--filter", "@newsdify/sdk", "exec", "vite", "build", "--watch"], {
    stdio: "inherit"
  }),
  spawn("pnpm", ["--filter", "@newsdify/core", "exec", "vite", "build", "--watch"], {
    stdio: "inherit"
  }),
  spawn(
    "pnpm",
    [
      "--filter",
      "@newsdify/core",
      "exec",
      "vite",
      "build",
      "--config",
      "vite.ui.config.ts",
      "--watch"
    ],
    { stdio: "inherit" }
  ),
  spawn("pnpm", cliArgs, { stdio: "inherit" })
];

let shuttingDown = false;
function shutdown(signal) {
  if (shuttingDown) return;
  shuttingDown = true;
  for (const child of children) {
    if (!child.killed) {
      child.kill(signal);
    }
  }
  process.exit(0);
}

process.once("SIGINT", () => shutdown("SIGINT"));
process.once("SIGTERM", () => shutdown("SIGTERM"));

for (const child of children) {
  child.on("exit", (code) => {
    if (!shuttingDown && code !== 0 && code !== null) {
      shutdown("SIGTERM");
    }
  });
}
