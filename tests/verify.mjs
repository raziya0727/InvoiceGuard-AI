import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { chromium } from 'playwright';

const origin = process.env.BASE_URL ?? 'http://127.0.0.1:8787/';
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH || undefined,
  args: ['--no-sandbox']
});
const page = await browser.newPage({viewport:{width:1280,height:850}});
const approval = page.getByRole('button', {name:'Record approval'});
const attest = page.getByRole('checkbox');
const labels = ['Vendor','Invoice number','Invoice date','Due date','Currency','Subtotal','Tax','Discount (if printed)','Invoice total'];
const items = ['Printer toner','2','35.00','70.00','Paper packs','3','10.00','30.00'];
const screenshot = name => process.env.CAPTURE === '1'
  ? page.screenshot({path: 'screenshots/' + name + '.png', fullPage: true}) : Promise.resolve();
async function findField(label) {
  return page.getByRole('textbox', { name: label, exact:true });
}

async function inspect(file) {
  await page.locator('#upload').setInputFiles(new URL('../test-invoices/' + file, import.meta.url).pathname);
  await page.getByText('Invoice ready for review.', {exact:true}).waitFor({timeout:60000});
  await page.locator('#upload:not([disabled])').waitFor({timeout:10000});
  assert.equal(await page.locator('#preview canvas').count(),1);
  assert.equal(await approval.isEnabled(),false);
  assert.equal(await page.locator('main > .error').count(), 0, await page.locator('main > .error').allTextContents());
  const actual = await Promise.all(labels.map(async label => (await findField(label)).inputValue()));
  const lines = await page.locator('fieldset input').evaluateAll(inputs => inputs.map(input => input.value));
  const warnings = await page.locator('.issues').allTextContents();
  const data = {file, fields:actual, items:lines, warnings};
  console.log(JSON.stringify(data));
  return data;
}

function compare(result, vendor, invoice, overrides = {}) {
  assert.deepEqual(result.fields, [vendor,invoice,overrides.date ?? '2026-12-10',overrides.due ?? '2027-01-09',
    'GBP','100.00','20.00',overrides.discount ?? '',overrides.total ?? '120.00']);
  assert.deepEqual(result.items, items);
}

try {
  await page.goto(origin);
  await screenshot('01-overview');
  await page.getByRole('button', {name:'Upload invoice',exact:true}).click();
  compare(await inspect('01-clean.pdf'), 'Northbridge Office Goods','NOG-1042');
  await screenshot('02-source-review');
  await attest.check();
  assert.ok(await approval.isEnabled());
  const total = await findField('Invoice total');
  await total.fill('121.00');
  assert.ok(!await attest.isChecked());
  assert.ok(!await approval.isEnabled());
  await total.fill('120.00');
  await page.getByRole('button', {name:'Save draft'}).click();
  await page.getByText('Draft saved.',{exact:true}).waitFor();
  await attest.check();
  await approval.click();
  await page.getByText('Approval recorded.',{exact:true}).waitFor();
  for (const format of ['JSON','CSV']) {
    const pending = page.waitForEvent('download');
    await page.getByRole('button',{name:'Download ' + format}).click();
    const result = await pending;
    const content = await readFile(await result.path(),'utf8');
    if (format === 'JSON') assert.equal(JSON.parse(content).invoice.number,'NOG-1042');
    else assert.match(content, /Printer toner/);
  }
  await page.reload();
  await page.getByRole('button', {name:'History',exact:true}).click();
  await page.getByRole('button', {name:'Northbridge Office Goods',exact:true}).click();
  await page.getByText('Audit history (3)').waitFor();
  await page.getByText('Audit history (3)').click();
  await page.getByText('Revision 3 · approved').waitFor();
  await screenshot('03-approval-audit');

  compare(await inspect('03-duplicate.pdf'),'NORTHBRIDGE OFFICE GOODS','NOG-1042');
  await page.getByText('This supplier and invoice number already have an approved record.').waitFor();
  await attest.check();
  assert.ok(!await approval.isEnabled());
  await screenshot('04-duplicate');
  compare(await inspect('01-clean.pdf'),'Northbridge Office Goods','NOG-1042');
  await page.getByText('This exact file already has an approved record.').waitFor();
  compare(await inspect('02-scan.png'),'Briar Stationery','BS-8271');
  await page.getByText('OCR was used.',{exact:false}).waitFor();

  compare(await inspect('04-mismatch.pdf'),'Fenwick Supplies','FS-4004',{total:'125.00'});
  await attest.check();
  assert.ok(!await approval.isEnabled());
  await page.getByText('Reject invoice',{exact:true}).click();
  await page.getByRole('textbox',{name:'Rejection reason'}).fill('Printed total does not reconcile');
  await page.getByRole('button',{name:'Record rejection'}).click();
  await page.getByText('Rejection recorded.',{exact:true}).waitFor();

  compare(await inspect('05-ambiguous.pdf'),'Mill Lane Services','MLS-19',{date:'03/04/2026',due:'04/05/2026'});
  assert.match(await page.locator('.issues').innerText(),/unambiguous invoice date/);
  const messy = await inspect('06-messy.pdf');
  assert.equal(messy.fields[0],'');
  assert.match(messy.warnings.join(' '),/Vendor is missing/);
  compare(await inspect('07-conflict.pdf'),'Oak District Supplies','ODS-118');
  assert.match(await page.locator('.issues').innerText(),/Conflicting values/);
  compare(await inspect('08-rotated.png'),'Crown Mill Paper','CMP-410');
  const missing = await inspect('09-missing.pdf');
  assert.equal(missing.fields[1],'');
  assert.equal(missing.fields[3],'');
  compare(await inspect('10-multipage.pdf'),'Harbour Equipment','HE-802',{discount:'5.00',total:'115.00'});
  await page.getByRole('button',{name:'Next',exact:true}).click();
  await page.getByText('Page 2 of 2',{exact:true}).waitFor();
  await screenshot('05-multipage');

  await page.locator('#upload').setInputFiles({name:'fake.pdf',mimeType:'application/pdf',buffer:Buffer.from('image text')});
  await page.getByText('The file content does not match its extension.').waitFor();
  await page.getByRole('button',{name:'History',exact:true}).click();
  await page.getByLabel('Filter by status',{exact:true}).selectOption('rejected');
  await page.getByRole('button',{name:'Fenwick Supplies',exact:true}).waitFor();
  assert.equal(await page.locator('tbody tr').count(),1);
  await page.getByRole('searchbox').fill('no match');
  await page.getByText('No matching invoice records.').waitFor();
  await page.getByRole('searchbox').fill('FS-4004');
  assert.equal(await page.locator('tbody tr').count(),1);
  await screenshot('06-filtered-history');
  await page.setViewportSize({width:390,height:850});
  await screenshot('07-mobile');
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth),390);
  console.log('PASS: ten distinct invoice fixtures, re-upload, exports, review decisions and history.');
} finally { await browser.close(); }
