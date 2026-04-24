// Smoke test — package compiles and exports are reachable.

import { test } from "node:test";
import assert from "node:assert/strict";
import { VERSION } from "../src/index.js";

test("package exposes a VERSION string", () => {
  assert.ok(typeof VERSION === "string");
  assert.ok(VERSION.length > 0);
});
