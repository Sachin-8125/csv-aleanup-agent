const NULLS = new Set([
  "n/a",
  "na",
  "null",
  "none",
  "-",
  "--",
  "nan",
  "#n/a",
  "missing",
  "undefined",
]);
const MON = "jan feb mar apr may jun jul aug sep oct nov dec".split(" ");

/* ---------- parse ---------- */
function decode(buf) {
  let enc = "UTF-8";
  let t;
  try {
    t = new TextDecoder("utf-8", { fatal: true }).decode(buf);
  } catch {
    t = new TextDecoder("windows-1252").decode(buf);
    enc = "Windows-1252";
  }
  return { text: t.replace(/^\uFEFF/, ""), enc };
}

function sniff(t) {
  const first = t.split(/\r?\n/, 1)[0];
  let best = ",",
    n = -1;
  for (const d of [",", ";", "\t", "|"]) {
    const c = first.split(d).length;
    if (c > n) {
      n = c;
      best = d;
    }
  }
  return best;
}

function parse(t, d) {
  const rows = [];
  let r = [],
    f = "",
    q = false;
  for (let i = 0; i < t.length; i++) {
    const c = t[i];
    if (q) {
      if (c === '"') {
        if (t[i + 1] === '"') {
          f += '"';
          i++;
        } else q = false;
      } else f += c;
    } else if (c === '"' && f === "") q = true;
    else if (c === d) {
      r.push(f);
      f = "";
    } else if (c === "\n" || c === "\r") {
      if (c === "\r" && t[i + 1] === "\n") i++;
      r.push(f);
      rows.push(r);
      r = [];
      f = "";
    } else f += c;
  }
  if (f !== "" || r.length) {
    r.push(f);
    rows.push(r);
  }
  return rows.filter((x) => !(x.length === 1 && x[0] === ""));
}

/* ---------- cell operations (pure) ---------- */
const space = (s) =>
  s
    .replace(/[\u00a0\u200b]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
const nulls = (s) => (NULLS.has(s.toLowerCase()) ? "" : s);
const email = (s) => s.toLowerCase();
const word = (w) =>
  w.length > 1 && (w === w.toUpperCase() || w === w.toLowerCase())
    ? w
        .toLowerCase()
        .replace(/(^|['\-])([a-z])/g, (m, a, b) => a + b.toUpperCase())
    : w;
const name = (s) => s.split(" ").map(word).join(" ");
function parts(s) {
  let m;
  if ((m = s.match(/^(\d{4})[-\/.](\d{1,2})[-\/.](\d{1,2})$/)))
    return { y: +m[1], a: +m[2], b: +m[3], k: "ymd" };
  if ((m = s.match(/^(\d{1,2})[-\/.](\d{1,2})[-\/.](\d{2}|\d{4})$/))) {
    let y = +m[3];
    if (m[3].length === 2) y += y < 50 ? 2000 : 1900;
    return { y, a: +m[1], b: +m[2], k: "num" };
  }
  if ((m = s.match(/^([A-Za-z]{3})[a-z]*\.?\s+(\d{1,2}),?\s+(\d{4})$/))) {
    const i = MON.indexOf(m[1].toLowerCase());
    if (i >= 0) return { y: +m[3], a: i + 1, b: +m[2], k: "ymd" };
  }
  if ((m = s.match(/^(\d{1,2})\s+([A-Za-z]{3})[a-z]*\.?,?\s+(\d{4})$/))) {
    const i = MON.indexOf(m[2].toLowerCase());
    if (i >= 0) return { y: +m[3], a: i + 1, b: +m[1], k: "ymd" };
  }
  return null;
}

const iso = (y, m, d) => {
  const t = new Date(Date.UTC(y, m - 1, d));
  return t.getUTCFullYear() === y &&
    t.getUTCMonth() === m - 1 &&
    t.getUTCDate() === d
    ? `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`
    : null;
};

const dateFn = (order) => (s) => {
  const p = parts(s);
  if (!p) return s;
  let r;
  if (p.k === "ymd") r = iso(p.y, p.a, p.b);
  else r = order === "dmy" ? iso(p.y, p.b, p.a) : iso(p.y, p.a, p.b);
  return r || s;
};

const NUM = /^[\s$€£₹¥(\-+]*\d[\d.,\s]*\)?$/;

function numFn(s) {
  if (!NUM.test(s)) return s;
  const neg = /^\s*\(.*\)\s*$/.test(s) || /^\s*-/.test(s);
  let c = s.replace(/[^\d.,]/g, "");
  const lc = c.lastIndexOf(","),
    ld = c.lastIndexOf(".");
  if (lc > -1 && ld > -1) {
    const dec = lc > ld ? "," : ".";
    c =
      dec === ","
        ? c.replace(/\./g, "").replace(",", ".")
        : c.replace(/,/g, "");
  } else if (lc > -1) {
    c =
      /,\d{1,2}$/.test(c) && c.indexOf(",") === lc
        ? c.replace(",", ".")
        : c.replace(/,/g, "");
  } else if ((c.match(/\./g) || []).length > 1) c = c.replace(/\./g, "");
  const n = parseFloat(c);
  if (isNaN(n)) return s;
  const dec = (c.split(".")[1] || "").length;
  return (neg ? "-" : "") + n.toFixed(dec);
}

/* ---------- profile and plan ---------- */
const LABEL = {
  space: "Fix stray spaces",
  nulls: "Blank out placeholders",
  email: "Lowercase emails",
  name: "Fix name capitalization",
  date: "Standardize dates to YYYY-MM-DD",
  num: "Standardize numbers",
};

function plan(H, rows) {
  const steps = [];
  const ok = rows.filter((r) => r.length === H.length);
  H.forEach((h, c) => {
    const col = ok.map((r) => r[c]);
    const sp = col.map(space);
    const pre = sp.map(nulls);
    const ne = pre.filter(Boolean);
    const add = (op, fn, cnt, on = true, hint = "") => {
      if (cnt > 0) steps.push({ id: c + op, c, op, fn, cnt, on, hint });
    };
    add("space", space, col.filter((v, i) => sp[i] !== v).length);
    add("nulls", nulls, sp.filter((v) => nulls(v) !== v).length);
    if (!ne.length) return;
    const share = (f) => ne.filter(f).length / ne.length;
    if (
      (/e-?mail/i.test(h) || share((v) => /^\S+@\S+\.\S+$/.test(v)) >= 0.6) &&
      !/\s/.test(h)
    )
      add("email", email, ne.filter((v) => email(v) !== v).length);
    if (/name/i.test(h) && !/user|file|company/i.test(h))
      add("name", name, ne.filter((v) => name(v) !== v).length);
    if (share((v) => parts(v)) >= 0.6) {
      const ps = ne.map(parts).filter((p) => p && p.k === "num");
      let order = "mdy",
        amb = false;
      if (ps.some((p) => p.a > 12)) order = "dmy";
      else if (ps.some((p) => p.b > 12)) order = "mdy";
      else if (ps.length) amb = true;
      add(
        "date",
        dateFn(order),
        ne.filter((v) => dateFn(order)(v) !== v).length,
        !amb,
        amb
          ? "Day/month order is ambiguous in this column; assuming month first. Off by default."
          : order === "dmy"
            ? "Read as day/month/year"
            : "",
      );
    } else if (
      !/zip|postal|phone|id$|code|sku|account/i.test(h) &&
      share((v) => NUM.test(v)) >= 0.6
    )
      add("num", numFn, ne.filter((v) => numFn(v) !== v).length);
  });
  return steps;
}

/* ---------- execute ---------- */
function run(S) {
  const { H, rows, steps, dedupe } = S;
  const by = H.map((_, c) => steps.filter((s) => s.c === c && s.on));
  const out = [],
    rej = [],
    audit = [],
    view = [],
    seen = new Map();
  let cells = 0,
    changedRows = 0;
  rows.forEach((r, i) => {
    const rec = i + 2;
    const a0 = audit.length;
    if (r.length !== H.length) {
      rej.push([
        rec,
        `wrong column count (${r.length}, expected ${H.length})`,
        ...r,
      ]);
      return;
    }
    const o = [];
    let ch = 0;
    r.forEach((v0, c) => {
      let v = v0;
      for (const s of by[c]) {
        if (v === "" && s.op !== "space") continue;
        const n = s.fn(v);
        if (n !== v) {
          audit.push([rec, H[c], s.op, v, n]);
          v = n;
        }
      }
      if (v !== v0) ch++;
      o.push(v);
    });
    if (dedupe.on) {
      const k = o.join("\u0001");
      if (seen.has(k)) {
        rej.push([rec, `duplicate of record ${seen.get(k)}`, ...r]);
        audit.length = a0;
        return;
      }
      seen.set(k, rec);
    }
    out.push(o);
    cells += ch;
    if (ch) {
      changedRows++;
      if (view.length < 25) view.push({ rec, from: r, to: o });
    }
  });
  return { out, rej, audit, view, cells, changedRows };
}

const guard = (v) =>
  /^[=+@\t\r]/.test(v) || (/^-/.test(v) && !/^-[\d.,]+$/.test(v)) ? "'" + v : v;

const csv = (rows, g) =>
  rows
    .map((r) =>
      r
        .map((v) => {
          v = g ? guard(v) : v;
          return /[",\n\r]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v;
        })
        .join(","),
    )
    .join("\n") + "\n";
if (typeof module !== "undefined")
  module.exports = {
    NULLS,
    LABEL,
    decode,
    sniff,
    parse,
    plan,
    run,
    csv,
    guard,
    space,
    nulls,
    numFn,
    dateFn,
  };
