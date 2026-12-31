import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID, randomBytes, createHash } from 'node:crypto';

const values = {vendor:'Northbridge Office Goods',number:'NOG-1042',date:'2026-12-10',due:'2027-01-09',
  currency:'GBP',subtotal:'100.00',tax:'20.00',discount:'5.00',total:'115.00'};
const items = [{description:'Paper stock',quantity:'2',unit:'50.00',amount:'100.00'}];
const hash = text => createHash('sha256').update(text).digest('hex');
const candidate = (fileHash, overrides = {}) => ({
  id: randomUUID(), filename: 'synthetic.pdf', fileHash, values: {...values, ...overrides}, items
});

test('REST validates, serializes competing approvals, preserves audits and survives restart', async t => {
  const folder = await mkdtemp(join(tmpdir(), 'invoiceguard-'));
  const port = '18787';
  const base = 'http://127.0.0.1:' + port + '/api';
  const token = randomBytes(32).toString('hex');
  const foreign = randomBytes(32).toString('hex');
  let child;
  async function start() {
    child = spawn(process.execPath, ['backend/local.js'], {
      env: {...process.env, INVOICE_PORT: port, INVOICE_DB: join(folder, 'db.sqlite')},
      stdio: ['ignore', 'pipe', 'inherit']
    });
    await Promise.race([once(child.stdout, 'data'), once(child, 'exit').then(() => { throw new Error('API exited early'); })]);
  }
  async function stop() {
    if (child && child.exitCode === null && child.signalCode === null) {
      child.kill();
      await once(child, 'exit');
    }
  }
  t.after(async () => { await stop(); await rm(folder, {recursive:true,force:true}); });
  const call = async (path, method = 'GET', body, key = token) => {
    const response = await fetch(base + path, {
      method, headers: {...(key && {Authorization:'Bearer ' + key}), ...(body && {'Content-Type':'application/json'})},
      body: body && JSON.stringify(body)
    });
    return {status:response.status, data:await response.json()};
  };
  const create = inv => call('/invoices', 'POST', inv);
  const update = (inv, action, revision = 1, extra = {}) =>
    call('/invoices/' + inv.id, 'PATCH', {...inv, action, revision, attested:true, ...extra});

  await start();
  assert.equal((await call('/health')).status, 200);
  assert.equal((await call('/invoices', 'GET', undefined, '')).status, 401);
  assert.equal((await create({...candidate(hash('bad')), fileHash:'invalid'})).status, 400);
  const one = candidate(hash('first'));
  const clone = candidate(one.fileHash, {number:'different number'});
  const alias = candidate(hash('alias'), {vendor:'NORTHBRIDGE OFFICE GOODS', number:'NOG 1042'});
  const rejected = candidate(hash('reject'), {number:'REJ-01'});
  const wrong = candidate(hash('wrong'), {number:'WRONG-01',total:'120.00'});
  for (const inv of [one, clone, alias, rejected, wrong]) assert.equal((await create(inv)).status, 201);
  assert.equal((await create(one)).status, 200);
  assert.equal((await call('/invoices/' + one.id,'GET',undefined,foreign)).status, 404);
  assert.equal((await update(one,'approve',1,{attested:false})).status, 422);
  assert.equal((await update(wrong,'approve')).status, 422);
  assert.equal((await update(one,'save')).status, 200);
  assert.equal((await update(one,'save')).status, 409);

  const attempts = await Promise.all([update(one,'approve',2), update(clone,'approve'), update(alias,'approve')]);
  const firstApproved = attempts.find(result => result.status === 200)?.data;
  assert.ok(firstApproved);
  const original = firstApproved.id === one.id ? firstApproved : (await update(one,'approve',2));
  if (firstApproved.id === one.id) {
    assert.equal(attempts.filter(result => result.status === 409).length, 2);
  } else {
    assert.equal(original.status, 409);
  }
  // Independently isolate the hash and the normalized identity cases.
  const exact = candidate(firstApproved.fileHash, {number:'UNRELATED'});
  const identity = candidate(hash('a new file'), {vendor:firstApproved.values.vendor.toUpperCase(), number:firstApproved.values.number.replaceAll('-', ' ')});
  assert.equal((await create(exact)).status, 201);
  assert.equal((await create(identity)).status, 201);
  assert.equal((await update(exact,'approve')).status, 409);
  assert.equal((await update(identity,'approve')).status, 409);

  assert.equal((await update(rejected,'reject')).status, 400);
  assert.equal((await update(rejected,'reject',1,{note:'Missing purchase order'})).data.status, 'rejected');
  const rejectAudit = (await call('/invoices/' + rejected.id + '/audit')).data;
  assert.deepEqual(rejectAudit.map(event => event.activity), ['created','rejected']);
  assert.equal(rejectAudit[1].note, 'Missing purchase order');
  const corrections = (await call('/invoices/' + one.id + '/audit')).data;
  assert.equal(corrections[1].activity, 'corrected');
  await stop();
  await start();
  assert.equal((await call('/invoices/' + firstApproved.id)).data.status, 'approved');
  assert.equal((await call('/invoices/' + rejected.id + '/audit')).data.length, 2);
});
