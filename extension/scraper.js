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
  // Progress goes to the page window; relay.js forwards it to the background worker.
  // It carries the orders of each new page too, so if this tab is closed
  // mid-scan the background worker still has what was read so far.
  const progress = (n, orders) => window.postMessage({ source: 'uber-spend', type: 'progress', n, orders }, '*');
  // The Stop button (background.js -> stopScan) sets this flag and cancels the
  // request in flight, so the scan returns what it has read so far at once.
  window.__uberSpendStop = false;
  const abortCtl = new AbortController();
  window.__uberSpendAbort = () => abortCtl.abort();
  const stopRequested = () => window.__uberSpendStop === true;
  let stopped = false;

  // fareInfo.totalPrice is the amount shown on the list, in cents (2210 = $22.10).
  // Dates are UTC ISO strings; they're grouped in local time in the popup.
  const mapOrder = (o) => {
    const b = o.baseEaterOrder || {};
    // totalPrice can carry float noise (2400.999), so round to whole cents
    const cents = Math.round(Number(o.fareInfo && o.fareInfo.totalPrice));
    const s = o.storeInfo || {};
    // Placed = the CREATED state change; delivered = completedAt.
    const created = (b.orderStateChanges || []).find((x) => x.type === 'CREATED');
    const placedAt = created ? created.stateChangeTime : '';
    const deliveryMinutes = placedAt && b.completedAt && !b.isCancelled
      ? Math.round((Date.parse(b.completedAt) - Date.parse(placedAt)) / 60000) : null;
    // "2× Name" per item; calorie tags like "[270.0 Cals]" dropped. Item prices
    // are left out: they exclude customizations, so they don't add up.
    const itemList = ((b.shoppingCart && b.shoppingCart.items) || [])
      .map((i) => `${i.quantity}× ${String(i.title || '').replace(/\s*[\[(][^\])]*cals?[\])]/gi, '').trim()}`);
    const a = (s.location && s.location.address) || {};
    // Receipt breakdown (dollars), grouped by checkoutInfo key. Lines outside
    // these groups (offers, credits, adjustments) make up the rest of total.
    const ci = (o.fareInfo && o.fareInfo.checkoutInfo) || [];
    const part = (re) => Math.round(ci.filter((c) => re.test(c.key || '')).reduce((t, c) => t + (Number(c.rawValue) || 0), 0) * 100) / 100;
    return {
      id: b.uuid || '',
      date: b.completedAt || b.lastStateChangeAt || '',
      placedAt,
      deliveryMinutes,
      store: (s.title || '').trim(),
      branch: a.eaterFormattedAddress || [a.address1, a.city].filter(Boolean).join(', '),
      items: itemList.join('; '),
      itemList,
      total: Number.isFinite(cents) ? cents / 100 : null,
      currency: b.currencyCode || 'CAD',
      cancelled: !!b.isCancelled,
      completedAt: b.completedAt || '',
      fulfillment: b.fulfillmentType || '',
      subtotal: part(/^eats_fare\.subtotal$/),
      tax: part(/^eats\.tax\.base$/),
      fees: part(/^eats\.mp\.charges\./),
      discounts: part(/^eats\.mp\.discounts\./),
      tip: part(/^eats_fare\.tip$/),
    };
  };
  const isValid = (o) => o.total != null && !isNaN(Date.parse(o.date));

  // ---------- Strategy 1: API used by the orders list ----------
  try {
    const raw = [];
    const seen = new Set();
    const locale = (location.pathname.match(/^\/([a-z]{2})(\/|$)/) || [])[1] || 'ca';
    // Pages of ~10 orders. The page itself asks for the next page by sending
    // the UUID of the last order it has (paginationData.nextCursor is ignored).
    let last = '';
    for (let page = 0; page < 2000; page++) {
      if (stopRequested()) { stopped = true; break; }
      let json;
      try {
        const res = await fetch('/_p/api/getPastOrdersV1?localeCode=' + locale, {
          method: 'POST',
          credentials: 'include',
          headers: { 'content-type': 'application/json', 'x-csrf-token': 'x' },
          body: JSON.stringify({ lastWorkflowUUID: last }),
          signal: abortCtl.signal,
        });
        if (!res.ok) throw new Error('HTTP ' + res.status);
        json = await res.json();
      } catch (e) {
        if (stopRequested()) { stopped = true; break; } // cancelled by Stop: keep what we have
        throw e;
      }
      const data = json.data || {};
      const map = data.ordersMap || {};
      const ids = data.orderUuids || Object.keys(map);
      const fresh = [];
      for (const id of ids) {
        if (seen.has(id) || !map[id]) continue;
        seen.add(id);
        raw.push(map[id]);
        fresh.push(map[id]);
      }
      if (!ids.length || !fresh.length) break;
      last = ids[ids.length - 1];
      let mapped = [];
      try { mapped = fresh.map(mapOrder).filter(isValid); } catch (e) { /* unknown shape: the final check reports it */ }
      progress(raw.length, mapped);
    }
    if (!raw.length && stopped) return { source: 'api', orders: [], stopped };
    if (!raw.length) throw new Error('API returned no orders');

    const orders = raw.map(mapOrder);
    const valid = orders.filter(isValid);
    if (valid.length < orders.length * 0.8) throw new Error('API response shape not recognized');
    return { source: 'api', orders: valid, skipped: orders.length - valid.length, stopped, sample: raw[0] };
  } catch (e) {
    errors.push('API: ' + e.message);
  }
  if (stopRequested()) return { source: 'none', orders: [], stopped: true, errors };

  // ---------- Strategy 2: read the rendered list ----------
  if (!/\/orders/.test(location.pathname)) {
    return { source: 'none', orders: [], errors: errors.concat('Not on the orders page') };
  }
  for (let i = 0; i < 300; i++) {
    if (stopRequested()) { stopped = true; break; } // parse what's loaded so far
    const btn = [...document.querySelectorAll('button, a')].find((el) => /^\s*(show|load|see) more\s*$/i.test(el.textContent));
    if (!btn) break;
    btn.click();
    progress(null); // fallback: count unknown until the list is parsed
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
  return { source: 'dom', orders, errors, stopped };
}
