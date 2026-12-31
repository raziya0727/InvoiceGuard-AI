# Technical review practice

| Likely question | Short answer |
|---|---|
| 1. What problem does it solve? | It reduces invoice retyping and gives clerks a source-backed review workflow. |
| 2. Why build around human review? | OCR and parsing can be wrong and a balanced total does not prove authenticity. |
| 3. What AI runs in the app? | Tesseract's pretrained English LSTM model reads scan text in a browser worker. |
| 4. What reads digital PDFs? | PDF.js renders pages and recovers text positions. Similar vertical positions are grouped into lines. |
| 5. When do you use OCR? | On image files and PDF pages with insufficient embedded text. |
| 6. How do lines become fields? | Explicit labels map to candidate values; a simple item table maps to description, quantity, unit and amount. |
| 7. What does the score mean? | The app uses the real OCR line score for a review hint. It has no estimate of end-to-end field correctness. |
| 8. How do you handle missing details? | Leave the candidate blank and block approval if the field is mandatory. |
| 9. How do you validate amounts? | Parse decimal strings into cents, reconcile each quantity and unit price, sum lines, and check subtotal plus tax minus discount. |
| 10. Why require explicit dates? | A date such as 03/04/2026 has multiple valid interpretations without the supplier convention. |
| 11. How do you detect a repeat file? | Compare the SHA-256 fingerprint against approved records in the same workspace. |
| 12. What if the same invoice is rescanned? | Compare the normalized supplier name and invoice number. Supplier aliases can still be missed. |
| 13. What happens if two approvals race? | The API checks revision and the database enforces uniqueness for approved fingerprints and identities. |
| 14. What is the database schema? | One table stores the current invoice, status and revision. A second table stores the snapshot for each audit event. |
| 15. How do corrections appear in the audit? | A successful save creates a revision with a full snapshot so before and after values can be compared. |
| 16. What does rejection require? | A clerk enters a reason. The decision and its snapshot are recorded. |
| 17. Why is the original not in the database? | Browser processing avoids uploading supplier documents. A saved record can use an exact-file reattachment. |
| 18. How is a record isolated? | A random bearer workspace capability scopes every query. It is a demo boundary, not staff authentication. |
| 19. Why SQLite and D1 instead of PostgreSQL? | They let local and hosted builds share the same schema and constraints while staying within the free deployment path. |
| 20. Why a Node/Worker API instead of Spring Boot? | Shared validation can run in the browser and server, and deployment uses a small Worker. |
| 21. Which fixture exposed a limitation? | The faded PDF used an “Issued by” supplier label, which the parser did not support. It left Vendor blank. |
| 22. How did you verify persistence? | The API test opened the same SQLite file after restarting the server and checked approvals plus audit entries. |
| 23. What did AI generate for development? | ChatGPT/Codex assisted the source, fixture, test and documentation work. The tests were executed against the actual app. |
| 24. What would you implement for a council pilot? | Staff roles, a shared ledger backed by stable supplier IDs, retention tooling and a benchmark on council-approved samples. |
| 25. How do spreadsheet exports avoid formulas? | CSV fields with formula-leading characters receive a leading apostrophe before CSV escaping. JSON keeps the reviewed string values. |
