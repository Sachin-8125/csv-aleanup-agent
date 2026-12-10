"use strict";

const SAMPLE =
  'Name,Email,Signup date,Amount,City\n  ana  PEREZ ,Ana@Example.com,03/14/2021,"$1,200.50",Austin\nJOHN o\'brien,john@example.com ,2021-04-02,950,N/A\nMei Lin,MEI@EXAMPLE.COM,04/22/2021,"$75.00",  Seattle\nMei Lin,MEI@EXAMPLE.COM,04/22/2021,"$75.00",Seattle\nRahul Shah,rahul@example.com,12/30/2020,"(120.00)",Denver\nTom  Baker,tom@example.com,none,310,Boston\nbroken row,only,three\nSofia Rossi,sofia@example.com,1/5/2022,"€2,300.75",-\n';
const $ = (s) => document.querySelector(s);
const el = (t, a = {}, ...k) => {
  const n = document.createElement(t);
  for (const [x, v] of Object.entries(a)) {
    if (x === "class") n.className = v;
    else if (x.startsWith("on")) n.addEventListener(x.slice(2), v);
    else if (x.startsWith("aria-") || x === "role") n.setAttribute(x, v);
    else n[x] = v;
  }
  n.append(...k);
  return n;
};
/* ---------- UI ---------- */
let S = null;
const fmt = (n) => n.toLocaleString();
function home(msg) {
  S = null;
  $("#bar").hidden = true;
  const app = $("#app");
  app.replaceChildren(
    el(
      "p",
      { class: "lede" },
      "Drop in a CSV to get a row-by-row preview. Nothing changes until you approve the plan.",
    ),
    el(
      "div",
      { id: "drop" },
      el(
        "div",
        { class: "drop-copy" },
        el("div", { class: "file-mark", "aria-hidden": "true" }, "CSV"),
        el(
          "div",
          {},
          el("h2", {}, "Bring in a file"),
          el("p", {}, "Drop a .csv here, or choose one from your device."),
        ),
      ),
      msg ? el("p", { class: "err", role: "alert" }, msg) : "",
      el(
        "div",
        { class: "drop-actions" },
        el(
          "button",
          { class: "primary", onclick: () => $("#file").click() },
          "Choose a CSV",
        ),
        el(
          "button",
          {
            class: "ghost",
            onclick: () =>
              load(new TextEncoder().encode(SAMPLE).buffer, "sample.csv"),
          },
          "Try a sample file",
        ),
      ),
      el("input", {
        id: "file",
        type: "file",
        accept: ".csv,.tsv,.txt,text/csv",
        hidden: true,
        onchange: (e) => e.target.files[0] && readFile(e.target.files[0]),
      }),
    ),
  );
  const d = $("#drop");
  d.addEventListener("dragover", (e) => {
    e.preventDefault();
    d.classList.add("over");
  });
  d.addEventListener("dragleave", () => d.classList.remove("over"));
  d.addEventListener("drop", (e) => {
    e.preventDefault();
    d.classList.remove("over");
    e.dataTransfer.files[0] && readFile(e.dataTransfer.files[0]);
  });
}
async function readFile(f) {
  if (f.size > 100 * 1024 * 1024)
    return home("That file is over 100 MB. Split it and try again.");
  load(await f.arrayBuffer(), f.name);
}
async function load(buf, fname) {
  try {
    const { text, enc } = decode(buf);
    const delim = sniff(text);
    const all = parse(text, delim);
    if (all.length < 2)
      return home("This file needs a header row and at least one data row.");
    const H = all[0].map(space);
    const rows = all.slice(1);
    const h = [...new Uint8Array(await crypto.subtle.digest("SHA-256", buf))]
      .map((b) => b.toString(16).padStart(2, "0"))
      .join("")
      .slice(0, 12);
    const steps = plan(H, rows);
    const dup = new Set(),
      n = rows.filter(
        (r) =>
          r.length === H.length &&
          !dup.has(r.join("\u0001")) &&
          !dup.add(r.join("\u0001")),
      );
    S = {
      fname,
      H,
      rows,
      steps,
      enc,
      delim,
      hash: h,
      done: false,
      dedupe: { on: true },
    };
    render();
  } catch (e) {
    home("Could not read that file: " + e.message);
  }
}
function render() {
  const R = (S.R = run(S));
  const { H, steps } = S;
  const app = $("#app");
  const tx = (c) => steps.filter((s) => s.c === c);
  const th = H.map((h, c) =>
    el(
      "th",
      {},
      h,
      ...tx(c).map((s) =>
        el(
          "label",
          {},
          el("input", {
            type: "checkbox",
            checked: s.on,
            onchange: (e) => {
              s.on = e.target.checked;
              render();
            },
          }),
          el(
            "span",
            {},
            el("b", {}, LABEL[s.op]),
            ` · ${fmt(s.cnt)}`,
            s.hint ? el("br") : "",
            s.hint || "",
          ),
        ),
      ),
    ),
  );
  const body = R.view.map((v) =>
    el(
      "tr",
      {},
      el("td", { class: "rn" }, String(v.rec)),
      ...v.to.map((t, c) => {
        const f = v.from[c];
        return t === f
          ? el(
              "td",
              {},
              t === "" ? el("span", { class: "empty" }, "(blank)") : t,
            )
          : el(
              "td",
              {},
              el("del", {}, f === "" ? "(blank)" : f),
              el("ins", {}, t === "" ? "(blank)" : t),
            );
      }),
    ),
  );
  const dupN =
    S.rows.length &&
    run({ ...S, dedupe: { on: true } }).rej.filter((r) =>
      r[1].startsWith("duplicate"),
    ).length;
  const bad = R.rej.filter((r) => r[1].startsWith("wrong")).length;
  app.replaceChildren(
    el(
      "section",
      { class: "file-strip mono", "aria-label": "File details" },
      el("span", { class: "filename" }, S.fname),
      el("span", {}, `${fmt(S.rows.length)} rows × ${H.length} columns`),
      el(
        "span",
        {},
        `${S.enc}, delimiter ${S.delim === "\t" ? "tab" : S.delim}`,
      ),
      el("span", {}, `SHA-256 ${S.hash}`),
    ),
    el(
      "div",
      { class: "rules" },
      el(
        "label",
        { class: "mute" },
        el("input", {
          type: "checkbox",
          checked: S.dedupe.on,
          disabled: !dupN,
          onchange: (e) => {
            S.dedupe.on = e.target.checked;
            render();
          },
        }),
        " ",
        el(
          "b",
          { style: "color:var(--ink);font-weight:500" },
          "Remove exact duplicate rows",
        ),
        ` · ${fmt(dupN)} found`,
      ),
      el(
        "span",
        { class: "mute" },
        `Rows with the wrong number of columns are always set aside: ${fmt(bad)} found`,
      ),
    ),
    steps.length || R.rej.length
      ? ""
      : el("p", {}, "No problems found. This file is already clean."),
    el(
      "div",
      { class: "tw" },
      el(
        "table",
        {},
        el("thead", {}, el("tr", {}, el("th", { class: "rn" }, "#"), ...th)),
        el("tbody", {}, ...body),
      ),
    ),
    el(
      "p",
      { class: "preview-note" },
      R.changedRows > R.view.length
        ? `Showing the first ${R.view.length} of ${fmt(R.changedRows)} changed rows. Red is removed, green is added.`
        : "Red is removed, green is added.",
    ),
  );
  const bar = $("#bar");
  bar.hidden = false;
  bar.firstElementChild.replaceChildren(
    el(
      "span",
      { class: "bar-summary" },
      el("strong", {}, `${fmt(R.cells)} cells changed`),
      ` in ${fmt(R.changedRows)} rows; ${fmt(R.rej.length)} rows set aside`,
    ),
    el(
      "button",
      {
        onclick: () => {
          S.done = true;
          finish();
        },
      },
      "Apply cleanup",
    ),
  );
}
async function save(name, data) {
  try {
    const d = window.claude ? await claude.use("downloads") : null;
    if (d) await d.save({ filename: name, data });
    else {
      const a = el("a", {
        href: URL.createObjectURL(new Blob([data], { type: "text/csv" })),
        download: name,
      });
      a.click();
    }
    $("#note").textContent = `Saved ${name}.`;
    $("#note").className = "mute";
  } catch (e) {
    $("#note").className = e.code === "declined" ? "mute" : "err";
    $("#note").textContent =
      e.code === "declined"
        ? "Download cancelled."
        : e.code === "unavailable" || e.code === "host_unavailable"
          ? "Downloads aren't available in this view. Open the page in a browser to save files."
          : "Could not save the file: " + (e.message || e.code);
  }
}
function finish() {
  const R = S.R,
    base = S.fname.replace(/\.[^.]+$/, "");
  $("#bar").hidden = true;
  $("#app").replaceChildren(
    el(
      "section",
      { class: "result" },
      el("h2", {}, "Your cleanup is ready"),
      el(
        "p",
        { class: "result-summary" },
        `${fmt(R.out.length)} rows kept, ${fmt(R.cells)} cells changed, ${fmt(R.rej.length)} rows set aside.`,
      ),
      el(
        "p",
        { class: "mute" },
        "The original file was not modified. Save the cleaned file, rejected rows, or a full change log below.",
      ),
      el(
        "p",
        { class: "mute mono result-source" },
        `Source ${S.fname} · SHA-256 ${S.hash}`,
      ),
      el(
        "div",
        { class: "dl" },
        el(
          "button",
          {
            onclick: () => save(base + "-clean.csv", csv([S.H, ...R.out], true)),
          },
          "Download cleaned CSV",
        ),
        el(
          "button",
          {
            class: "ghost",
            disabled: !R.rej.length,
            onclick: () =>
              save(
                base + "-rejected.csv",
                csv(
                  [
                    [
                      "record",
                      "reason",
                      ...S.H.map((_, i) => "original_" + (i + 1)),
                    ],
                    ...R.rej,
                  ],
                  true,
                ),
              ),
          },
          "Download rejected rows",
        ),
        el(
          "button",
          {
            class: "ghost",
            disabled: !R.audit.length,
            onclick: () =>
              save(
                base + "-audit.csv",
                csv(
                  [["record", "column", "step", "before", "after"], ...R.audit],
                  true,
                ),
              ),
          },
          "Download change log",
        ),
      ),
      el("div", { id: "note", class: "mute", role: "status", "aria-live": "polite" }),
      el(
        "button",
        { class: "ghost restart", onclick: () => home() },
        "Clean another file",
      ),
    ),
  );
}
home();
