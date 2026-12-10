const ORDERS_URL = 'https://www.ubereats.com/ca/orders';
const $ = (id) => document.getElementById(id);
let lastOrders = [];

// ---------------------------------------------------------------------------
// Runs INSIDE the ubereats.com tab (serialized by chrome.scripting). Must be
// self-contained: no references to anything outside this function.
// Strategy 1: the same JSON endpoint the orders list page calls (fast, gets
//             every page of the list, no order is opened).
// Strategy 2: fall back to reading the rendered list text, clicking
//             "Show more" until the whole history is loaded.
// ---------------------------------------------------------------------------
async function scrapeUberEatsOrders() {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const errors = [];

  // ---------- Strategy 1: API used by the orders list ----------
  try {
    const raw = [];
    const seen = new Set();
    const locale = (location.pathname.match(/^\/([a-z]{2})(\/|$)/) || [])[1] || 'ca';
    // Pages of ~10 orders. The page itself asks for the next page by sending
    // the UUID of the last order it has (paginationData.nextCursor is ignored).
    let last = '';
    for (let page = 0; page < 2000; page++) {
      const res = await fetch('/_p/api/getPastOrdersV1?localeCode=' + locale, {
        method: 'POST',
        credentials: 'include',
        headers: { 'content-type': 'application/json', 'x-csrf-token': 'x' },
        body: JSON.stringify({ lastWorkflowUUID: last }),
      });
      if (!res.ok) throw new Error('HTTP ' + res.status);
      const json = await res.json();
      const data = json.data || {};
      const map = data.ordersMap || {};
      const ids = data.orderUuids || Object.keys(map);
      let added = 0;
      for (const id of ids) {
        if (seen.has(id) || !map[id]) continue;
        seen.add(id);
        raw.push(map[id]);
        added++;
      }
      if (!ids.length || added === 0) break;
      last = ids[ids.length - 1];
    }
    if (!raw.length) throw new Error('API returned no orders');

    // fareInfo.totalPrice is the amount shown on the list, in cents (2210 = $22.10).
    // Dates are UTC ISO strings; they're grouped in local time in the popup.
    const orders = raw.map((o) => {
      const b = o.baseEaterOrder || {};
      // totalPrice can carry float noise (2400.999), so round to whole cents
      const cents = Math.round(Number(o.fareInfo && o.fareInfo.totalPrice));
      return {
        id: b.uuid || '',
        date: b.completedAt || b.lastStateChangeAt || '',
        store: ((o.storeInfo && o.storeInfo.title) || '').trim(),
        total: Number.isFinite(cents) ? cents / 100 : null,
        currency: 'CAD',
        cancelled: !!b.isCancelled,
      };
    });
    const valid = orders.filter((o) => o.total != null && !isNaN(Date.parse(o.date)));
    if (valid.length < orders.length * 0.8) throw new Error('API response shape not recognized');
    return { source: 'api', orders: valid, skipped: orders.length - valid.length, sample: raw[0] };
  } catch (e) {
    errors.push('API: ' + e.message);
  }

  // ---------- Strategy 2: read the rendered list ----------
  if (!/\/orders/.test(location.pathname)) {
    return { source: 'none', orders: [], errors: errors.concat('Not on the orders page') };
  }
  for (let i = 0; i < 300; i++) {
    const btn = [...document.querySelectorAll('button, a')].find((el) => /^\s*(show|load|see) more\s*$/i.test(el.textContent));
    if (!btn) break;
    btn.click();
    await sleep(1200);
  }

  const MONTHS = { jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5, jul: 6, aug: 7, sep: 8, oct: 9, nov: 10, dec: 11 };
  const raw = document.body.innerText.split('\n').map((s) => s.trim()).filter(Boolean);
  // The list renders "3 items for $22.10", "•", "Dec 09 at 8:50 p.m." on separate
  // lines, so glue each "N items for" line to the next two before matching.
  const lines = raw.map((l, i) => (/^\d+\s+items?\s+for\s/.test(l) ? [l, raw[i + 1], raw[i + 2]].join(' ') : l));
  const storeBefore = (i) => {
    for (let j = i - 1; j >= 0 && j > i - 4; j--) if (!/out of \d stars|^\d+$/i.test(raw[j])) return raw[j];
    return '';
  };
  // e.g. "3 items for $22.10 • Dec 09 at 8:50 p.m." / "... • Nov 28, 2024 at ..."
  const re = /^(\d+)\s+items?\s+for\s+([A-Z]{0,3}\$|€|£)?\s?([\d,]+\.\d{2}).*?[·•]\s*(?:[A-Z][a-z]{2},?\s+)?([A-Z][a-z]{2})[a-z]*\.?\s+(\d{1,2})(?:,?\s+(\d{4}))?/;
  const now = new Date();
  let year = now.getFullYear();
  let prevMonth = null;
  const orders = [];
  for (let i = 0; i < lines.length; i++) {
    const m = lines[i].match(re);
    if (!m) continue;
    const mon = MONTHS[m[4].toLowerCase()];
    if (mon == null) continue;
    if (m[6]) year = +m[6];
    else if (prevMonth != null && mon > prevMonth) year--; // list is newest-first; month jumped up = previous year
    prevMonth = mon;
    const ctx = (lines[i] + ' ' + (lines[i + 1] || '')).toLowerCase();
    orders.push({
      id: '',
      date: new Date(year, mon, +m[5]).toISOString(),
      store: storeBefore(i),
      total: parseFloat(m[3].replace(/,/g, '')),
      currency: m[2] === 'CA$' || !m[2] ? 'CAD' : m[2],
      cancelled: /cancel/.test(ctx),
    });
  }
  return { source: 'dom', orders, errors };
}

// ---------------------------------------------------------------------------
// Popup side
// ---------------------------------------------------------------------------
async function getUberTab() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (tab && /^https:\/\/www\.ubereats\.com\/.*orders/.test(tab.url || '')) return tab;
  setStatus('Opening your orders page…');
  const t = await chrome.tabs.update(tab.id, { url: ORDERS_URL });
  await new Promise((resolve) => {
    const listener = (id, info) => {
      if (id === t.id && info.status === 'complete') {
        chrome.tabs.onUpdated.removeListener(listener);
        resolve();
      }
    };
    chrome.tabs.onUpdated.addListener(listener);
  });
  await new Promise((r) => setTimeout(r, 2500)); // let the list render
  return t;
}

function setStatus(s) { $('status').textContent = s; }

function money(n, cur) {
  try { return new Intl.NumberFormat('en-CA', { style: 'currency', currency: cur || 'CAD' }).format(n); }
  catch { return '$' + n.toFixed(2); }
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
  const rows = [['date', 'store', 'total', 'currency', 'cancelled', 'order_id']].concat(
    lastOrders.map((o) => [new Date(o.date).toLocaleDateString('en-CA'), o.store, o.total.toFixed(2), o.currency, o.cancelled, o.id])
  );
  const blob = new Blob([rows.map((r) => r.map(esc).join(',')).join('\n')], { type: 'text/csv' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `ubereats-orders-${new Date().toISOString().slice(0, 10)}.csv`;
  a.click();
}

$('scan').addEventListener('click', async () => {
  $('scan').disabled = true;
  try {
    const tab = await getUberTab();
    setStatus('Reading your order list… a long history can take a minute or two. Keep this popup open.');
    const [{ result }] = await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      world: 'MAIN',
      func: scrapeUberEatsOrders,
    });
    if (result.sample) console.log('Sample raw order from API:', result.sample);
    if (!result.orders.length) {
      setStatus('No orders found. Are you signed in? ' + (result.errors || []).join(' | '));
      return;
    }
    lastOrders = result.orders.sort((a, b) => Date.parse(b.date) - Date.parse(a.date));
    const cancelled = lastOrders.filter((o) => o.cancelled).length;
    setStatus(`Found ${lastOrders.length} orders via ${result.source === 'api' ? 'orders API' : 'page list'}` +
      (cancelled ? ` (${cancelled} cancelled)` : '') + '.');
    $('csv').disabled = false;
    render();
  } catch (e) {
    setStatus('Error: ' + e.message);
  } finally {
    $('scan').disabled = false;
  }
});
$('cancelled').addEventListener('change', () => lastOrders.length && render());
$('csv').addEventListener('click', downloadCsv);
