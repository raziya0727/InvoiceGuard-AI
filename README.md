# InvoiceGuard AI: Shaik Raziya Sulthana

## The problem, in my words

Accounts clerks need to transfer invoice information into a payment system without retyping every line. They also need to catch duplicate and inconsistent records. InvoiceGuard AI extracts candidate values, shows the original, and checks the data before a clerk can record a decision.

## Questions I asked (and the answers), and questions I'd still ask

The brief establishes the invoice formats, approximate weekly volume, manual entry and recent double payment. No council interviews or answers beyond the brief were available. See [Questions & Assumptions](QUESTIONS_AND_ASSUMPTIONS.md) for the open questions, working assumptions and pilot measures.

## Assumptions I made

The prototype handles English PDF, PNG and JPEG invoices up to 15 MB, five PDF pages and 100 editable lines. It requires explicit invoice and due dates in ISO format before approval. It accepts GBP, USD, EUR and INR with decimal-point amounts. A blank optional discount remains blank in the record and contributes zero in reconciliation. Each workspace is isolated by a random browser-held capability. The public demo stores the supplied synthetic fixtures only. Council production use would require staff identity, approved data handling and the payment ledger.

## What I built and how to run it

Requirements: Node.js 24+ and a current Chromium browser. No API key, paid plan or external account is needed to run it locally.

```sh
npm ci
npm run build
npm start
```

Open http://127.0.0.1:8787. Choose **Upload invoice**, load the clean sample, compare the fields, attest, then record an approval. Load **Duplicate variant** to see the supplier/invoice-number match. Load the same PDF again to see the file fingerprint match. History includes searchable records, revision snapshots and decision notes.

| Component | Implementation |
|---|---|
| Frontend | React and TypeScript, Tailwind utilities and CSS, responsive review, dashboard and history |
| Extraction | PDF.js text and canvas rendering, local Tesseract LSTM OCR in a worker, then deterministic parsing |
| REST API | JavaScript with the Fetch API, Node.js for local hosting, Cloudflare Worker for hosted use |
| Persistence | SQLite locally and Cloudflare D1 when hosted. The same SQL schema, audit triggers and unique indexes support both. |

Source files and visual previews remain in browser memory. The API receives structured fields and a SHA-256 file fingerprint. It rechecks edits, validation and the latest revision before changing state. Duplicate indexes protect approval from competing calls inside a workspace. Browser-side warnings show evidence such as the extraction method, unresolved labels and conflicting printed values.

The Java/Spring Boot, PDFBox and PostgreSQL stack in the initial notes was a preference. I chose a shared JavaScript validation module, PDF.js and D1 to reuse the proven browser-local extractor, keep invoice bytes off the hosted API, and avoid paid infrastructure. Frontend and API are deployed on ChatGPT Sites, using Cloudflare's Worker and D1 integration for persistence. See [architecture, configuration and deployment](docs/ARCHITECTURE.md) for the build, REST routes, schema and limits.

## How I checked it works

The [verification log](VERIFICATION_LOG.md) documents ten synthetic fixture outcomes and the executed API and browser checks. Review the [screenshots](screenshots/) for the source comparison, a blocked duplicate and the audit trail. Run `npm run check` and `npm test`. With the local API running and Playwright Chromium installed, run `npm run test:browser`.

## How I used AI tools

ChatGPT/Codex generated and revised code, fixtures, tests and documentation. At runtime, only Tesseract's trained OCR model performs ML inference, and the parser and validation are deterministic. See [AI usage](AI_USAGE.md) for specific contributions, discovered issues and review limits.

## What I'd do next with more time

Use approved, redacted council documents to measure field-level precision, clerk correction rate and review time. Integrate canonical supplier IDs, the ledger, staff sign-in, role separation and production retention rules. Add robust date and currency handling, credit notes, separate discounts and tax policies after the council confirms them. See [technical review questions](docs/INTERVIEW_PREP.md) and the [submission checklist](docs/SUBMISSION_CHECKLIST.md).

## Demo: [Watch the 3–5 minute walkthrough](https://invoiceguard-ai.imaginativestarfish16.chatgpt.site/InvoiceGuard_AI_Demo.mp4)

[Open InvoiceGuard AI](https://invoiceguard-ai.imaginativestarfish16.chatgpt.site).
