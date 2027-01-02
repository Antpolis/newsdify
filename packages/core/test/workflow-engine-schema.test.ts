import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, it } from "node:test";
import { getTableConfig } from "drizzle-orm/pg-core";
import {
  WorkflowDefinitionsSchema,
  WorkflowRunsSchema,
  WorkflowRunStepsSchema,
  schema
} from "../src/db/schema/index.ts";

const CORE_DIR = resolve(import.meta.dirname, "..");

describe("SPEC-014 workflow engine Drizzle schemas", () => {
  it("exports all 3 PascalCase *Schema tables from db/schema/index.ts", () => {
    assert.equal(schema.WorkflowDefinitionsSchema, WorkflowDefinitionsSchema);
    assert.equal(schema.WorkflowRunsSchema, WorkflowRunsSchema);
    assert.equal(schema.WorkflowRunStepsSchema, WorkflowRunStepsSchema);
  });

  it("defines expected table names, unique constraints, and indexes", () => {
    const definitions = getTableConfig(WorkflowDefinitionsSchema);
    assert.equal(definitions.name, "workflow_definitions");
    const slugCol = definitions.columns.find((c) => c.name === "slug");
    assert.equal(slugCol?.isUnique, true);
    assert.equal(slugCol?.uniqueName, "uq_workflow_definitions_slug");
    assert.ok(definitions.indexes.some((i) => i.config.name === "idx_workflow_definitions_enabled"));

    const runs = getTableConfig(WorkflowRunsSchema);
    assert.equal(runs.name, "workflow_runs");
    const dedupeCol = runs.columns.find((c) => c.name === "dedupe_key");
    assert.equal(dedupeCol?.isUnique, true);
    assert.equal(dedupeCol?.uniqueName, "uq_workflow_runs_dedupe_key");
    assert.ok(runs.indexes.some((i) => i.config.name === "idx_workflow_runs_status_updated"));
    assert.ok(runs.indexes.some((i) => i.config.name === "idx_workflow_runs_assigned"));

    const steps = getTableConfig(WorkflowRunStepsSchema);
    assert.equal(steps.name, "workflow_run_steps");
    assert.ok(steps.indexes.some((i) => i.config.name === "idx_workflow_run_steps_run_started"));
  });

  it("has zero SQL ENUMs and zero SQL DEFAULT values in schema columns", () => {
    for (const table of [WorkflowDefinitionsSchema, WorkflowRunsSchema, WorkflowRunStepsSchema]) {
      const config = getTableConfig(table);
      for (const col of config.columns) {
        assert.equal(col.hasDefault, false, `Column ${config.name}.${col.name} must not have a SQL DEFAULT`);
      }
    }
  });
});

describe("SPEC-014 migration 0005_workflow_engine.sql", () => {
  it("is registered in drizzle/meta/_journal.json", () => {
    const journal = JSON.parse(readFileSync(resolve(CORE_DIR, "drizzle/meta/_journal.json"), "utf8"));
    const entry = journal.entries.find((e: { tag: string }) => e.tag === "0005_workflow_engine");
    assert.ok(entry, "Expected 0005_workflow_engine entry in _journal.json");
    assert.equal(entry.idx, 5);
  });

  it("uses idempotent DDL with zero ENUMs and zero DEFAULTs", () => {
    const sql = readFileSync(resolve(CORE_DIR, "drizzle/0005_workflow_engine.sql"), "utf8");
    assert.doesNotMatch(sql, /\bCREATE\s+TYPE\b/i);
    assert.doesNotMatch(sql, /\bENUM\b/i);
    assert.doesNotMatch(sql, /\bDEFAULT\b/i);
    assert.match(sql, /CREATE TABLE IF NOT EXISTS "workflow_definitions"/);
    assert.match(sql, /CREATE TABLE IF NOT EXISTS "workflow_runs"/);
    assert.match(sql, /CREATE TABLE IF NOT EXISTS "workflow_run_steps"/);
    assert.match(sql, /CONSTRAINT "uq_workflow_definitions_slug" UNIQUE\("slug"\)/);
    assert.match(sql, /CONSTRAINT "uq_workflow_runs_dedupe_key" UNIQUE\("dedupe_key"\)/);
    assert.match(sql, /CREATE INDEX IF NOT EXISTS "idx_workflow_definitions_enabled"/);
    assert.match(sql, /CREATE INDEX IF NOT EXISTS "idx_workflow_runs_status_updated"/);
    assert.match(sql, /CREATE INDEX IF NOT EXISTS "idx_workflow_runs_assigned"/);
    assert.match(sql, /CREATE INDEX IF NOT EXISTS "idx_workflow_run_steps_run_started"/);
  });
});
