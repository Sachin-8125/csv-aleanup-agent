"use strict";

const test = require("node:test");
const assert = require("node:assert");
const app = require("../server.js");

const CSV = "Name,Email\n ana ,A@X.COM\n ana ,A@X.COM\n";
let server, base;
test.before(
  () =>
    new Promise((r) => {
      server = app.listen(0, () => {
        base = "http://127.0.0.1:" + server.address().port;
        r();
      });
    }),
);
test.after(() => server.close());
const form = (extra = {}) => {
  const f = new FormData();
  f.append("file", new Blob([CSV]), "t.csv");
  for (const [k, v] of Object.entries(extra)) f.append(k, v);
  return f;
};

test("healthz", async () =>
  assert.strictEqual((await fetch(base + "/healthz")).status, 200));
test("plan returns steps and preview", async () => {
  const j = await (
    await fetch(base + "/api/plan", { method: "POST", body: form() })
  ).json();
  assert.ok(j.steps.length > 0);
  assert.strictEqual(j.file.rows, 2);
});
test("apply returns cleaned csv and dedupes", async () => {
  const j = await (
    await fetch(base + "/api/apply", { method: "POST", body: form() })
  ).json();
  assert.strictEqual(j.summary.rowsKept, 1);
  assert.match(j.cleaned, /Ana,a@x\.com/);
});
test("missing file gives a stable error code", async () => {
  const r = await fetch(base + "/api/plan", {
    method: "POST",
    body: new FormData(),
  });
  assert.strictEqual(r.status, 400);
  assert.strictEqual((await r.json()).error, "file_missing");
});
