# CSV cleanup agent

Review-first CSV cleanup. It profiles a file, proposes a plan, shows exactly which cells would change, and only then applies it. Nothing is changed until you approve, and the original file is never modified.

## Run

```bash
npm install
npm start            # http://localhost:3000
npm test
node bin/csv-clean.js data.csv --plan          # show proposed steps
node bin/csv-clean.js data.csv --skip 3date    # apply, with one step off
```

## Layout

| Path | Role |
| --- | --- |
| `public/engine.js` | Pure cleanup engine (parse, profile, plan, execute). Shared by the browser, API and CLI. |
| `public/index.html` | Review UI. Runs fully in the browser, so it also works as a static page. |
| `server.js` | Stateless API: `POST /api/plan`, `POST /api/apply`, `GET /healthz`. |
| `bin/csv-clean.js` | CLI for scripts and batch use. |
| `test/` | Engine and API tests (`node --test`). |

## API

`POST /api/plan` (multipart, field `file`) returns the file profile, proposed steps (with stable ids like `3date`) and a preview of changed rows.

`POST /api/apply` (multipart, field `file`, optional `disabled` = JSON array of step ids, optional `dedupe=false`) returns a summary plus `cleaned`, `rejected` and `audit` as CSV strings. The same file and the same disabled steps always give the same output.

Errors are JSON `{error, message}` with stable codes: `file_missing`, `file_empty`, `file_too_large`, `bad_disabled`, `internal`. Every response carries `X-Request-Id`.

## Design decisions

- **Closed set of operations.** Steps come from a fixed vocabulary (spaces, placeholders, email case, name case, dates, numbers, duplicates). Nothing evaluates arbitrary code, which keeps a future LLM step safe: it may only propose steps from this list.
- **Never lose a row silently.** Rows in always equal rows kept plus rows set aside, and every set-aside row has a reason. Every changed cell is in the audit log.
- **Ambiguous input stays off.** Day/month order that can't be determined from the data leaves the date step off by default.
- **Spreadsheet formula injection.** Exports prefix cells starting with `=`, `+`, `@` (and non-numeric `-`) with `'`.
- **Stateless on purpose.** Files are processed in memory and never written to disk or logged. Config: `PORT`, `MAX_MB` (default 100), `RATE_PER_MIN` (default 20, per IP).

## Not built yet (suggested order)

1. **Accounts and stored jobs**, if people need history: Postgres tables (`jobs`, `plans`, `audit_entries`) with `owner_id` and row-level security, job status transitions enforced by a CHECK or trigger, signed download URLs, retention and delete-my-data.
2. **Async worker** for large files: Postgres queue (`FOR UPDATE SKIP LOCKED`), chunk checkpoints so a crashed job resumes, a per-user concurrency cap.
3. **LLM-proposed steps**: send only the schema and a masked sample, validate the reply against the step schema, fall back to rules-only on any failure.
4. **Streaming parser** for files near the size cap. Today the whole file is held in memory.
5. **Metrics and deeper health checks**: job duration, rows processed, reject rate, queue lag.