import React, { useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { duplicateKey, fields, parse, validate } from '../../shared/invoice.js';
import './style.css';

type Source = {page: number; method: string; text: string; confidence?: number};
type Values = Record<keyof typeof fields, string>;
type Item = {description: string; quantity: string; unit: string; amount: string; source?: Source};
type Status = 'draft' | 'approved' | 'rejected';
type RecordData = {
  id: string; filename: string; fileHash: string; values: Values; items: Item[];
  status: Status; revision: number; updatedAt: string;
};
type OpenInvoice = RecordData & {pages: HTMLCanvasElement[]; lines: Source[]; evidence: Partial<Record<keyof Values, Source>>; warnings: string[]};
type Event = {revision: number; activity: string; note: string; happened_at: string; snapshot: {values: Values; items: Item[]}};
const samples = import.meta.glob('../../test-invoices/*', { eager: true, query: '?url', import: 'default' }) as Record<string, string>;
const sampleNames = ['Clean digital PDF', 'Scanned PNG', 'Duplicate variant', 'Incorrect total', 'Ambiguous dates', 'Faded scanned PDF', 'Conflicting totals', 'Rotated PNG', 'Missing fields', 'Multi-page with discount'];
const sampleFiles = Object.entries(samples).sort();
const fieldKeys = Object.keys(fields) as (keyof Values)[];
const itemFields = {description: 'Description', quantity: 'Qty', unit: 'Unit price', amount: 'Amount'} as const;
const itemKeys = Object.keys(itemFields) as (keyof typeof itemFields)[];
const apiRoot = (import.meta.env.VITE_API_URL as string | undefined)?.replace(/\/$/, '') ?? '';
const tokenKey = 'invoiceguard-workspace-v2';

function workspace() {
  const existing = localStorage.getItem(tokenKey);
  if (existing && /^[a-f0-9]{64}$/.test(existing)) return existing;
  const token = hex(crypto.getRandomValues(new Uint8Array(32)));
  localStorage.setItem(tokenKey, token);
  return token;
}

function hex(data: Uint8Array) {
  return Array.from(data, byte => byte.toString(16).padStart(2, '0')).join('');
}

async function api<T>(path: string, method = 'GET', body?: object): Promise<T> {
  const response = await fetch(apiRoot + '/api' + path, {
    method,
    headers: {Authorization: 'Bearer ' + workspace(), ...(body && {'Content-Type': 'application/json'})},
    body: body && JSON.stringify(body)
  });
  const result = await response.json();
  if (!response.ok) throw new Error(result.error ?? 'Invoice storage is unavailable.');
  return result as T;
}

function errorText(error: unknown) {
  return error instanceof Error ? error.message : 'Try again.';
}

async function checkSource(file: File) {
  if (!/\.(pdf|png|jpe?g)$/i.test(file.name) || !file.size || file.size > 15 * 1024 * 1024) {
    throw new Error('Choose a PDF, PNG or JPEG between 1 byte and 15 MB.');
  }
  const bytes = await file.arrayBuffer();
  const header = hex(new Uint8Array(bytes, 0, Math.min(8, bytes.byteLength)));
  const signatures = file.name.match(/\.pdf$/i) ? '255044462d' : file.name.match(/\.png$/i) ? '89504e470d0a1a0a' : 'ffd8ff';
  if (!header.startsWith(signatures)) throw new Error('The file content does not match its extension.');
  return hex(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)));
}

function download(invoice: OpenInvoice, extension: 'json' | 'csv') {
  const data = {filename: invoice.filename, status: invoice.status, reviewedAt: invoice.updatedAt, invoice: invoice.values,
    items: invoice.items.map(({source, ...item}) => item)};
  const quote = (value: string) => {
    const safe = /^[\s]*[=+\-@]|^[\t\r\n]/.test(value) ? "'" + value : value;
    return '"' + safe.replaceAll('"', '""') + '"';
  };
  const rows = [
    [...fieldKeys.map(key => fields[key]), ...itemKeys.map(key => itemFields[key])],
    ...data.items.map(item => [...fieldKeys.map(key => data.invoice[key]), ...itemKeys.map(key => item[key])])
  ];
  const content = extension === 'json' ? JSON.stringify(data, null, 2) : rows.map(row => row.map(quote).join(',')).join('\r\n');
  const url = URL.createObjectURL(new Blob([content], {type: extension === 'json' ? 'application/json' : 'text/csv;charset=utf-8'}));
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = 'reviewed-invoice.' + extension;
  anchor.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function App() {
  const [view, setView] = useState<'overview' | 'review' | 'history'>('overview');
  const [sample, setSample] = useState('0');
  const [history, setHistory] = useState<RecordData[]>([]);
  const [record, setRecord] = useState<OpenInvoice | null>(null);
  const [events, setEvents] = useState<Event[]>([]);
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState('all');
  const [progress, setProgress] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [attested, setAttested] = useState(false);
  const [reason, setReason] = useState('');
  const [page, setPage] = useState(0);
  const [dirty, setDirty] = useState(false);
  const preview = useRef<HTMLDivElement>(null);

  async function refresh() {
    try { setHistory(await api<RecordData[]>('/invoices')); }
    catch (failure) { setError('Could not load history. ' + errorText(failure)); }
  }
  useEffect(() => { void refresh(); }, []);
  useEffect(() => {
    if (preview.current && record?.pages[page]) preview.current.replaceChildren(record.pages[page]);
  }, [record, page, view]);

  const matchKey = record && duplicateKey(record.values);
  const duplicate = record && history.find(row => row.id !== record.id && row.status === 'approved' &&
    (row.fileHash === record.fileHash || (matchKey && duplicateKey(row.values) === matchKey)));
  const issues = record?.status === 'draft' ? validate(record.values, record.items) : [];
  const notices = record?.warnings.map(key => key === 'items'
    ? 'Some table text did not match a supported line. Compare every line with the original.'
    : 'Conflicting values found for ' + fields[key as keyof Values].toLowerCase() + '. Resolve against the original.') ?? [];
  if (record?.lines.some(line => line.method === 'OCR')) notices.push('OCR was used. Verify the original, especially numbers and dates.');

  async function readFile(getFile: () => Promise<File>, reattach = false) {
    if (busy) return;
    setView('review');
    setBusy(true);
    setError('');
    setProgress('Checking the file…');
    const previous = reattach ? record : null;
    if (!reattach) { setRecord(null); setEvents([]); setDirty(false); }
    try {
      const file = await getFile();
      const fileHash = await checkSource(file);
      if (previous && previous.fileHash !== fileHash) throw new Error('Choose the same original file used for this record.');
      const {extract} = await import('./extract.js');
      const {pages, lines} = await extract(file, setProgress);
      const candidate = parse(lines) as {values: Values; items: Item[]; warnings: string[]; evidence: OpenInvoice['evidence']};
      const draft: OpenInvoice = {
        id: crypto.randomUUID(), filename: file.name, fileHash, revision: 0, updatedAt: '',
        status: 'draft', ...candidate, ...(previous ?? {}), pages, lines, evidence: candidate.evidence, warnings: candidate.warnings
      };
      // Keep source pointers only where saved data still matches the extracted row.
      if (previous) {
        draft.items = previous.items.map((item, index) => ({
          ...item, source: itemKeys.every(key => item[key] === candidate.items[index]?.[key]) ? candidate.items[index].source : undefined
        }));
      }
      setRecord(draft);
      setPage(0);
      setAttested(false);
      setReason('');
      setProgress('Invoice ready for review.');
      if (!previous) {
        try {
          const saved = await api<RecordData>('/invoices', 'POST', draftPayload(draft));
          setRecord({...draft, ...saved, items: draft.items});
          await refresh();
        } catch (failure) {
          setError('Draft was not saved. ' + errorText(failure));
        }
      }
    } catch (failure) {
      setProgress('');
      setError(errorText(failure));
    } finally { setBusy(false); }
  }

  function draftPayload(invoice: OpenInvoice) {
    return { id: invoice.id, filename: invoice.filename, fileHash: invoice.fileHash, values: invoice.values,
      items: invoice.items.map(({source, ...item}) => item) };
  }

  async function openHistory(invoice: RecordData) {
    setView('review');
    setBusy(true);
    setError('');
    setProgress('');
    setEvents([]);
    setAttested(false);
    setReason('');
    setDirty(false);
    setRecord({...invoice, pages: [], lines: [], evidence: {}, warnings: []});
    try { setEvents(await api<Event[]>('/invoices/' + invoice.id + '/audit')); }
    catch (failure) { setError(errorText(failure)); }
    finally { setBusy(false); }
  }

  async function act(action: 'save' | 'approve' | 'reject') {
    if (!record || busy) return;
    setBusy(true);
    setError('');
    try {
      if (!record.revision && action !== 'save') throw new Error('Save the draft before recording a decision.');
      const saved = record.revision
        ? await api<RecordData>('/invoices/' + record.id, 'PATCH', {
          ...draftPayload(record), action, revision: record.revision, attested, note: action === 'reject' ? reason : ''
        })
        : await api<RecordData>('/invoices', 'POST', draftPayload(record));
      setRecord({...record, ...saved, items: record.items});
      setDirty(false);
      setAttested(false);
      setProgress(action === 'save' ? 'Draft saved.' : action === 'approve' ? 'Approval recorded.' : 'Rejection recorded.');
      await refresh();
      setEvents(await api<Event[]>('/invoices/' + saved.id + '/audit'));
    } catch (failure) { setError(errorText(failure)); }
    finally { setBusy(false); }
  }

  function change(patch: Partial<OpenInvoice>) {
    if (!record) return;
    setRecord({...record, ...patch});
    setAttested(false);
    setDirty(true);
  }

  const heading = {overview: 'Accounts payable overview', review: 'Upload and review', history: 'Invoice history'}[view];
  const statusName = {draft: 'In review', approved: 'Approved', rejected: 'Rejected'};
  const visibleHistory = history.filter(row => (filter === 'all' || filter === row.status) &&
    [row.filename, row.values.number, row.values.vendor].some(value => value.toLowerCase().includes(query.toLowerCase().trim())));

  function historyTable(rows: RecordData[]) {
    if (!rows.length) return <p className="empty">No matching invoice records.</p>;
    return <div className="table-wrap"><table><thead><tr><th>Supplier / file</th><th>Invoice number</th><th>Total</th><th>Status</th><th>Updated</th></tr></thead>
      <tbody>{rows.map(row => <tr key={row.id}><td><button className="text-button" disabled={busy} onClick={() => void openHistory(row)}>{row.values.vendor || row.filename}</button>
        {row.values.vendor && <small>{row.filename}</small>}</td><td>{row.values.number || '—'}</td>
        <td>{row.values.total ? row.values.currency + ' ' + row.values.total : '—'}</td><td><span className={'tag ' + row.status}>{statusName[row.status]}</span></td>
        <td>{row.updatedAt.slice(0, 10)}</td></tr>)}</tbody></table></div>;
  }

  const isReadOnly = !record || record.status !== 'draft' || busy;
  return <>
    <header className="top"><div className="wrap bar"><div className="brand"><span className="mark" aria-hidden="true">▤</span><div><strong>InvoiceGuard AI</strong><small>Council accounts payable</small></div></div>
      <nav aria-label="Main navigation">{(['overview', 'review', 'history'] as const).map(route =>
        <button key={route} className={view === route ? 'active' : ''} aria-current={view === route ? 'page' : undefined}
          onClick={() => { if (route === 'history') void refresh(); setView(route); }}>
          {{overview: 'Overview', review: 'Upload & review', history: 'History'}[route]}</button>)}</nav></div></header>
    <main className="wrap">
      <section className="intro"><h1>{heading}</h1><p>{{
        overview: 'Review supplier invoices and track decisions in your workspace.',
        review: 'Compare extracted values with the original before recording a decision.',
        history: 'Find a saved invoice or inspect its revision history.'
      }[view]}</p></section>
      {error && <p className="banner error" role="alert">{error}</p>}
      {progress && view === 'review' && <p className="banner info" role="status">{progress}</p>}

      {view === 'overview' && <>
        <div className="stats">{(['draft', 'approved', 'rejected'] as const).map(status =>
          <div className="card stat" key={status}><span>{statusName[status]}</span><strong>{history.filter(row => row.status === status).length}</strong></div>)}</div>
        <section className="card"><div className="section-head"><h2>Recent invoices</h2>
          <button className="primary" onClick={() => setView('review')}>Upload invoice</button></div>{historyTable(history.slice(0, 5))}</section>
      </>}

      {view === 'history' && <section className="card"><div className="filters">
        <label>Search invoices<input type="search" value={query} placeholder="Supplier, invoice number or file" onChange={event => setQuery(event.target.value)} /></label>
        <label htmlFor="history-filter">Status<select id="history-filter" aria-label="Filter by status" value={filter} onChange={event => setFilter(event.target.value)}>
          <option value="all">All statuses</option><option value="draft">In review</option><option value="approved">Approved</option><option value="rejected">Rejected</option>
        </select></label></div>{historyTable(visibleHistory)}</section>}

      {view === 'review' && <>
        <section className="card intake">
          <div className="upload-group" onDragOver={event => event.preventDefault()} onDrop={event => {
            event.preventDefault();
            const file = event.dataTransfer.files[0];
            if (file) void readFile(async () => file);
          }}>
            <label htmlFor="upload" className="drop"><span aria-hidden="true" className="upload-icon">↑</span><strong>Choose an invoice</strong><small>or drop a PDF, PNG or JPEG up to 15 MB · 5 PDF pages</small></label>
            <input id="upload" type="file" accept=".pdf,.png,.jpg,.jpeg" disabled={busy} onChange={event => {
              const file = event.target.files?.[0]; event.target.value = ''; if (file) void readFile(async () => file);
            }} />
          </div>
          <div><div className="samples"><label htmlFor="sample">Try a synthetic invoice</label>
            <select id="sample" value={sample} onChange={event => setSample(event.target.value)}>
              {sampleFiles.map(([name], index) => <option value={index} key={name}>{sampleNames[index]}</option>)}
            </select><button disabled={busy} onClick={() => void readFile(async () => {
              const [path, url] = sampleFiles[Number(sample)];
              const response = await fetch(url);
              if (!response.ok) throw new Error('Sample is unavailable.');
              return new File([await response.blob()], path.split('/').at(-1)!);
            })}>Load sample</button></div>
            <p className="note">Use fictional data in the public demo. Hosted storage accepts the provided fixtures. Files are read in your browser. Only structured fields and a file fingerprint are sent to storage.</p></div>
        </section>

        {record && <div className="grid">
          <section className="card source"><h2>Original invoice</h2><p className="muted">{record.filename}</p>
            {record.pages.length ? <>
              <div className="pager"><button onClick={() => setPage(page - 1)} disabled={!page}>Previous</button>
                <span>Page {page + 1} of {record.pages.length}</span>
                <button onClick={() => setPage(page + 1)} disabled={page === record.pages.length - 1}>Next</button></div>
              <div id="preview" ref={preview}></div>
              <details><summary>Text read from invoice</summary><pre>{record.lines.map(line => 'p. ' + line.page + '  ' + line.text).join('\n')}</pre></details>
            </> : <div className="empty"><p>Attach the original to compare the source.</p><label>Attach original
              <input type="file" disabled={busy} accept=".pdf,.png,.jpg,.jpeg" onChange={event => {
                const file = event.target.files?.[0]; event.target.value = ''; if (file) void readFile(async () => file, true);
              }}/></label></div>}
          </section>

          <section className="card editor"><div className="section-head"><h2>Extracted details</h2>
            <span className={'tag ' + record.status}>{statusName[record.status]}</span></div>
            {record.status === 'draft' && <div className="state hold" role="status">{duplicate ? 'Possible duplicate' :
              issues.length || notices.length ? 'Needs review' : attested ? 'Ready for clerk approval' : 'Needs source verification'}</div>}
            {duplicate && <p className="banner error" role="alert">{duplicate.fileHash === record.fileHash
              ? 'This exact file already has an approved record.' : 'This supplier and invoice number already have an approved record.'}</p>}
            {(issues.length > 0 || notices.length > 0) && <ul className="issues">
              {issues.map((issue, index) => <li key={index}>{issue.message}</li>)}
              {notices.map(note => <li key={note}>{note}</li>)}</ul>}
            <div className="fields">{fieldKeys.map(key => {
              const source = record.evidence[key];
              const flagged = issues.some(issue => issue.key === key) || (key === 'number' && duplicate);
              return <div className="field" key={key}><label>{fields[key]}<input type="text" disabled={isReadOnly} maxLength={160}
                aria-invalid={Boolean(flagged)} value={record.values[key]}
                onChange={event => change({values: {...record.values, [key]: event.target.value}})} /></label>
                {source ? <button className="source-link" title={source.text} onClick={() => { setPage(source.page - 1); preview.current?.scrollIntoView({block: 'nearest'}); }}>
                  p. {source.page} · {source.method}{source.confidence == null ? '' : source.confidence < 85 ? ' · Low OCR score' : ' · Verify OCR'}
                </button> : <small className="muted">{record.pages.length ? 'No matching source text' : 'Source not attached'}</small>}</div>;
            })}</div>
            <div className="line-title"><h3>Line items</h3><button disabled={isReadOnly || record.items.length >= 100}
              onClick={() => change({items: [...record.items, {description: '', quantity: '', unit: '', amount: ''}]})}>Add line</button></div>
            {record.items.map((item, index) => <fieldset className="item" key={index}><legend>Line {index + 1}</legend>
              {itemKeys.map(key => <label key={key}>{itemFields[key]}<input type="text" disabled={isReadOnly} maxLength={180} value={item[key]}
                onChange={event => change({items: record.items.map((value, row) => row === index ? {...item, [key]: event.target.value} : value)})} /></label>)}
              {item.source && <button className="source-link" title={item.source.text}
                onClick={() => { setPage(item.source!.page - 1); preview.current?.scrollIntoView({block: 'nearest'}); }}>p. {item.source.page} · {item.source.method}</button>}
              <button className="source-link" disabled={isReadOnly} onClick={() => change({items: record.items.filter((_, row) => row !== index)})}>Remove line</button>
            </fieldset>)}
            {record.status === 'draft' ? <>
              <label className="attest"><input type="checkbox" disabled={busy || !record.pages.length} checked={attested}
                onChange={event => setAttested(event.target.checked)} /><span>I checked every field and line item against the original, including warnings.</span></label>
              <div className="actions">
                <button className="primary" disabled={busy || !attested || !record.revision || Boolean(duplicate) || issues.length > 0}
                  onClick={() => void act('approve')}>Record approval</button>
                <button disabled={busy || (!dirty && !!record.revision)} onClick={() => void act('save')}>Save draft</button>
              </div>
              <details><summary>Reject invoice</summary><label>Rejection reason<input value={reason} maxLength={240}
                onChange={event => setReason(event.target.value)} /></label>
                <button disabled={busy || !reason.trim() || !record.revision} onClick={() => void act('reject')}>Record rejection</button></details>
              <p className="note mt-3">Approval records a review decision. Payment stays in the council’s existing system.</p>
            </> : record.status === 'approved' && <div className="actions mt-3">
              <button onClick={() => download(record, 'json')}>Download JSON</button>
              <button onClick={() => download(record, 'csv')}>Download CSV</button></div>}
            {events.length > 0 && <details className="audit"><summary>Audit history ({events.length})</summary>
              <ol>{events.map(event => <li key={event.revision}><strong>Revision {event.revision} · {event.activity}</strong>
                <p>{new Date(event.happened_at).toLocaleString()}{event.note && ' · ' + event.note}</p>
                <details><summary>Values saved at this revision</summary><pre>{JSON.stringify(event.snapshot, null, 2)}</pre></details></li>)}</ol></details>}
          </section>
        </div>}
      </>}
    </main>
  </>;
}

createRoot(document.getElementById('root')!).render(<App />);
