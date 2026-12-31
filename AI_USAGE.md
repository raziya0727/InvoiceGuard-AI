# AI usage

ChatGPT/Codex assisted the implementation, browser and API tests, synthetic invoices, documentation and deployment. Generated code includes the React components, parsing rules, API endpoints, SQLite schema and automated checks. The fixture generator created fictional vendors and files. The shipped OCR engine is Tesseract's LSTM model. PDF text mapping and all validation are ordinary code.

I reviewed the data flow and approval rules in the source and exercised them with the included Chromium and REST tests. The tests inspect actual rendered fields, validate exports, check concurrent decisions and reopen the same SQLite database after a restart. The evidence is synthetic and no independent code reviewer or council participant took part.

During verification, an overly broad browser-test alert selector counted the intended duplicate warning as an application error. The test now distinguishes the workspace error banner from business validation. Another test revealed an ambiguous history-filter label, which was given an explicit accessible name. A draft can carry invalid input for correction, but approval re-runs input checks on the server. The D1 deployment began with an incorrect manifest binding shape; it was corrected to the string binding name `DB`.

The parser missed the vendor in the fixture whose label was “Issued by.” The fallback deliberately leaves it blank and reports the missing field. A conflicting total remains a review warning and competing values are visible in the original. The verification log records why synthetic tests do not establish production accuracy.

Review the source and reproduce the checks before presenting this project. Use the architecture and interview notes to explain the design in your own words.
