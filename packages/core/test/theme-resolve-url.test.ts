import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { DEFAULT_PER_PAGE, parsePageParam } from "../src/theme/resolve-url.js";

describe("parsePageParam", () => {
  it("defaults to 1 when query or page is missing", () => {
    assert.equal(parsePageParam(undefined), 1);
    assert.equal(parsePageParam({}), 1);
    assert.equal(parsePageParam(new URLSearchParams()), 1);
  });

  it("parses valid positive integer page values", () => {
    assert.equal(parsePageParam({ page: "1" }), 1);
    assert.equal(parsePageParam({ page: "2" }), 2);
    assert.equal(parsePageParam({ page: " 12 " }), 12);
    assert.equal(parsePageParam({ page: ["3", "9"] }), 3);
    assert.equal(parsePageParam(new URLSearchParams("page=4")), 4);
  });

  it("clamps invalid, zero, negative, or non-numeric values to 1", () => {
    assert.equal(parsePageParam({ page: "0" }), 1);
    assert.equal(parsePageParam({ page: "-2" }), 1);
    assert.equal(parsePageParam({ page: "abc" }), 1);
    assert.equal(parsePageParam({ page: "2.5" }), 1);
    assert.equal(parsePageParam({ page: "2foo" }), 1);
    assert.equal(parsePageParam(new URLSearchParams("page=-5")), 1);
  });
});

describe("DEFAULT_PER_PAGE", () => {
  it("is 10 articles per page per SPEC-003", () => {
    assert.equal(DEFAULT_PER_PAGE, 10);
  });
});
