import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { getTableName } from "drizzle-orm";
import {
  WorkflowApprovalsSchema,
  WorkflowAuditLogsSchema,
  WorkflowCommentsSchema,
  WorkflowNotificationsSchema,
  WorkflowReferencesSchema,
  schema
} from "../src/db/schema/index.ts";

const CORE_ROOT = path.resolve(import.meta.dirname, "..");
const MIGRATION_PATH = path.join(CORE_ROOT, "drizzle", "0003_editorial_workflow.sql");
const JOURNAL_PATH = path.join(CORE_ROOT, "drizzle", "meta", "_journal.json");

test("exports all 5 workflow Drizzle schemas from db/schema/index.ts", () => {
  assert.equal(getTableName(WorkflowAuditLogsSchema), "workflow_audit_logs");
  assert.equal(getTableName(WorkflowCommentsSchema), "workflow_comments");
  assert.equal(getTableName(WorkflowApprovalsSchema), "workflow_approvals");
  assert.equal(getTableName(WorkflowReferencesSchema), "workflow_references");
  assert.equal(getTableName(WorkflowNotificationsSchema), "workflow_notifications");

  assert.equal(schema.WorkflowAuditLogsSchema, WorkflowAuditLogsSchema);
  assert.equal(schema.WorkflowCommentsSchema, WorkflowCommentsSchema);
  assert.equal(schema.WorkflowApprovalsSchema, WorkflowApprovalsSchema);
  assert.equal(schema.WorkflowReferencesSchema, WorkflowReferencesSchema);
  assert.equal(schema.WorkflowNotificationsSchema, WorkflowNotificationsSchema);
});

test("0003_editorial_workflow.sql is registered in _journal.json", () => {
  const journal = JSON.parse(fs.readFileSync(JOURNAL_PATH, "utf8")) as {
    entries: Array<{ idx: number; tag: string }>;
  };
  const entry = journal.entries.find((e) => e.tag === "0003_editorial_workflow");
  assert.ok(entry, "Expected 0003_editorial_workflow entry in _journal.json");
  assert.equal(entry.idx, 3);
});

test("0003_editorial_workflow.sql has zero SQL ENUMs and zero SQL DEFAULT values", () => {
  const sql = fs.readFileSync(MIGRATION_PATH, "utf8");
  assert.doesNotMatch(sql, /\bENUM\b/i, "Migration must not contain SQL ENUM");
  assert.doesNotMatch(sql, /\bDEFAULT\b/i, "Migration must not contain SQL DEFAULT");
});

test("0003_editorial_workflow.sql defines required tables, constraints, and idempotent DDL", () => {
  const sql = fs.readFileSync(MIGRATION_PATH, "utf8");

  for (const table of [
    "workflow_audit_logs",
    "workflow_comments",
    "workflow_approvals",
    "workflow_references",
    "workflow_notifications"
  ]) {
    assert.match(sql, new RegExp(`CREATE TABLE IF NOT EXISTS "${table}"`));
  }

  // Unique constraint on workflow_approvals
  assert.match(
    sql,
    /CONSTRAINT "uq_workflow_approvals_content_cycle_approver" UNIQUE\("content_id","cycle_number","approver_id"\)/
  );

  // media_id FK ON DELETE set null on workflow_references
  assert.match(
    sql,
    /ALTER TABLE "workflow_references" ADD CONSTRAINT "workflow_references_media_id_media_id_fk" FOREIGN KEY \("media_id"\) REFERENCES "public"\."media"\("id"\) ON DELETE set null/
  );

  // Dispatch index on workflow_notifications
  assert.match(
    sql,
    /CREATE INDEX IF NOT EXISTS "idx_workflow_notifications_dispatch" ON "workflow_notifications" USING btree \("status","next_attempt_at" ASC\)/
  );
});
