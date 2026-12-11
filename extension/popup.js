// The popup only starts the scan and displays saved state; background.js does
// the work, so closing the popup doesn't stop anything.
const $ = (id) => document.getElementById(id);
const STALE_MS = 10 * 60 * 1000; // a "running" scan older than this was cut off
let lastOrders = [];

function setStatus(s) { $('status').textContent = s; }

function money(n, cur) {
  try { return new Intl.NumberFormat('en-CA', { style: 'currency', currency: cur || 'CAD' }).format(n); }
  catch { return '$' + n.toFixed(2); }
}

function show(scan) {
  const running = scan && scan.state === 'running' && Date.now() - scan.startedAt < STALE_MS;
  // A stop normally lands within a few seconds. If "Stopping…" lasts longer,
  // something went wrong: let the user press Stop again (which clears a stuck
  // state) or start a fresh scan instead of waiting.
  const stoppingFor = running && scan.stopping ? Date.now() - (scan.stoppingAt || 0) : 0;
  $('scan').disabled = !!running && stoppingFor < 15000;
  // After any finished scan, stopped ones included, offer a fresh full scan.
  $('scan').textContent = scan && !running && (scan.state === 'done' || scan.state === 'error') ? 'Scan again' : 'Scan my orders';
  $('stop').classList.toggle('hidden', !running);
  $('stop').disabled = !!(running && scan.stopping && stoppingFor < 5000);
  $('stop').textContent = running && scan.stopping && stoppingFor < 5000 ? 'Stopping…' : 'Stop';
  // Results belong to finished scans only; never leave old ones under a running state.
  if (!scan || scan.state !== 'done') {
    $('out').innerHTML = '';
    $('csv').disabled = true; $('csv').classList.add('hidden'); $('open-dash').classList.add('hidden');
  }
  if (!scan) {
    setStatus('Click Scan. It runs in the background, so you can close this popup.');
    return;
  }
  if (running) {
    const secs = Math.round((Date.now() - scan.startedAt) / 1000);
    if (scan.stopping) setStatus(`Stopping… keeping the ${scan.n || 0} orders read so far.`);
    else setStatus(scan.n ? `Scanning… ${scan.n} orders so far (${secs}s). Press Stop to keep what's read so far, or close this popup; it reopens when done.`
                          : `Scanning… (${secs}s). You can close this popup; it reopens when done.`);
    return;
  }
  if (scan.state === 'error') {
    setStatus(/^(Please Login|Scan stopped|The Uber Eats)/.test(scan.error) ? scan.error : 'Error: ' + scan.error);
    return;
  }
  if (scan.state === 'done') {
    const r = scan.result;
    lastOrders = r.orders.sort((a, b) => Date.parse(b.date) - Date.parse(a.date));
    const cancelled = lastOrders.filter((o) => o.cancelled).length;
    const free = lastOrders.filter(isFree).length;
    const notes = [cancelled && `${cancelled} cancelled`, free && `${free} at $0 not counted`].filter(Boolean).join(', ');
    const when = new Date(scan.finishedAt).toLocaleString('en-CA', { dateStyle: 'medium', timeStyle: 'short' });
    setStatus((r.stopped ? `${r.stopReason ? 'Tab closed' : 'Stopped'} · ${lastOrders.length} orders scanned so far` : `${lastOrders.length} orders via ${r.source === 'api' ? 'orders API' : 'page list'}`) +
      (notes ? ` (${notes})` : '') + ` · ${when}`);
    $('csv').disabled = false; $('csv').classList.remove('hidden'); $('open-dash').classList.remove('hidden');
    render();
    if (r.stopped) {
      // Orders come newest first, so a stopped scan covers the most recent stretch.
      const oldest = new Date(Math.min(...lastOrders.map((o) => Date.parse(o.date))));
      $('out').insertAdjacentHTML('afterbegin', `<div class="partial"><b>Partial scan</b>: ${whyPartial(r)}, so this covers only your orders since ${oldest.toLocaleDateString('en-CA', { dateStyle: 'medium' })}. Click <b>Scan again</b> for your full history.
        <div><button id="csv-partial">Download these ${lastOrders.length} orders (CSV)</button></div></div>`);
      $('csv-partial').addEventListener('click', downloadCsv);
    }
  } else {
    setStatus('The last scan was interrupted. Click Scan to try again.');
  }
}

// Why a scan ended early (see background.js, result.stopReason).
const whyPartial = (r) => (r.stopReason === 'tab-closed' ? 'the Uber Eats tab was closed'
  : r.stopReason === 'page-left' ? 'the Uber Eats tab went to another page' : 'you stopped it');

// Not cancelled, but nothing was charged (e.g. a free replacement): not spending,
// so left out of the totals here and on the dashboard. Still in the CSV.
const isFree = (o) => !o.cancelled && !(o.total > 0);

function render() {
  const includeCancelled = $('cancelled').checked;
  const orders = lastOrders.filter((o) => (o.cancelled ? includeCancelled : !isFree(o)));
  const cur = orders[0] ? orders[0].currency : 'CAD';
  const byYear = {};
  for (const o of orders) {
    const d = new Date(o.date);
    const y = d.getFullYear(), m = d.getMonth();
    byYear[y] = byYear[y] || { total: 0, count: 0, months: {} };
    byYear[y].total += o.total; byYear[y].count++;
    const mm = (byYear[y].months[m] = byYear[y].months[m] || { total: 0, count: 0 });
    mm.total += o.total; mm.count++;
  }
  const monthName = (m) => new Date(2000, m, 1).toLocaleString('en', { month: 'long' });
  const years = Object.keys(byYear).sort((a, b) => b - a);
  const grand = orders.reduce((s, o) => s + o.total, 0);
  $('out').innerHTML =
    years.map((y, i) => {
      const Y = byYear[y];
      const rows = Object.keys(Y.months).sort((a, b) => b - a).map((m) => {
        const M = Y.months[m];
        return `<tr><td>${monthName(+m)}</td><td>${M.count}</td><td>${money(M.total, cur)}</td><td>${money(M.total / M.count, cur)}</td></tr>`;
      }).join('');
      return `<details class="year" ${i === 0 ? 'open' : ''}><summary><span>${y} · ${Y.count} orders</span><span>${money(Y.total, cur)}</span></summary>
        <table><tr><th>Month</th><th>Orders</th><th>Spent</th><th>Avg</th></tr>${rows}</table></details>`;
    }).join('') +
    `<div class="grand">All time: ${money(grand, cur)} · ${orders.length} orders</div>`;
}

function downloadCsv() {
  const esc = (v) => `"${String(v).replace(/"/g, '""')}"`;
  // Local time, Excel-friendly: "2026-12-09 20:41"
  const local = (iso) => {
    if (!iso) return '';
    const d = new Date(iso);
    return `${d.toLocaleDateString('en-CA')} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  };
  // Receipt lines in dollars. Blank when the scan had no breakdown (page-list
  // fallback, or a scan saved by an older version of the extension).
  const amt = (v) => (typeof v === 'number' ? v.toFixed(2) : '');
  const hasBreakdown = (o) => typeof o.subtotal === 'number';
  // Whatever the receipt shows outside those groups (offers, credits,
  // adjustments), so each row adds up to total.
  const other = (o) => (hasBreakdown(o)
    ? (Math.round((o.total - o.subtotal - o.tax - o.fees - o.discounts - o.tip) * 100) / 100).toFixed(2) : '');
  const rows = [['date', 'placed_at', 'delivered_at', 'delivery_minutes', 'store', 'branch', 'items', 'item_count',
    'subtotal', 'tax', 'fees', 'membership_discounts', 'tip', 'offers_and_adjustments', 'total', 'currency',
    'fulfillment', 'cancelled', 'order_id']].concat(
    lastOrders.map((o) => [
      new Date(o.date).toLocaleDateString('en-CA'),
      local(o.placedAt),
      o.cancelled ? '' : local(o.date),
      o.deliveryMinutes == null ? '' : o.deliveryMinutes,
      o.store,
      o.branch || '',
      o.items || '',
      o.itemList ? o.itemList.reduce((n, s) => n + (parseInt(s, 10) || 1), 0) : '',
      amt(o.subtotal),
      amt(o.tax),
      amt(o.fees),
      amt(o.discounts),
      amt(o.tip),
      other(o),
      o.total.toFixed(2),
      o.currency,
      o.fulfillment || '',
      o.cancelled,
      o.id,
    ])
  );
  // The BOM makes Excel read the file as UTF-8 (item names have "×", accents…)
  const blob = new Blob(['﻿' + rows.map((r) => r.map(esc).join(',')).join('\n')], { type: 'text/csv;charset=utf-8' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `ubereats-orders-${new Date().toISOString().slice(0, 10)}.csv`;
  a.click();
}

$('scan').addEventListener('click', async () => {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  $('out').innerHTML = '';
  $('csv').disabled = true; $('csv').classList.add('hidden'); $('open-dash').classList.add('hidden');
  chrome.runtime.sendMessage({ type: 'start', tabId: tab.id });
});
$('stop').addEventListener('click', () => {
  $('stop').disabled = true;
  $('stop').textContent = 'Stopping…';
  chrome.runtime.sendMessage({ type: 'stop' });
});
$('cancelled').addEventListener('change', () => lastOrders.length && chrome.storage.local.get('scan').then(({ scan }) => show(scan)));
$('csv').addEventListener('click', downloadCsv);

chrome.storage.onChanged.addListener((changes) => { if (changes.scan) show(changes.scan.newValue); });
chrome.storage.local.get('scan').then(({ scan }) => {
  show(scan);
  if (scan && scan.state !== 'running') chrome.action.setBadgeText({ text: '' }); // seen it
});
// Tick the elapsed-seconds counter while a scan runs.
setInterval(() => chrome.storage.local.get('scan').then(({ scan }) => scan && scan.state === 'running' && show(scan)), 1000);
$('open-dash').addEventListener('click', async () => {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  chrome.runtime.sendMessage({ type: 'openDashboard', tabId: tab && tab.id });
  window.close();
});
