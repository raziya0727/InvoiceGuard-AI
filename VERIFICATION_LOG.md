# Verification log

Run date: 31 December 2026 (IST). Inputs are the ten fictional files in [test-invoices](test-invoices/). The [generator](tests/create_samples.py) gives the printed ground truth. The test independently checks printed candidates, line items and workflow outcomes in Chromium, and uses the real file input. It also re-uploads the clean file as an exact-duplicate case.

| ID and file | Expected | Actual fields, errors and missing values | Validation / duplicate outcome |
|---|---|---|---|
| 01 · [Clean PDF](test-invoices/01-clean.pdf) | Eight printed header values, blank discount and both lines | Northbridge Office Goods, NOG-1042, 2026-12-10 / 2027-01-09, GBP, 100.00 + 20.00 = 120.00. Both lines matched. | Corrected a deliberate edit, saved, attested, approved, and exported JSON and CSV. Re-uploading identical bytes was blocked by file fingerprint. |
| 02 · [Scan PNG](test-invoices/02-scan.png) | OCR extracts Briar Stationery, BS-8271 and the rest of the document | All printed fields and both rows matched. | OCR evidence displayed. Approval remained disabled before confirmation. |
| 03 · [Duplicate variant](test-invoices/03-duplicate.pdf) | Supplier/invoice-number match despite different PDF bytes | Uppercase supplier, NOG-1042, dates, money and both rows matched. | Normalized duplicate warning blocked approval after attestation. |
| 04 · [Wrong total](test-invoices/04-mismatch.pdf) | Preserve the source total of 125.00 | Header and lines matched the printed document. | 100.00 + 20.00 does not reconcile to 125.00. Approval stayed blocked. Rejection and reason were recorded. |
| 05 · [Ambiguous dates](test-invoices/05-ambiguous.pdf) | Preserve 03/04/2026 and 04/05/2026 | Both raw dates, other fields and lines matched. The tool did not infer a calendar date. | The invoice and due date need explicit ISO values. |
| 06 · [Faded scanned PDF](test-invoices/06-messy.pdf) | Flag the unusable due date, and capture the printed vendor if possible | “Issued by: River Works” was read by OCR but not mapped to Vendor. Vendor stayed blank. Due date held the raw “unreadable” value. Other fields and lines matched. | Vendor and due-date errors blocked approval. |
| 07 · [Conflicting totals](test-invoices/07-conflict.pdf) | Retain evidence that 120.00 and 125.00 conflict | First amount shown as the candidate. Other values and lines matched. A single total cannot be confirmed automatically. | Conflict warning appeared. No approval recorded. |
| 08 · [Rotated PNG](test-invoices/08-rotated.png) | OCR reads Crown Mill Paper, CMP-410 and its fields | All printed values and both lines matched with 2° rotation on this fixture. | OCR provenance shown. No general rotation tolerance inferred. |
| 09 · [Missing fields](test-invoices/09-missing.pdf) | Vendor and lines extracted, missing invoice number and due date left blank | Both missing fields were blank. All others matched. | Two required-field issues remained. |
| 10 · [Multi-page PDF](test-invoices/10-multipage.pdf) | Read both pages, combine lines, apply a printed 5.00 discount | Harbour Equipment, HE-802, both dates, GBP, subtotal 100.00, tax 20.00, discount 5.00 and total 115.00. Both rows matched. | Arithmetic passed. Page navigation showed page two. |

All fixture outcomes and workflow expectations above passed. For this fixture set, the source comparison covers 170 cells (9 header/state fields plus 8 item cells per document). Counting the unsupported vendor and the unresolved single total as non-matches yields **168/170 (98.8%)**. This raw transcription and blank-handling score includes optional blanks and repeated synthetic layouts. An exact source match can still be invalid for approval, as with ambiguous dates and an inconsistent printed total. It does not predict council invoice performance.

## Other checks

- **REST and storage:** Checked request validation, unauthorized access, isolation across bearer workspaces, current revisions, parallel approval attempts, both duplicate constraints, rejection notes and audit snapshots. Restarted the local API against the same SQLite file and read the records again.
- **Browser:** Checked file content signatures with a renamed fake PDF, JSON and CSV exports, history search and status filters, source verification after an edit, audit expansion, two-page navigation and horizontal overflow at 390px.
- **Bugs addressed:** The first browser test mistook a legitimate duplicate alert for a storage error, and a filter needed an explicit accessible name. The test scope and filter label were corrected. The D1 manifest binding was updated to the required string form.
- **Remaining limits:** Unsupported labels, unusual invoice layouts, low-quality OCR, aliases and ambiguous dates require clerk intervention. Production volume, real-data security and council policies are untested.

## Reproduce

```sh
npm ci
npm run check
npm run build
npm test
npx playwright install chromium
npm start
```

In another terminal, run `npm run test:browser`. Set `CAPTURE=1` to reproduce the [screenshots](screenshots/). The optional fixture generator requires Pillow, reportlab and DejaVu Sans.

## Hosted verification

The Cloudflare Worker returned HTTP 200 for database health. Against the public API, a synthetic draft returned 201, approval returned 200, a separate list read returned the persisted approval, and audit returned two revisions. A second workspace got 404 for the first workspace's invoice. A distinct synthetic PDF for the same supplier and invoice number saved as a draft, but an approval attempt returned 409. The API's preflight response allowed only the configured hosted frontend origin.
