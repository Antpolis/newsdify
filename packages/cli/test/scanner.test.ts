import test from "node:test";
import assert from "node:assert/strict";
import { scanPluginSource } from "../src/scanner.js";

test("scanner allows clean plugin code", () => {
  const findings = scanPluginSource(`
    import { definePlugin } from "@newsdify/sdk";
    export default definePlugin({ id: "clean", setup(ctx) { ctx.logger.info("ok"); } });
  `);
  assert.equal(findings.length, 0);
});

test("scanner flags forbidden APIs", () => {
  const findings = scanPluginSource(`
    import { exec } from "node:child_process";
    const key = process.env.NEWSDIFY_SECRET_DB;
    eval("1+1");
  `);
  const rules = findings.map((f) => f.rule);
  assert.ok(rules.includes("no-child-process"));
  assert.ok(rules.includes("no-process-env"));
  assert.ok(rules.includes("no-eval"));
});
