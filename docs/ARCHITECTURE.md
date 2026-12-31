# Architecture and operation

```mermaid
flowchart LR
    A["PDF or image"] --> B["Browser text / OCR"]
    B --> C["Editable clerk review"]
    C --> D["REST validation"]
    D --> E["SQLite / D1 audit"]
```

PDF pages are rendered and inspected one at a time. Pages with enough embedded text use the PDF text layer. Sparse or image-only pages are sent to Tesseract in the browser. Text lines carry page numbers and method. A constrained parser extracts labelled fields, a simple line table and amounts. It leaves unfamiliar values blank or reports conflicts. The UI reflects required-field errors, parser warnings and low OCR recognition scores without treating the score as approval confidence.

The database stores a scoped draft on extraction. Approved and rejected records are immutable in the API. A draft revision is compared atomically before edits or decisions. The `invoices` table stores status, normalized duplicate identity, source fingerprint and JSON snapshot. Audit triggers append a snapshot for every successful revision. Partial unique indexes protect the approved file hash and approved supplier/invoice-number pair. A no-match result only covers approved records in the workspace. Drafts can coexist while people investigate them.

| Endpoint | Purpose |
|---|---|
| GET /api/health | Confirms the invoice table is accessible |
| GET /api/invoices | Lists up to 150 records for the bearer workspace |
| POST /api/invoices | Stores a draft with a client ID for safe retries |
| GET /api/invoices/:id | Reads a saved invoice |
| PATCH /api/invoices/:id | Saves corrections or records approval or rejection with a matching revision |
| GET /api/invoices/:id/audit | Lists chronological audit snapshots |

## Local configuration

- `INVOICE_PORT` defaults to 8787. Local server binds only to loopback.
- `INVOICE_DB` defaults to `.local/invoiceguard.sqlite`.
- `VITE_API_URL` is empty for the same-origin local build. Set it to the API origin at build time for hosting.
- `INVOICEGUARD_FRONTEND_ORIGIN` configures the Worker build's exact CORS origin.
- `CHROMIUM_PATH` and `BASE_URL` are optional browser test settings.

`npm run build` creates `dist/`. `npm start` serves both the bundle and the API. For development run `npm start` for REST and `npm run dev` for Vite; Vite proxies requests to 8787.

## Hosted build

1. Provision the Worker with a D1 binding named `DB`.
2. Apply `backend/migrations/0000_invoice_review.sql` to the D1 database using the host migration process.
3. Build the Worker with `INVOICEGUARD_FRONTEND_ORIGIN=https://your-frontend npm run build:worker -- .local/worker`. Deploy the generated `index.js` as ES-module Worker.
4. Build the frontend with `VITE_API_URL=https://your-worker npm run build` and publish `dist/` on HTTPS.
5. Check `/api/health`, create a draft from a provided fixture, reload history, and approve in a disposable test workspace.

The Worker builds an allowlist of SHA-256 fingerprints for the included samples. This helps prevent accidental writes of uploaded customer documents in the hosted demo. The API has no invoice file upload route. It does not cryptographically attest that posted fields were parsed from an allowed file; editable structured data is intentionally supported. A bearer workspace key is generated in the browser, stored locally, and hashed on the server. It is an isolated demo capability, not a staff identity, role or cross-device sign-in mechanism. Clearing browser data disconnects that browser from its workspace. The demo has no automated retention, user-facing deletion, distributed rate limiter or production SLA. Its per-workspace draft limit is a usage guard, not an account-level quota.

## Review limits

The parser handles selected labels and straightforward tables. Complex layouts, very poor scans, credit notes, repeated headings and mixed embedded-text/image regions may need corrections or a separate workflow. Exact duplicate matching can miss vendor aliases and collide when punctuation is meaningful. Date entry must be explicit and currency support is limited. The same-origin local server is intended for development, and the public site's review decisions carry no authority to pay.
