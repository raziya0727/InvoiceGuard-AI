import { duplicateKey, fields, validate } from '../shared/invoice.js';

const idPattern = /^[0-9a-f-]{36}$/;
const hashPattern = /^[0-9a-f]{64}$/;
const itemKeys = ['description', 'quantity', 'unit', 'amount'];

function clean(value, keys, limit) {
  if (!value || keys.some(key => typeof value[key] !== 'string' || value[key].length > limit)) {
    throw new Problem(400, 'Invalid invoice fields.');
  }
  return Object.fromEntries(keys.map(key => [key, value[key].trim()]));
}

class Problem extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

async function payload(request) {
  if (!request.headers.get('Content-Type')?.includes('application/json')) throw new Problem(415, 'Expected JSON.');
  const reader = request.body?.getReader();
  if (!reader) throw new Problem(400, 'Missing request body.');
  const decoder = new TextDecoder();
  let size = 0;
  let json = '';
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > 65_536) {
      await reader.cancel();
      throw new Problem(413, 'Invoice fields exceed 64 KB.');
    }
    json += decoder.decode(value, { stream: true });
  }
  try {
    const body = JSON.parse(json + decoder.decode());
    if (!body || typeof body !== 'object' || Array.isArray(body)) throw new Error();
    return body;
  } catch {
    throw new Problem(400, 'Invalid JSON.');
  }
}

function snapshot(body) {
  if (!Array.isArray(body.items) || body.items.length > 100) throw new Problem(400, 'At most 100 line items are allowed.');
  return {
    values: clean(body.values, Object.keys(fields), 160),
    items: body.items.map(item => clean(item, itemKeys, 180))
  };
}

function record(row) {
  return {
    id: row.id, filename: row.filename, fileHash: row.file_hash, status: row.status,
    revision: row.revision, createdAt: row.created_at, updatedAt: row.updated_at,
    ...JSON.parse(row.snapshot)
  };
}

export async function handle(request, db, config = {}) {
  const origin = request.headers.get('Origin');
  const allowedOrigins = [config.origin, ...(config.additionalOrigins ?? [])].filter(Boolean);
  const allowed = origin && allowedOrigins.includes(origin);
  const cors = allowed ? {
    'Access-Control-Allow-Origin': origin, 'Vary': 'Origin',
    'Access-Control-Allow-Headers': 'Authorization, Content-Type',
    'Access-Control-Allow-Methods': 'GET, POST, PATCH, OPTIONS'
  } : {};
  const headers = { ...cors, 'Cache-Control': 'no-store' };
  const reply = (value, status = 200) => Response.json(value, { status, headers });
  const url = new URL(request.url);
  if (origin && allowedOrigins.length && !allowed && origin !== url.origin) return reply({ error: 'Origin is not accepted.' }, 403);
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers });
  try {
    if (url.pathname === '/api/health' && request.method === 'GET') {
      await db.prepare('SELECT id FROM invoices LIMIT 1').first();
      return reply({ status: 'ok', persistence: 'sqlite', sampleOnly: Boolean(config.samples) });
    }
    const token = request.headers.get('Authorization')?.match(/^Bearer ([a-f0-9]{64})$/)?.[1];
    if (!token) throw new Problem(401, 'A workspace key is required.');
    const workspace = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token))),
      byte => byte.toString(16).padStart(2, '0')).join('');
    const run = (sql, ...args) => db.prepare(sql).bind(...args);
    const list = async () => {
      const rows = await run('SELECT * FROM invoices WHERE workspace = ? ORDER BY updated_at DESC, id LIMIT 150', workspace).all();
      return rows.results.map(record);
    };
    const get = id => run('SELECT * FROM invoices WHERE workspace = ? AND id = ?', workspace, id).first();
    const now = new Date().toISOString();
    if (url.pathname === '/api/invoices') {
      if (request.method === 'GET') return reply(await list());
      if (request.method === 'POST') {
        const body = await payload(request);
        const { id, filename, fileHash } = body;
        if (typeof id !== 'string' || !idPattern.test(id) || typeof fileHash !== 'string' || !hashPattern.test(fileHash) ||
            typeof filename !== 'string' || !/^.{1,130}\.(pdf|png|jpg|jpeg)$/i.test(filename)) throw new Problem(400, 'Invalid upload metadata.');
        const sampleName = config.samples?.[fileHash];
        if (config.samples && !sampleName) throw new Problem(403, 'Hosted storage accepts the supplied synthetic fixtures only.');
        const data = snapshot(body);
        const existing = await get(id);
        if (existing?.file_hash === fileHash) return reply(record(existing));
        if (existing) throw new Problem(409, 'Invoice ID is already in use.');
        const count = await run('SELECT count(*) AS total FROM invoices WHERE workspace = ?', workspace).first();
        if (count.total >= 150) throw new Problem(409, 'This workspace has reached its 150-invoice limit.');
        await run(`INSERT INTO invoices(workspace,id,filename,file_hash,vendor_key,snapshot,status,created_at,updated_at)
          VALUES(?,?,?,?,?,?,'draft',?,?) ON CONFLICT(workspace,id) DO NOTHING`,
        workspace, id, sampleName ?? filename, fileHash, duplicateKey(data.values), JSON.stringify(data), now, now).run();
        const saved = await get(id);
        if (saved.file_hash !== fileHash) throw new Problem(409, 'Invoice ID is already in use.');
        return reply(record(saved), 201);
      }
    }
    const match = url.pathname.match(/^\/api\/invoices\/([a-f0-9-]{36})(\/audit)?$/);
    if (match) {
      const [, id, audit] = match;
      const row = await get(id);
      if (!row) throw new Problem(404, 'Invoice record was not found.');
      if (request.method === 'GET') {
        if (!audit) return reply(record(row));
        const events = await run('SELECT revision, activity, note, snapshot, happened_at FROM audit WHERE workspace = ? AND invoice_id = ? ORDER BY revision', workspace, id).all();
        return reply(events.results.map(({ snapshot: data, ...event }) => ({ ...event, snapshot: JSON.parse(data) })));
      }
      if (!audit && request.method === 'PATCH') {
        const body = await payload(request);
        if (row.status !== 'draft' || row.revision !== body.revision) throw new Problem(409, 'This record changed. Reopen it from history.');
        if (!['save', 'approve', 'reject'].includes(body.action)) throw new Problem(400, 'Unknown invoice action.');
        const data = snapshot(body);
        const key = duplicateKey(data.values);
        const next = { save: 'draft', approve: 'approved', reject: 'rejected' }[body.action];
        const note = typeof body.note === 'string' ? body.note.trim() : '';
        if (note.length > 240) throw new Problem(400, 'The rejection reason must be at most 240 characters.');
        if (next === 'rejected' && !note) throw new Problem(400, 'Enter a rejection reason.');
        if (next === 'approved') {
          if (body.attested !== true) throw new Problem(422, 'Confirm that you checked the original invoice.');
          const issues = validate(data.values, data.items);
          if (issues.length) return reply({ error: 'Resolve validation errors before approval.', issues }, 422);
          const other = await run(`SELECT id FROM invoices WHERE workspace = ? AND status = 'approved'
            AND id <> ? AND (file_hash = ? OR vendor_key = ?) LIMIT 1`, workspace, id, row.file_hash, key).first();
          if (other) throw new Problem(409, 'Possible duplicate already approved in this workspace.');
        }
        let updated;
        try {
          updated = await run(`UPDATE invoices SET snapshot=?, vendor_key=?, status=?, revision=revision+1, updated_at=?, event_note=?
            WHERE workspace=? AND id=? AND status='draft' AND revision=?`,
          JSON.stringify(data), key, next, now, note, workspace, id, row.revision).run();
        } catch (error) {
          if (/unique constraint/i.test(String(error.message))) throw new Problem(409, 'Possible duplicate already approved in this workspace.');
          throw error;
        }
        if (!updated.meta.changes) throw new Problem(409, 'This record changed. Reopen it from history.');
        return reply(record(await get(id)));
      }
    }
    throw new Problem(404, 'Endpoint was not found.');
  } catch (error) {
    if (error instanceof Problem) return reply({ error: error.message }, error.status);
    console.error('Invoice API failed:', error.name);
    return reply({ error: 'Invoice storage is temporarily unavailable.' }, 503);
  }
}
