"use strict";

const fs = require("fs");
const path = require("path");
const E = require("../public/engine.js");

const args = process.argv.slice(2);
if (!args.length || args.includes("--help")) {
  console.log(
    "Usage: csv-clean <file.csv> [--out dir] [--skip stepId,stepId] [--no-dedupe] [--plan]\n  --plan   print the proposed steps and exit without writing files",
  );
  process.exit(args.length ? 0 : 2);
}
const opt = (k) => {
  const i = args.indexOf(k);
  return i > -1 ? args[i + 1] : undefined;
};
const file = args[0];
if (!fs.existsSync(file)) {
  console.error(`error: ${file} not found`);
  process.exit(2);
}

const { text } = E.decode(fs.readFileSync(file));
const all = E.parse(text, E.sniff(text));
if (all.length < 2) {
  console.error("error: need a header row and at least one data row");
  process.exit(2);
}
const H = all[0].map(E.space),
  rows = all.slice(1),
  steps = E.plan(H, rows);
const skip = new Set((opt("--skip") || "").split(",").filter(Boolean));
steps.forEach((s) => {
  if (skip.has(s.id)) s.on = false;
});

if (args.includes("--plan")) {
  for (const s of steps)
    console.log(
      `${s.id.padEnd(12)} ${s.on ? "on " : "off"}  ${H[s.c]}: ${E.LABEL[s.op]} (${s.cnt} cells)`,
    );
  process.exit(0);
}
const R = E.run({
  H,
  rows,
  steps,
  dedupe: { on: !args.includes("--no-dedupe") },
});
const out = opt("--out") || path.dirname(file),
  base = path.basename(file).replace(/\.[^.]+$/, "");
fs.mkdirSync(out, { recursive: true });
const w = (suffix, data) =>
  fs.writeFileSync(path.join(out, base + suffix), data);
w("-clean.csv", E.csv([H, ...R.out], true));
if (R.rej.length)
  w(
    "-rejected.csv",
    E.csv(
      [
        ["record", "reason", ...H.map((_, i) => "original_" + (i + 1))],
        ...R.rej,
      ],
      true,
    ),
  );
if (R.audit.length)
  w(
    "-audit.csv",
    E.csv([["record", "column", "step", "before", "after"], ...R.audit], true),
  );
console.log(
  `${R.out.length} rows kept, ${R.cells} cells changed, ${R.rej.length} rows set aside -> ${out}`,
);
