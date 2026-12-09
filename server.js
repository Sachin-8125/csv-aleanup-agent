"use strict";

const path = require("path");
const crypto = require("crypto");
const express = require("express");
const multer = require("multer");
const rateLimit = require("express-rate-limit");
const E = require("./public/engine.js");

const PORT = +process.env.PORT || 3000;
const MAX_BYTES = (+process.env.MAX_MB || 100) * 1024 * 1024;
const RATE = +process.env.RATE_PER_MIN || 20;

const app = express();
app.disable("x-powered-by");
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_BYTES, files: 1 },
});
const log = (o) =>
  console.log(JSON.stringify({ ts: new Date().toISOString(), ...o }));

// Request id + one structured line per request. Never logs file contents.
app.use((req, res, next) => {
  req.id = crypto.randomUUID();
  res.setHeader("X-Request-Id", req.id);
  res.setHeader("X-Content-Type-Options", "nosniff");
  const t = Date.now();
  res.on("finish", () =>
    log({
      id: req.id,
      method: req.method,
      path: req.path,
      status: res.statusCode,
      ms: Date.now() - t,
    }),
  );
  next();
});
app.use(
  "/api",
  rateLimit({
    windowMs: 60_000,
    limit: RATE,
    standardHeaders: true,
    legacyHeaders: false,
  }),
);

app.get("/healthz", (req, res) =>
  res.json({ ok: true, uptime: Math.round(process.uptime()) }),
);

class HttpError extends Error {
  constructor(status, code, message) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

function analyze(file) {
  if (!file)
    throw new HttpError(
      400,
      "file_missing",
      "Attach a CSV in the 'file' field.",
    );
  const { text, enc } = E.decode(new Uint8Array(file.buffer));
  const delim = E.sniff(text);
  const all = E.parse(text, delim);
  if (all.length < 2)
    throw new HttpError(
      422,
      "file_empty",
      "The file needs a header row and at least one data row.",
    );
  const H = all[0].map(E.space),
    rows = all.slice(1);
  const steps = E.plan(H, rows);
  const hash = crypto.createHash("sha256").update(file.buffer).digest("hex");
  return { H, rows, steps, enc, delim, hash };
}
const publicStep = (H) => (s) => ({
  id: s.id,
  column: H[s.c],
  op: s.op,
  label: E.LABEL[s.op],
  cells: s.cnt,
  on: s.on,
  hint: s.hint || undefined,
});

// Profile + proposed plan + a preview of changed rows. Stateless: nothing is stored.
app.post("/api/plan", upload.single("file"), (req, res) => {
  const a = analyze(req.file);
  const R = E.run({
    H: a.H,
    rows: a.rows,
    steps: a.steps,
    dedupe: { on: true },
  });
  res.json({
    file: {
      name: req.file.originalname,
      sha256: a.hash,
      rows: a.rows.length,
      columns: a.H,
      encoding: a.enc,
      delimiter: a.delim,
    },
    steps: a.steps.map(publicStep(a.H)),
    preview: {
      changedRows: R.changedRows,
      cells: R.cells,
      setAside: R.rej.length,
      sample: R.view,
    },
  });
});

// Apply the plan. Same file + same disabled steps always produces the same output (idempotent).
app.post("/api/apply", upload.single("file"), (req, res) => {
  const a = analyze(req.file);
  let disabled = [];
  try {
    disabled = JSON.parse(req.body.disabled || "[]");
  } catch {
    throw new HttpError(
      400,
      "bad_disabled",
      "'disabled' must be a JSON array of step ids.",
    );
  }
  if (!Array.isArray(disabled))
    throw new HttpError(
      400,
      "bad_disabled",
      "'disabled' must be a JSON array of step ids.",
    );
  const off = new Set(disabled.map(String));
  a.steps.forEach((s) => {
    if (off.has(s.id)) s.on = false;
  });
  const R = E.run({
    H: a.H,
    rows: a.rows,
    steps: a.steps,
    dedupe: { on: req.body.dedupe !== "false" },
  });
  log({
    id: req.id,
    event: "apply",
    rowsIn: a.rows.length,
    rowsOut: R.out.length,
    setAside: R.rej.length,
    cells: R.cells,
  });
  res.json({
    summary: {
      sourceSha256: a.hash,
      rowsIn: a.rows.length,
      rowsKept: R.out.length,
      setAside: R.rej.length,
      cellsChanged: R.cells,
    },
    cleaned: E.csv([a.H, ...R.out], true),
    rejected: E.csv(
      [
        ["record", "reason", ...a.H.map((_, i) => "original_" + (i + 1))],
        ...R.rej,
      ],
      true,
    ),
    audit: E.csv(
      [["record", "column", "step", "before", "after"], ...R.audit],
      true,
    ),
  });
});

app.use(express.static(path.join(__dirname, "public")));

app.use((err, req, res, _next) => {
  if (err instanceof multer.MulterError) {
    const tooBig = err.code === "LIMIT_FILE_SIZE";
    return res
      .status(tooBig ? 413 : 400)
      .json({
        error: tooBig ? "file_too_large" : "bad_upload",
        message: tooBig
          ? `Files are limited to ${MAX_BYTES / 1048576} MB.`
          : err.message,
      });
  }
  if (err instanceof HttpError)
    return res
      .status(err.status)
      .json({ error: err.code, message: err.message });
  log({ id: req.id, level: "error", message: err.message, stack: err.stack });
  res
    .status(500)
    .json({
      error: "internal",
      message:
        "Something went wrong. Quote request id " +
        req.id +
        " when reporting it.",
    });
});

if (require.main === module)
  app.listen(PORT, () => log({ event: "listening", port: PORT }));

module.exports = app;
