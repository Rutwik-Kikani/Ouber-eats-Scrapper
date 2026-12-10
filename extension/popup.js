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
  $('scan').disabled = !!running;
  $('scan').textContent = scan && scan.state === 'done' ? 'Scan again' : 'Scan my orders';
  if (!scan) {
    setStatus('Click Scan. It runs in the background, so you can close this popup.');
    return;
  }
  if (running) {
    const secs = Math.round((Date.now() - scan.startedAt) / 1000);
    setStatus(scan.n ? `Scanning… ${scan.n} orders so far (${secs}s). You can close this popup; it reopens when done.`
                     : `Scanning… (${secs}s). You can close this popup; it reopens when done.`);
    return;
  }
  if (scan.state === 'error') {
    setStatus(/^Please Login/.test(scan.error) ? scan.error : 'Error: ' + scan.error);
    return;
  }
  if (scan.state === 'done') {
    const r = scan.result;
    lastOrders = r.orders.sort((a, b) => Date.parse(b.date) - Date.parse(a.date));
    const cancelled = lastOrders.filter((o) => o.cancelled).length;
    const when = new Date(scan.finishedAt).toLocaleString('en-CA', { dateStyle: 'medium', timeStyle: 'short' });
    setStatus(`${lastOrders.length} orders via ${r.source === 'api' ? 'orders API' : 'page list'}` +
      (cancelled ? ` (${cancelled} cancelled)` : '') + ` · scanned ${when}`);
    $('csv').disabled = false;
    render();
  } else {
    setStatus('The last scan was interrupted. Click Scan to try again.');
  }
}

function render() {
  const includeCancelled = $('cancelled').checked;
  const orders = lastOrders.filter((o) => includeCancelled || !o.cancelled);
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
  const rows = [['date', 'placed_at', 'delivered_at', 'delivery_minutes', 'store', 'branch', 'items', 'total', 'currency', 'cancelled', 'order_id']].concat(
    lastOrders.map((o) => [
      new Date(o.date).toLocaleDateString('en-CA'),
      local(o.placedAt),
      o.cancelled ? '' : local(o.date),
      o.deliveryMinutes == null ? '' : o.deliveryMinutes,
      o.store,
      o.branch || '',
      o.items || '',
      o.total.toFixed(2),
      o.currency,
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
  $('csv').disabled = true;
  chrome.runtime.sendMessage({ type: 'start', tabId: tab.id });
});
$('cancelled').addEventListener('change', () => lastOrders.length && render());
$('csv').addEventListener('click', downloadCsv);

chrome.storage.onChanged.addListener((changes) => { if (changes.scan) show(changes.scan.newValue); });
chrome.storage.local.get('scan').then(({ scan }) => {
  show(scan);
  if (scan && scan.state !== 'running') chrome.action.setBadgeText({ text: '' }); // seen it
});
// Tick the elapsed-seconds counter while a scan runs.
setInterval(() => chrome.storage.local.get('scan').then(({ scan }) => scan && scan.state === 'running' && show(scan)), 1000);
