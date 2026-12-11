// Dashboard page of the extension. Reads the last scan from chrome.storage
// (saved by background.js) and redraws whenever a new scan finishes.
// Opened as a plain file it still works with "Load data file…".
// ---------------------------------------------------------------------------
// Categories. Order = color slot order (fixed, never re-assigned on filter).
// ---------------------------------------------------------------------------
const CATEGORIES = [
  { name: 'Indian',               color: 'var(--s1)', match: /indian|desi|masala|punjabi|tanjore|zaika|spices|curry|tandoor|biryani/i },
  { name: 'Burgers & fast food',  color: 'var(--s2)', match: /mcdonald|burger king|a&w|dairy queen|wendy|kfc|popeyes|harvey|five guys|mary brown/i },
  { name: 'Coffee & café',        color: 'var(--s3)', match: /tim hortons|starbucks|second cup|coffee|caf[eé]/i },
  { name: 'Mexican',              color: 'var(--s4)', match: /burrito|taco|chilangos|quesada|mexican|chipotle/i },
  { name: 'Pizza',                color: 'var(--s5)', match: /pizza|241/i },
  { name: 'Subs & wraps',         color: 'var(--s6)', match: /subway|subs|mr\.?\s?sub|pita/i },
  { name: 'Groceries & stores',   color: 'var(--s7)', match: /walmart|freshco|no frills|food basics|metro|dollarama|shoppers|shell|loblaws|costco/i },
  { name: 'Desserts & other',     color: 'var(--s8)', match: /.*/ },
];
const categoryOf = (store) => CATEGORIES.find((c) => c.match.test(store));
// Merge branches of one chain: "BarBurrito: Belleville" -> "BarBurrito"
const chainOf = (store) => store.replace(/:.*$/, '').replace(/^(Taco Bell)\b.*$/i, '$1').trim();

const $ = (id) => document.getElementById(id);
const money = (n, d = 0) => n.toLocaleString('en-CA', { style: 'currency', currency: 'CAD', minimumFractionDigits: d, maximumFractionDigits: d });
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

let ALL = [];

function load(rows) {
  // Same orders the popup counts: not cancelled, and something was paid.
  // $0 orders (nothing charged, e.g. a free replacement) aren't spending.
  ALL = rows.filter((r) => !r.cancelled && r.total > 0).map((r) => {
    const when = new Date(r.done || r.placed);
    const placed = r.placed ? new Date(r.placed) : when;
    const mins = r.placed && r.done ? Math.round((Date.parse(r.done) - Date.parse(r.placed)) / 60000) : null;
    const chain = chainOf(r.store);
    return { ...r, when, placedDate: placed, mins, chain, cat: categoryOf(chain) };
  });
  const years = [...new Set(ALL.map((r) => r.when.getFullYear()))].sort((a, b) => b - a);
  $('year').innerHTML = '<option value="all">All years</option>' + years.map((y) => `<option>${y}</option>`).join('');
  // The monthly chart shows one year at a time (latest first) so it stays
  // readable with many years of orders; "All years" is still there.
  $('month-year').innerHTML = years.map((y) => `<option>${y}</option>`).join('') + '<option value="all">All years</option>';
  $('month-year').value = String(years[0]);
  $('empty').classList.add('hidden');
  $('dash').classList.remove('hidden');
  render();
}

// ---- spend by month, for the year picked in its own dropdown
function renderMonthly() {
  const yr = $('month-year').value;
  const rows = yr === 'all' ? ALL : ALL.filter((r) => r.when.getFullYear() === +yr);
  const mkey = (d) => d.getFullYear() * 12 + d.getMonth();
  const byM = new Map();
  for (const r of rows) { const k = mkey(r.when); const m = byM.get(k) || { total: 0, n: 0 }; m.total += r.total; m.n++; byM.set(k, m); }
  let from, to;
  if (yr === 'all') {
    from = Math.min(...rows.map((r) => mkey(r.when)));
    to = Math.max(...rows.map((r) => mkey(r.when)));
  } else {
    // Jan to Dec; the newest year stops at its last month with orders.
    const newest = Math.max(...ALL.map((r) => mkey(r.when)));
    from = +yr * 12;
    to = Math.min(+yr * 12 + 11, newest);
  }
  const months = [];
  for (let k = from; k <= to; k++) months.push({ k, y: Math.floor(k / 12), m: k % 12, ...(byM.get(k) || { total: 0, n: 0 }) });
  drawMonthly(months);
  $('monthly-t').innerHTML = '<tr><th>Month</th><th>Orders</th><th>Spent</th><th>Avg order</th></tr>' +
    months.slice().reverse().map((m) => `<tr><td>${MONTHS[m.m]} ${m.y}</td><td>${m.n}</td><td>${money(m.total, 2)}</td><td>${m.n ? money(m.total / m.n, 2) : '–'}</td></tr>`).join('');
}

function render() {
  const yr = $('year').value;
  const rows = yr === 'all' ? ALL : ALL.filter((r) => r.when.getFullYear() === +yr);
  const total = rows.reduce((s, r) => s + r.total, 0);
  const first = new Date(Math.min(...rows.map((r) => r.when))), last = new Date(Math.max(...rows.map((r) => r.when)));
  const fmtD = (d) => d.toLocaleDateString('en-CA', { month: 'short', day: 'numeric', year: 'numeric' });
  $('range').textContent = `${fmtD(first)} – ${fmtD(last)} · cancelled and $0 orders excluded`;

  // ---- tiles
  const monthsSpan = (last.getFullYear() - first.getFullYear()) * 12 + last.getMonth() - first.getMonth() + 1;
  $('t-total').textContent = money(total);
  $('t-total-f').textContent = `≈ ${money(total / monthsSpan)} per month`;
  $('t-orders').textContent = rows.length.toLocaleString();
  $('t-orders-f').textContent = `≈ ${(rows.length / monthsSpan).toFixed(1)} per month`;
  $('t-avg').textContent = money(total / rows.length, 2);
  const hasBreakdown = rows.some((r) => typeof r.sub === 'number' && r.sub > 0);
  const tips = rows.reduce((s, r) => s + (r.tip || 0), 0);
  $('t-avg-f').textContent = hasBreakdown ? `incl. ${money(tips / rows.length, 2)} tip on average` : '';
  const dm = rows.map((r) => r.mins).filter((m) => m != null && m > 0 && m < 240).sort((a, b) => a - b);
  $('t-del').textContent = dm.length ? `${Math.round(dm.reduce((s, m) => s + m, 0) / dm.length)} min` : '–';
  $('t-del-f').textContent = dm.length ? `median ${dm[dm.length >> 1]} min · from placing to door` : '';

  renderMonthly();

  // ---- yearly (always all years, so the comparison stays visible)
  const byY = {};
  for (const r of ALL) { const y = r.when.getFullYear(); byY[y] = byY[y] || { total: 0, n: 0, months: new Set() }; byY[y].total += r.total; byY[y].n++; byY[y].months.add(r.when.getMonth()); }
  const ys = Object.keys(byY).sort((a, b) => b - a);
  const maxY = Math.max(...ys.map((y) => byY[y].total)) || 1;
  $('yearly').innerHTML = ys.map((y) => hbar(
    `${y}${byY[y].months.size < 12 ? ` <small style="color:var(--ink-2)">(${byY[y].months.size} mo)</small>` : ''}`,
    byY[y].total / maxY, 'var(--s1)', money(byY[y].total), `${byY[y].n} order${byY[y].n === 1 ? '' : 's'}`,
    `<b>${y}</b>${money(byY[y].total, 2)} · ${byY[y].n} orders<br>${byY[y].months.size} months with orders`, String(y) === yr || yr === 'all' ? 1 : 0.35)).join('');
  $('year-note').textContent = 'All years, for comparison. Partial years are marked.';

  // ---- categories
  const byC = new Map();
  for (const r of rows) { const c = byC.get(r.cat) || { total: 0, n: 0, stores: new Map() }; c.total += r.total; c.n++; c.stores.set(r.chain, (c.stores.get(r.chain) || 0) + r.total); byC.set(r.cat, c); }
  const cats = [...byC.entries()].sort((a, b) => b[1].total - a[1].total);
  const maxC = (cats.length && cats[0][1].total) || 1;
  $('cats').innerHTML = cats.map(([cat, c]) => hbar(esc(cat.name), c.total / maxC, cat.color, money(c.total),
    `${Math.round((c.total / total) * 100)}%`, `<b>${esc(cat.name)}</b>${money(c.total, 2)} · ${c.n} orders<br>${Math.round((c.total / total) * 100)}% of spend · avg ${money(c.total / c.n, 2)}`)).join('');
  $('cats-t').innerHTML = '<tr><th>Category</th><th>Restaurants (by spend)</th></tr>' + cats.map(([cat, c]) =>
    `<tr><td>${esc(cat.name)}</td><td style="text-align:left">${[...c.stores.entries()].sort((a, b) => b[1] - a[1]).map(([s]) => esc(s)).join(', ')}</td></tr>`).join('');

  // ---- restaurants
  const byR = new Map();
  for (const r of rows) { const x = byR.get(r.chain) || { total: 0, n: 0, cat: r.cat }; x.total += r.total; x.n++; byR.set(r.chain, x); }
  const rests = [...byR.entries()].sort((a, b) => b[1].total - a[1].total);
  const top = rests.slice(0, 12), maxR = (top.length && top[0][1].total) || 1;
  const shownCats = CATEGORIES.filter((c) => top.some(([, x]) => x.cat === c));
  $('rest-legend').innerHTML = shownCats.map((c) => `<span><i style="background:${c.color}"></i>${esc(c.name)}</span>`).join('');
  $('rests').innerHTML = top.map(([name, x]) => hbar(esc(name), x.total / maxR, x.cat.color, money(x.total), `${x.n} orders`,
    `<b>${esc(name)}</b>${esc(x.cat.name)}<br>${money(x.total, 2)} · ${x.n} orders · avg ${money(x.total / x.n, 2)}`)).join('');
  $('rests-t').innerHTML = '<tr><th>Restaurant</th><th>Category</th><th>Orders</th><th>Spent</th><th>Avg</th></tr>' + rests.map(([name, x]) =>
    `<tr><td>${esc(name)}</td><td>${esc(x.cat.name)}</td><td>${x.n}</td><td>${money(x.total, 2)}</td><td>${money(x.total / x.n, 2)}</td></tr>`).join('');

  // ---- where the money goes
  const sum = (k) => rows.reduce((s, r) => s + (r[k] || 0), 0);
  const parts = [
    { name: 'Food (subtotal)', v: sum('sub'), color: 'var(--m1)', ink: 'var(--m1-ink)' },
    { name: 'Fees', v: sum('fees'), color: 'var(--m2)', ink: 'var(--m2-ink)' },
    { name: 'Tax', v: sum('tax'), color: 'var(--m3)', ink: 'var(--m3-ink)' },
    { name: 'Tip', v: sum('tip'), color: 'var(--m4)', ink: 'var(--m4-ink)' },
  ];
  const gross = parts.reduce((s, p) => s + p.v, 0), disc = sum('disc');
  // Receipts also carry offers ("Special Offer"), credits and fare adjustments
  // that fall outside the groups above. Each receipt sums exactly to what was
  // paid, so the remainder is that line - this keeps the breakdown = paid.
  const other = total - gross - disc;
  if (!hasBreakdown) {
    $('seg').innerHTML = '';
    $('seg-kv').innerHTML = '<span></span><span class="k">These orders have no receipt breakdown. Scan again to see food, fees, tax and tip.</span><span></span>';
  } else {
  $('seg').innerHTML = parts.map((p) => {
    const pct = (p.v / gross) * 100;
    return `<div style="flex:${p.v} 0 0;background:${p.color};color:${p.ink}" data-tip="<b>${p.name}</b>${money(p.v, 2)} · ${pct.toFixed(1)}%">${pct >= 9 ? Math.round(pct) + '%' : ''}</div>`;
  }).join('');
  $('seg-kv').innerHTML = parts.map((p) => `<span><i style="display:inline-block;width:10px;height:10px;border-radius:3px;background:${p.color}"></i></span><span class="k">${p.name}</span><span>${money(p.v, 2)}</span>`).join('') +
    `<span></span><span class="k">Membership discounts</span><span>−${money(Math.abs(disc), 2)}</span>` +
    `<span></span><span class="k">Offers, credits &amp; adjustments</span><span>${other < 0 ? '−' : '+'}${money(Math.abs(other), 2)}</span>` +
    `<span></span><span><b>Paid</b></span><span><b>${money(total, 2)}</b></span>`;
  }

  // ---- heatmap (Mon-first)
  const cnt = Array.from({ length: 7 }, () => new Array(24).fill(0));
  for (const r of rows) { const d = r.placedDate; cnt[(d.getDay() + 6) % 7][d.getHours()]++; }
  const maxH = Math.max(1, ...cnt.flat());
  const ramp = ['var(--q1)', 'var(--q2)', 'var(--q3)', 'var(--q4)', 'var(--q5)', 'var(--q6)', 'var(--q7)'];
  const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
  const hourLbl = (h) => (h === 0 ? '12a' : h < 12 ? h + 'a' : h === 12 ? '12p' : (h - 12) + 'p');
  let html = '<span></span>' + Array.from({ length: 24 }, (_, h) => `<span class="h">${h % 3 === 0 ? hourLbl(h) : ''}</span>`).join('');
  cnt.forEach((row, d) => {
    html += `<span class="d">${DAYS[d]}</span>` + row.map((n, h) => {
      const bg = n ? ramp[Math.min(6, Math.floor((n / maxH) * 6.999))] : 'var(--empty)';
      return `<span class="c" style="background:${bg}" tabindex="0" data-tip="<b>${DAYS[d]} ${hourLbl(h)}–${hourLbl((h + 1) % 24)}</b>${n} order${n === 1 ? '' : 's'}"></span>`;
    }).join('');
  });
  $('heat').innerHTML = html;
  $('heat-scale').innerHTML = `Fewer ${ramp.map((c) => `<span style="background:${c}"></span>`).join('')} More (max ${maxH})`;
}

function hbar(label, frac, color, value, small, tip, opacity = 1) {
  const t = esc(tip);
  return `<div class="name" data-tip="${t}">${label}</div>
    <div class="track" data-tip="${t}"><div class="fill" style="width:${(frac * 100).toFixed(2)}%;background:${color};opacity:${opacity}"></div></div>
    <div class="val" data-tip="${t}">${value} <small>${small}</small></div>`;
}

function drawMonthly(months) {
  const W = 720, H = 240, L = 44, B = 26, T = 8, R = 4;
  const max = Math.max(...months.map((m) => m.total), 1);
  const step = max > 600 ? 200 : max > 300 ? 100 : 50, top = Math.ceil(max / step) * step;
  const y = (v) => T + (H - T - B) * (1 - v / top);
  const bw = (W - L - R) / months.length, gap = Math.min(6, bw * 0.25);
  let s = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Spend by month bar chart">`;
  for (let v = 0; v <= top; v += step) s += `<line class="gridline" x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}"/><text class="tick" x="${L - 6}" y="${y(v) + 4}" text-anchor="end">$${v}</text>`;
  months.forEach((m, i) => {
    const x = L + i * bw + gap / 2, w = bw - gap, h = y(0) - y(m.total);
    const tip = esc(`<b>${MONTHS[m.m]} ${m.y}</b>${money(m.total, 2)} · ${m.n} orders${m.n ? '<br>avg ' + money(m.total / m.n, 2) : ''}`);
    s += `<rect class="hit" x="${L + i * bw}" y="${T}" width="${bw}" height="${H - T - B}" data-tip="${tip}" tabindex="0"/>`;
    if (m.total > 0) s += `<path class="bar" fill="var(--s1)" d="M${x},${y(0)} v${-(h - 4)} a4,4 0 0 1 4,-4 h${w - 8} a4,4 0 0 1 4,4 v${h - 4} z" pointer-events="none"/>`;
    // Label Jan (with year) and every 3rd month; the first bar gets a label only
    // if the next labelled bar is at least 3 bars away, so labels never collide.
    const labelled = (j) => months[j].m === 0 || months.length <= 14 || months[j].m % 3 === 0;
    let nextLabel = i + 1; while (nextLabel < months.length && !labelled(nextLabel)) nextLabel++;
    const firstOk = i === 0 && !labelled(0) && nextLabel - i >= 3;
    if (m.m === 0 || firstOk) s += `<text class="tick" x="${x + w / 2}" y="${H - 8}" text-anchor="middle">${MONTHS[m.m]} ${String(m.y).slice(2)}</text>`;
    else if (labelled(i)) s += `<text class="tick" x="${x + w / 2}" y="${H - 8}" text-anchor="middle">${MONTHS[m.m]}</text>`;
  });
  s += `<line class="baseline" x1="${L}" x2="${W - R}" y1="${y(0)}" y2="${y(0)}"/></svg>`;
  $('monthly').innerHTML = s;
}

// ---- tooltip (hover + keyboard focus)
const tip = $('tip');
function showTip(el, x, y) {
  tip.innerHTML = el.getAttribute('data-tip');
  tip.style.opacity = 1;
  const r = tip.getBoundingClientRect();
  tip.style.left = Math.min(window.innerWidth - r.width - 8, x + 14) + 'px';
  tip.style.top = Math.max(8, y - r.height - 10) + 'px';
}
document.addEventListener('mousemove', (e) => {
  const el = e.target.closest && e.target.closest('[data-tip]');
  if (el) showTip(el, e.clientX, e.clientY); else tip.style.opacity = 0;
});
document.addEventListener('focusin', (e) => {
  const el = e.target.closest && e.target.closest('[data-tip]');
  if (el) { const b = el.getBoundingClientRect(); showTip(el, b.left + b.width / 2, b.top); }
});
document.addEventListener('focusout', () => { tip.style.opacity = 0; });

// ---- loading
$('year').addEventListener('change', () => {
  // Picking a year for the page also points the monthly chart at it.
  if ($('year').value !== 'all') $('month-year').value = $('year').value;
  render();
});
$('month-year').addEventListener('change', renderMonthly);
function readFile(f) {
  f.text().then((t) => { load(JSON.parse(t)); $('partial').classList.add('hidden'); })
    .catch((e) => alert('Could not read that file: ' + e.message));
}
$('file').addEventListener('change', (e) => e.target.files[0] && readFile(e.target.files[0]));
document.addEventListener('dragover', (e) => e.preventDefault());
document.addEventListener('drop', (e) => { e.preventDefault(); if (e.dataTransfer.files[0]) readFile(e.dataTransfer.files[0]); });
// Scan results (see scraper.js) -> the rows load() reads.
function fromScan(orders) {
  return orders.map((o) => ({
    placed: o.placedAt || '',
    done: o.completedAt || o.date,
    store: o.store,
    total: o.total,
    cancelled: o.cancelled,
    items: o.itemList || (o.items ? o.items.split('; ') : []),
    sub: o.subtotal, tax: o.tax, fees: o.fees, disc: o.discounts, tip: o.tip,
    ful: o.fulfillment || '',
  }));
}

function showScan(scan) {
  const orders = scan && scan.state === 'done' && scan.result ? scan.result.orders : [];
  if (!orders.length) { if (!ALL.length) $('empty').classList.remove('hidden'); return; }
  const when = new Date(scan.finishedAt).toLocaleString('en-CA', { dateStyle: 'medium', timeStyle: 'short' });
  if (scan.result.stopped) {
    const oldest = new Date(Math.min(...orders.map((o) => Date.parse(o.date))));
    $('partial').innerHTML = `<b>Partial scan</b>: ${scan.result.stopReason === 'tab-closed' ? 'the Uber Eats tab was closed' : scan.result.stopReason === 'page-left' ? 'the Uber Eats tab went to another page' : 'you stopped it'}, so this shows only your ${orders.length} orders since ${oldest.toLocaleDateString('en-CA', { dateStyle: 'medium' })}. Scan again for your full history. · Scanned ${esc(when)}`;
    $('partial').classList.remove('hidden');
  } else {
    $('partial').classList.add('hidden');
  }
  load(fromScan(orders));
}

if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.local) {
  chrome.storage.local.get('scan').then(({ scan }) => showScan(scan));
  // A new scan finished (or was stopped) while this tab is open: redraw.
  chrome.storage.onChanged.addListener((changes, area) => {
    const scan = area === 'local' && changes.scan && changes.scan.newValue;
    if (scan && scan.state === 'done') showScan(scan);
  });
} else {
  $('empty').classList.remove('hidden');
}
