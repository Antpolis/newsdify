import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  buildPaginationMeta,
  DEFAULT_PAGE,
  DEFAULT_PER_PAGE,
  MAX_PER_PAGE,
  parsePaginationQuery
} from "../src/ulti/pagination.ulti.ts";

describe("pagination.ulti", () => {
  it("uses defaults when query params are missing", () => {
    assert.deepEqual(parsePaginationQuery({}), {
      page: DEFAULT_PAGE,
      perPage: DEFAULT_PER_PAGE,
      offset: 0
    });
  });

  it("parses valid numeric and string query params", () => {
    assert.deepEqual(parsePaginationQuery({ page: "3", perPage: "50" }), {
      page: 3,
      perPage: 50,
      offset: 100
    });
    assert.deepEqual(parsePaginationQuery({ page: 2, perPage: 10 }), {
      page: 2,
      perPage: 10,
      offset: 10
    });
  });

  it("clamps perPage to MAX_PER_PAGE (100)", () => {
    assert.deepEqual(parsePaginationQuery({ page: "1", perPage: "250" }), {
      page: 1,
      perPage: MAX_PER_PAGE,
      offset: 0
    });
  });

  it("falls back to defaults for invalid, zero, negative, or NaN values", () => {
    assert.deepEqual(parsePaginationQuery({ page: "0", perPage: "0" }), {
      page: DEFAULT_PAGE,
      perPage: DEFAULT_PER_PAGE,
      offset: 0
    });
    assert.deepEqual(parsePaginationQuery({ page: "-5", perPage: "-10" }), {
      page: DEFAULT_PAGE,
      perPage: DEFAULT_PER_PAGE,
      offset: 0
    });
    assert.deepEqual(parsePaginationQuery({ page: "abc", perPage: "NaN" }), {
      page: DEFAULT_PAGE,
      perPage: DEFAULT_PER_PAGE,
      offset: 0
    });
    assert.deepEqual(parsePaginationQuery({ page: Number.NaN, perPage: Number.POSITIVE_INFINITY }), {
      page: DEFAULT_PAGE,
      perPage: DEFAULT_PER_PAGE,
      offset: 0
    });
  });

  it("builds pagination meta with totalPages >= 1", () => {
    assert.deepEqual(buildPaginationMeta(1, 25, 0), {
      page: 1,
      perPage: 25,
      total: 0,
      totalPages: 1
    });
    assert.deepEqual(buildPaginationMeta(2, 25, 51), {
      page: 2,
      perPage: 25,
      total: 51,
      totalPages: 3
    });
    assert.deepEqual(buildPaginationMeta(1, 25, 25), {
      page: 1,
      perPage: 25,
      total: 25,
      totalPages: 1
    });
  });
});
