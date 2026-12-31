export const fields = {
  vendor: 'Vendor', number: 'Invoice number', date: 'Invoice date',
  due: 'Due date', currency: 'Currency', subtotal: 'Subtotal',
  tax: 'Tax', discount: 'Discount (if printed)', total: 'Invoice total'
};

const amountPattern = '(?:-?\\d[\\d,]*\\.\\d{2})';
const labelled = {
  vendor: /^(?:supplier|vendor|from)\s*:\s*(.+)$/i,
  number: /^(?:tax )?invoice\s*(?:no\.?|number|#|id)\s*[:#]?\s*(\S.*?)\s*$/i,
  date: /^(?:invoice date|issued on|date)\s*:?\s*(.+)$/i,
  due: /^(?:due date|payment due|due on)\s*:?\s*(.+)$/i,
  currency: /^currency\s*:?\s*([A-Z]{3})$/i,
  subtotal: new RegExp('^(?:sub[ -]?total|net total)\\s*:?\\s*(?:[£$€]|GBP|USD|EUR|INR)?\\s*(' + amountPattern + ')$', 'i'),
  tax: new RegExp('^(?:tax|VAT|GST)(?:\\s*\\(?\\d+(?:\\.\\d+)?%\\)?)?\\s*:?\\s*(?:[£$€]|GBP|USD|EUR|INR)?\\s*(' + amountPattern + ')$', 'i'),
  discount: new RegExp('^(?:discount|rebate)\\s*:?\\s*(?:[£$€]|GBP|USD|EUR|INR)?\\s*(' + amountPattern + ')$', 'i'),
  total: new RegExp('^(?:invoice total|grand total|total(?: due)?|amount due|balance due)\\s*:?\\s*(?:[£$€]|GBP|USD|EUR|INR)?\\s*(' + amountPattern + ')$', 'i')
};
const rowPattern = new RegExp('^(.+?)\\s+(\\d+(?:\\.\\d+)?)\\s+(' + amountPattern + ')\\s+(' + amountPattern + ')$');

export function parse(lines) {
  const values = Object.fromEntries(Object.keys(fields).map(key => [key, '']));
  const evidence = {};
  const warnings = new Set();
  const items = [];
  let inTable = false;
  for (const line of lines) {
    const value = line.text.trim().replace(/\s+/g, ' ');
    if (!value) continue;
    let matched = false;
    for (const [key, pattern] of Object.entries(labelled)) {
      const match = value.match(pattern);
      if (!match) continue;
      const candidate = match[1].trim();
      if (!values[key]) {
        values[key] = candidate;
        evidence[key] = line;
      } else if (values[key] !== candidate) {
        warnings.add(key);
      }
      matched = true;
    }
    if (matched) {
      if (/^sub[ -]?total|^tax\b|^vat\b|^gst\b|^total\b|^grand total|^invoice total|^net total|^amount due|^balance due|^discount|^rebate/i.test(value)) inTable = false;
      continue;
    }
    if (/\b(?:description|item|service)\b.*\b(?:qty|quantity)\b.*\b(?:amount|total)\b/i.test(value)) {
      inTable = true;
      continue;
    }
    if (!inTable) continue;
    const row = value.match(rowPattern);
    if (row) {
      items.push({ description: row[1], quantity: row[2], unit: row[3], amount: row[4], source: line });
    } else {
      warnings.add('items');
    }
  }
  return { values, evidence, items, warnings: [...warnings] };
}

export function cents(value) {
  if (!/^(?:\d+|\d{1,3}(?:,\d{3})+)\.\d{2}$/.test(value)) return null;
  const n = Number(value.replace(/[,.]/g, ''));
  return Number.isSafeInteger(n) ? n : null;
}

function validDate(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(value + 'T00:00:00Z');
  return Number.isFinite(+date) && date.toISOString().slice(0, 10) === value;
}

export function duplicateKey(values) {
  const normalize = text => text.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
  const keys = [normalize(values.vendor), normalize(values.number)];
  return keys.every(Boolean) ? JSON.stringify(keys) : '';
}

export function validate(values, items, history = []) {
  const issues = [];
  const add = (key, message) => issues.push({ key, message });
  for (const key of ['vendor', 'number']) {
    if (!/[\p{L}\p{N}]/u.test(values[key])) add(key, fields[key] + ' is missing or invalid.');
  }
  if (!validDate(values.date)) add('date', 'Enter an unambiguous invoice date in YYYY-MM-DD.');
  if (!validDate(values.due)) add('due', 'Enter a printed due date in YYYY-MM-DD.');
  if (validDate(values.date) && validDate(values.due) && values.due < values.date) add('due', 'Due date precedes invoice date.');
  if (!/^(GBP|USD|EUR|INR)$/.test(values.currency.toUpperCase())) add('currency', 'Confirm the printed currency (GBP, USD, EUR or INR).');
  const [subtotal, tax, total] = ['subtotal', 'tax', 'total'].map(key => {
    const amount = cents(values[key]);
    if (amount === null) add(key, fields[key] + ' needs a non-negative amount with two decimals.');
    return amount;
  });
  const discount = values.discount ? cents(values.discount) : 0;
  if (discount === null) add('discount', 'Enter the printed discount as a non-negative amount with two decimals.');
  if (subtotal !== null && discount !== null && discount > subtotal) add('discount', 'Discount exceeds the subtotal.');
  if ([subtotal, tax, total, discount].every(value => value !== null) && subtotal + tax - discount !== total) {
    add('total', 'Subtotal plus tax minus discount does not match the invoice total.');
  }
  if (!items.length) add('items', 'At least one verified line item is required.');
  let sum = 0;
  let validAmounts = true;
  for (const [index, item] of items.entries()) {
    const unit = cents(item.unit);
    const amount = cents(item.amount);
    const quantity = /^\d+(?:\.\d{1,3})?$/.test(item.quantity) ? Number(item.quantity) : 0;
    if (!item.description.trim() || !Number.isFinite(quantity) || quantity <= 0 || unit === null || amount === null) {
      add('items', 'Line ' + (index + 1) + ' has missing or invalid values.');
    } else {
      const thousandths = Math.round(quantity * 1000);
      const product = thousandths * unit;
      if (!Number.isSafeInteger(product) || Math.floor((product + 500) / 1000) !== amount) {
        add('items', 'Line ' + (index + 1) + ' does not reconcile with quantity × unit price.');
      }
    }
    if (amount === null) validAmounts = false;
    else sum += amount;
  }
  if (items.length && validAmounts && subtotal !== null && sum !== subtotal) add('items', 'Line amounts do not add up to the subtotal.');
  const key = duplicateKey(values);
  if (key && history.some(record => record.key === key)) add('number', 'Possible duplicate. This vendor and invoice number already exist in this browser’s review history.');
  return issues;
}
