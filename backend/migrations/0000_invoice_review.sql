CREATE TABLE IF NOT EXISTS invoices (
  workspace TEXT NOT NULL,
  id TEXT NOT NULL,
  filename TEXT NOT NULL,
  file_hash TEXT NOT NULL,
  vendor_key TEXT NOT NULL,
  snapshot TEXT NOT NULL,
  status TEXT NOT NULL CHECK(status IN ('draft', 'approved', 'rejected')),
  revision INTEGER NOT NULL DEFAULT 1,
  event_note TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (workspace, id)
);
CREATE UNIQUE INDEX IF NOT EXISTS invoices_approved_hash
  ON invoices(workspace, file_hash) WHERE status = 'approved';
CREATE UNIQUE INDEX IF NOT EXISTS invoices_approved_vendor_key
  ON invoices(workspace, vendor_key) WHERE status = 'approved' AND vendor_key <> '';
CREATE INDEX IF NOT EXISTS invoices_recent ON invoices(workspace, updated_at DESC);
CREATE TABLE IF NOT EXISTS audit (
  workspace TEXT NOT NULL,
  invoice_id TEXT NOT NULL,
  revision INTEGER NOT NULL,
  activity TEXT NOT NULL,
  note TEXT NOT NULL,
  snapshot TEXT NOT NULL,
  happened_at TEXT NOT NULL,
  PRIMARY KEY (workspace, invoice_id, revision)
);
CREATE TRIGGER IF NOT EXISTS audit_invoice_created AFTER INSERT ON invoices BEGIN
  INSERT INTO audit VALUES(NEW.workspace, NEW.id, NEW.revision, 'created', '', NEW.snapshot, NEW.updated_at);
END;
CREATE TRIGGER IF NOT EXISTS audit_invoice_changed AFTER UPDATE ON invoices BEGIN
  INSERT INTO audit VALUES(NEW.workspace, NEW.id, NEW.revision,
    CASE WHEN NEW.status <> OLD.status THEN NEW.status ELSE 'corrected' END,
    NEW.event_note, NEW.snapshot, NEW.updated_at);
END;
