import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { validate as validateUuid, version as uuidVersion } from "uuid";
import { WorkflowDefinitionRepository } from "../src/repo/workflow-definition.repo.ts";
import { WorkflowRunStepRepository } from "../src/repo/workflow-run-step.repo.ts";
import { WorkflowRunRepository } from "../src/repo/workflow-run.repo.ts";

describe("WorkflowDefinitionRepository", () => {
  it("generates UUIDv7 IDs and defaults on create", async () => {
    let insertedValues: Record<string, unknown> | null = null;
    const mockDb = {
      insert: () => ({
        values(values: Record<string, unknown>) {
          insertedValues = values;
          return {
            returning: async () => [values]
          };
        }
      })
    };

    const repo = new WorkflowDefinitionRepository(mockDb as never);
    const created = await repo.create({
      slug: "imap-triage",
      name: "IMAP Triage",
      graph: { nodes: [], edges: [] }
    });

    assert.equal(validateUuid(created.id), true);
    assert.equal(uuidVersion(created.id), 7);
    assert.equal(created.version, 1);
    assert.equal(created.enabled, false);
    assert.equal(created.isTemplate, false);
    assert.equal(created.description, "");
    assert.equal(insertedValues?.slug, "imap-triage");
  });

  it("increments version atomically on updateById", async () => {
    let capturedSet: Record<string, unknown> | null = null;
    const existingRow = {
      id: "01900000-0000-7000-8000-000000000001",
      slug: "imap-triage",
      name: "IMAP Triage v2",
      description: "",
      isTemplate: false,
      enabled: true,
      version: 2,
      graph: { nodes: [], edges: [] },
      createdBy: null,
      createdAt: new Date("2027-01-01T00:00:00.000Z"),
      updatedAt: new Date("2027-01-01T01:00:00.000Z")
    };

    const mockDb = {
      update: () => ({
        set(values: Record<string, unknown>) {
          capturedSet = values;
          return {
            where: () => ({
              returning: async () => [existingRow]
            })
          };
        }
      })
    };

    const repo = new WorkflowDefinitionRepository(mockDb as never);
    const updated = await repo.updateById(existingRow.id, {
      name: "IMAP Triage v2",
      enabled: true
    });

    assert.ok(capturedSet);
    assert.ok("version" in (capturedSet as Record<string, unknown>));
    assert.equal(typeof (capturedSet as Record<string, unknown>).version, "object");
    assert.equal(updated?.version, 2);
    assert.equal(updated?.name, "IMAP Triage v2");
  });

  it("returns true/false from deleteById", async () => {
    const mockDbFound = {
      delete: () => ({
        where: () => ({
          returning: async () => [{ id: "def-1" }]
        })
      })
    };
    const mockDbMissing = {
      delete: () => ({
        where: () => ({
          returning: async () => []
        })
      })
    };

    assert.equal(await new WorkflowDefinitionRepository(mockDbFound as never).deleteById("def-1"), true);
    assert.equal(await new WorkflowDefinitionRepository(mockDbMissing as never).deleteById("def-2"), false);
  });
});

describe("WorkflowRunRepository", () => {
  it("enforces dedupe_key idempotency by returning existing run on conflict", async () => {
    const existingRow = {
      id: "01900000-0000-7000-8000-000000000010",
      definitionId: "01900000-0000-7000-8000-000000000001",
      definitionVersion: 1,
      graphSnapshot: { nodes: [], edges: [] },
      triggerSource: "imap",
      dedupeKey: "imap:uid:42",
      status: "pending",
      currentNodeId: null,
      context: {},
      contentId: null,
      assignedTo: null,
      stepCount: 0,
      lastError: null,
      createdAt: new Date("2027-01-01T00:00:00.000Z"),
      updatedAt: new Date("2027-01-01T00:00:00.000Z"),
      completedAt: null
    };

    const mockDb = {
      insert: () => ({
        values: () => ({
          onConflictDoNothing: () => ({
            returning: async () => []
          })
        })
      }),
      select: () => ({
        from: () => ({
          where: () => ({
            limit: async () => [existingRow]
          })
        })
      })
    };

    const repo = new WorkflowRunRepository(mockDb as never);
    const result = await repo.create({
      definitionId: existingRow.definitionId,
      definitionVersion: 1,
      graphSnapshot: { nodes: [], edges: [] },
      triggerSource: "imap",
      dedupeKey: "imap:uid:42"
    });

    assert.equal(result.id, existingRow.id);
    assert.equal(result.dedupeKey, "imap:uid:42");
  });

  it("claims the next pending run atomically", async () => {
    let capturedSet: Record<string, unknown> | null = null;
    const claimedRow = {
      id: "01900000-0000-7000-8000-000000000020",
      definitionId: "01900000-0000-7000-8000-000000000001",
      definitionVersion: 1,
      graphSnapshot: { nodes: [], edges: [] },
      triggerSource: "manual",
      dedupeKey: null,
      status: "running",
      currentNodeId: "start",
      context: {},
      contentId: null,
      assignedTo: null,
      stepCount: 0,
      lastError: null,
      createdAt: new Date("2027-01-01T00:00:00.000Z"),
      updatedAt: new Date("2027-01-01T00:01:00.000Z"),
      completedAt: null
    };

    const mockDb = {
      update: () => ({
        set(values: Record<string, unknown>) {
          capturedSet = values;
          return {
            where: () => ({
              returning: async () => [claimedRow]
            })
          };
        }
      })
    };

    const repo = new WorkflowRunRepository(mockDb as never);
    const claimed = await repo.claimNextPending();

    assert.equal((capturedSet as Record<string, unknown> | null)?.status, "running");
    assert.equal(claimed?.id, claimedRow.id);
    assert.equal(claimed?.status, "running");
  });

  it("updates run state fields", async () => {
    let capturedSet: Record<string, unknown> | null = null;
    const updatedRow = {
      id: "01900000-0000-7000-8000-000000000020",
      definitionId: "01900000-0000-7000-8000-000000000001",
      definitionVersion: 1,
      graphSnapshot: { nodes: [], edges: [] },
      triggerSource: "manual",
      dedupeKey: null,
      status: "completed",
      currentNodeId: "node_create",
      context: { ok: true },
      contentId: "01900000-0000-7000-8000-000000000099",
      assignedTo: null,
      stepCount: 4,
      lastError: null,
      createdAt: new Date("2027-01-01T00:00:00.000Z"),
      updatedAt: new Date("2027-01-01T00:05:00.000Z"),
      completedAt: new Date("2027-01-01T00:05:00.000Z")
    };

    const mockDb = {
      update: () => ({
        set(values: Record<string, unknown>) {
          capturedSet = values;
          return {
            where: () => ({
              returning: async () => [updatedRow]
            })
          };
        }
      })
    };

    const repo = new WorkflowRunRepository(mockDb as never);
    const result = await repo.updateState(updatedRow.id, {
      status: "completed",
      currentNodeId: "node_create",
      context: { ok: true },
      stepCount: 4,
      contentId: updatedRow.contentId,
      completedAt: updatedRow.completedAt
    });

    assert.equal((capturedSet as Record<string, unknown> | null)?.status, "completed");
    assert.equal((capturedSet as Record<string, unknown> | null)?.stepCount, 4);
    assert.equal(result?.status, "completed");
    assert.equal(result?.contentId, updatedRow.contentId);
  });
});

describe("WorkflowRunStepRepository", () => {
  it("creates steps with UUIDv7 IDs and supports completeStep/failStep", async () => {
    const mockDb = {
      insert: () => ({
        values(values: Record<string, unknown>) {
          return {
            returning: async () => [values]
          };
        }
      }),
      update: () => ({
        set(values: Record<string, unknown>) {
          return {
            where: () => ({
              returning: async () => [
                {
                  id: "01900000-0000-7000-8000-000000000030",
                  runId: "01900000-0000-7000-8000-000000000020",
                  nodeId: "node_ai",
                  nodeType: "ai",
                  status: values.status,
                  input: {},
                  output: values.output ?? {},
                  error: values.error ?? null,
                  actorId: null,
                  startedAt: new Date("2027-01-01T00:00:00.000Z"),
                  completedAt: values.completedAt ?? null
                }
              ]
            })
          };
        }
      })
    };

    const repo = new WorkflowRunStepRepository(mockDb as never);
    const step = await repo.create({
      runId: "01900000-0000-7000-8000-000000000020",
      nodeId: "node_ai",
      nodeType: "ai",
      input: { prompt: "Summarize" }
    });

    assert.equal(validateUuid(step.id), true);
    assert.equal(uuidVersion(step.id), 7);
    assert.equal(step.status, "running");

    const completed = await repo.completeStep(step.id, { summary: "Done" });
    assert.equal(completed?.status, "completed");
    assert.deepEqual(completed?.output, { summary: "Done" });
    assert.equal(completed?.error, null);

    const failed = await repo.failStep(step.id, "LLM timeout");
    assert.equal(failed?.status, "failed");
    assert.equal(failed?.error, "LLM timeout");
  });

  it("lists steps chronologically by runId", async () => {
    const step1 = {
      id: "01900000-0000-7000-8000-000000000031",
      runId: "01900000-0000-7000-8000-000000000020",
      nodeId: "node_input",
      nodeType: "input",
      status: "completed",
      input: {},
      output: {},
      error: null,
      actorId: null,
      startedAt: new Date("2027-01-01T00:00:00.000Z"),
      completedAt: new Date("2027-01-01T00:00:01.000Z")
    };
    const step2 = {
      ...step1,
      id: "01900000-0000-7000-8000-000000000032",
      nodeId: "node_ai",
      nodeType: "ai",
      startedAt: new Date("2027-01-01T00:00:02.000Z"),
      completedAt: new Date("2027-01-01T00:00:03.000Z")
    };

    const mockDb = {
      select: () => ({
        from: () => ({
          where: () => ({
            orderBy: async () => [step1, step2]
          })
        })
      })
    };

    const repo = new WorkflowRunStepRepository(mockDb as never);
    const steps = await repo.listByRunId(step1.runId);

    assert.equal(steps.length, 2);
    assert.equal(steps[0].nodeId, "node_input");
    assert.equal(steps[1].nodeId, "node_ai");
  });
});
