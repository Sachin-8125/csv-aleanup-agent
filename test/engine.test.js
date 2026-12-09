"use strict";

const test = require("node:test");
const assert = require("node:assert");
const E = require("../public/engine.js");

const CSV =
  'Name,Email,Signup date,Amount,City\n  ana  PEREZ ,Ana@Example.com,03/14/2021,"$1,200.50",Austin\nJOHN o\'brien,john@example.com ,2021-04-02,950,N/A\nMei Lin,MEI@EXAMPLE.COM,04/22/2021,"$75.00",  Seattle\nMei Lin,MEI@EXAMPLE.COM,04/22/2021,"$75.00",Seattle\nRahul Shah,rahul@example.com,12/30/2020,"(120.00)",Denver\nTom  Baker,tom@example.com,none,310,Boston\nbroken row,only,three\nSofia Rossi,sofia@example.com,1/5/2022,"€2,300.75",-\n';
function clean(opts = {}) {
  const all = E.parse(CSV, E.sniff(CSV));
  const H = all[0].map(E.space),
    rows = all.slice(1),
    steps = E.plan(H, rows);
  steps.forEach((s) => {
    if ((opts.off || []).includes(s.id)) s.on = false;
  });
  return {
    H,
    rows,
    R: E.run({ H, rows, steps, dedupe: { on: opts.dedupe !== false } }),
  };
}

test("cleans names, emails, dates, numbers and placeholders", () => {
  const { R } = clean();
  const first = R.out[0],
    john = R.out[1];
  assert.deepStrictEqual(first, [
    "Ana Perez",
    "ana@example.com",
    "2021-03-14",
    "1200.50",
    "Austin",
  ]);
  assert.strictEqual(john[0], "John O'Brien");
  assert.strictEqual(john[4], "");
  assert.ok(R.out.some((r) => r[3] === "-120.00"));
  assert.ok(R.out.some((r) => r[3] === "2300.75" && r[4] === ""));
});

test("sets aside duplicates and ragged rows with reasons, rows in = out + rejected", () => {
  const { rows, R } = clean();
  assert.strictEqual(R.out.length + R.rej.length, rows.length);
  assert.ok(R.rej.some((r) => r[1].startsWith("duplicate")));
  assert.ok(R.rej.some((r) => r[1].startsWith("wrong column count")));
});

test("audit has no entries for rows removed as duplicates", () => {
  const { R } = clean();
  const dupRec = R.rej.find((r) => r[1].startsWith("duplicate"))[0];
  assert.ok(!R.audit.some((a) => a[0] === dupRec));
});

test("turning a step off leaves those cells untouched", () => {
  const { H, R } = clean({ off: ["1email"] });
  assert.strictEqual(H[1], "Email");
  assert.strictEqual(R.out[0][1], "Ana@Example.com");
});

test("same input and plan gives identical output (idempotent)", () => {
  assert.deepStrictEqual(clean().R.out, clean().R.out);
});

test("export neutralizes spreadsheet formulas but keeps negative numbers", () => {
  assert.strictEqual(E.guard("=SUM(A1)"), "'=SUM(A1)");
  assert.strictEqual(E.guard("-120.00"), "-120.00");
  assert.strictEqual(E.guard("-cmd"), "'-cmd");
});

test("handles quotes, embedded newlines and BOM", () => {
  const { text } = E.decode(
    new TextEncoder().encode('\uFEFFa,b\n"x, y","line1\nline2"\n'),
  );
  assert.deepStrictEqual(E.parse(text, ","), [
    ["a", "b"],
    ["x, y", "line1\nline2"],
  ]);
});