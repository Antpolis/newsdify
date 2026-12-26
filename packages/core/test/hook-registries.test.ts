import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { EventHook } from "../src/hooks/event.hook.ts";
import { FilterHook } from "../src/hooks/filter.hook.ts";

describe("EventHook", () => {
  it("runs handlers registered for a namespace and isolates errors", async () => {
    const events = new EventHook();
    const seen: string[] = [];
    const errors: string[] = [];

    events.onError((err, sourceId, ns) => {
      errors.push(`${sourceId}:${ns}:${err.message}`);
    });

    events.register("content.created", (p: { id: string }) => {
      seen.push(`first:${p.id}`);
    });
    events.register(
      "content.created",
      () => {
        throw new Error("boom");
      },
      "bad-plugin"
    );
    events.register("content.created", (p: { id: string }) => {
      seen.push(`third:${p.id}`);
    });

    await events.emit("content.created", { id: "123" });

    assert.deepEqual(seen, ["first:123", "third:123"]);
    assert.deepEqual(errors, ["bad-plugin:content.created:boom"]);
  });

  it("clears handlers for a specific sourceId", async () => {
    const events = new EventHook();
    const seen: string[] = [];
    events.register("a", () => { seen.push("core"); }, "core");
    events.register("a", () => { seen.push("p1"); }, "p1");
    events.clear("p1");
    await events.emit("a", {});
    assert.deepEqual(seen, ["core"]);
  });
});

describe("FilterHook", () => {
  it("pipes output of each filter to the next input and isolates errors", async () => {
    const filters = new FilterHook();
    const errors: string[] = [];

    filters.onError((err, sourceId, ns) => {
      errors.push(`${sourceId}:${ns}:${err.message}`);
    });

    filters.register<number>("math.calc", (v) => v + 2);
    filters.register<number>(
      "math.calc",
      () => {
        throw new Error("skip me");
      },
      "bad-plugin"
    );
    filters.register<number>("math.calc", (v) => v * 10);

    const result = await filters.apply("math.calc", 3);
    assert.equal(result, 50);
    assert.deepEqual(errors, ["bad-plugin:math.calc:skip me"]);
  });
});
