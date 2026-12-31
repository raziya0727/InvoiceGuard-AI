# Questions & Assumptions

The brief supplies invoice volume, intake formats, manual entry and one double payment. The rest below is unresolved. No council staff were contacted.

| Question for the council | Assumption used in the prototype |
|---|---|
| Which payment system receives invoices? Which fields, types, and import formats does it require? | The clerk can inspect and download CSV or JSON. There is no live payment connection. |
| What caused the known duplicate? Can we check prior payments, pending invoices, credits and reissued invoices? | Match exact file fingerprints or normalized supplier name plus invoice number against approved records in the active workspace. Amount and date do not permit an otherwise identical key to pass. |
| Which stable supplier identifier is available? Can two legal entities share a trading name? | Use printed supplier name as a temporary proxy. Require ledger verification against the real supplier ID before payment. |
| Do clerks match invoices to purchase orders or goods receipts? What are the exception and escalation rules? | A clerk confirms the source and can correct values. An unresolved blocker means the clerk must stop and take the case to the existing process. |
| Who can prepare, approve and release a payment? Should separation of duties depend on amount? | The review records one local clerk's attestation. It supplies no payment authority. |
| Which currencies, date conventions, VAT rules, discounts, and rounding tolerances apply? | Explicit GBP, USD, EUR or INR, ISO dates at approval, dot decimals, positive quantities and nonnegative amounts with two decimals. Require exact cent reconciliation. One explicit document discount is tested. Credits and stacked adjustments are outside the tested path. |
| Are due dates mandatory, or should terms and receipt dates establish the due date? | Require a printed date for approval. Leave missing or unreadable dates in review. |
| How common are rotated scans, long documents, mixed-language suppliers and unfamiliar layouts? Can we use redacted samples? | Process one English invoice per upload using common labels and simple tables. Accept a maximum of five PDF pages and 15 MB. |
| Can documents leave council devices? What access controls, retention, logging and data residency are required? | Demonstrate with fictional data and browser-local recognition. Keep the current source document in memory and store the synthetic draft, decisions and revision history in a workspace-scoped database. Revisit retention and access policy before a pilot. |
| How should we measure success and agree the pilot exit criteria? | First measure field accuracy and the clerk's correction rate on representative invoices, then report duplicate false positives, false negatives and review time separately. No claims about production performance. |

| Additional question | Prototype assumption |
|---|---|
| Do clerks have keyboard-only, screen-reader or zoom requirements, and can they participate in usability testing? | Use native form controls, explicit labels, visible focus, meaningful status text and responsive layouts. Formal accessibility testing with council staff is pending. |
| Are credits, multiple VAT rates, negative adjustments, or discounts before tax common? | Support one optional nonnegative document discount plus an explicit tax total. Treat discounts as reductions from subtotal plus printed tax. Require policy decisions on credits and jurisdiction-specific calculations. |
| May structured invoice details and fingerprints be stored outside the council network? Who owns retention and deletion? | Public hosting is limited to synthetic demo documents. Keep source files in memory. Production access, data retention and deletion policies require council sign-off. |
| Can approved work and duplicate lookup span branches or accounts teams? | A persistent demo workspace groups records, but the browser-held workspace key is not a staff identity. Council-wide duplicates need canonical supplier IDs and ledger access. |
