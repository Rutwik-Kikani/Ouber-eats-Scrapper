// Runs the scan so it survives the popup closing. State lives in
// chrome.storage.local under "scan":
//   { id, state: 'running' | 'done' | 'error', n, stopping, stoppingAt, startedAt, finishedAt, result, error }
// result.stopped = true means the scan ended early and result holds a partial
// list; result.stopReason says why: missing = the user pressed Stop,
// 'tab-closed' = the Uber Eats tab was closed, 'page-left' = it went to another page.
//
// Every write goes through one queue (writeScan), so two writes can't
// interleave their read and write and put an old state back. Progress and
// "stopping" updates only apply while that same scan is still running: a late
// one can't turn a finished scan back into "Stopping…".
importScripts('scraper.js');

const ORDERS_URL = 'https://www.ubereats.com/ca/orders';
const ORDERS_RE = /^https:\/\/www\.ubereats\.com\/[^?#]*orders/;
const UBER_RE = /^https:\/\/www\.ubereats\.com\//;
const LOGIN_MSG = 'Please Login and open the orders !!';
const STOPPED_EMPTY_MSG = 'Scan stopped before any orders were read.';
const TAB_GONE_EMPTY_MSG = 'The Uber Eats tab was closed before any orders were read. Click Scan again.';
const SLOW_LOAD_MSG = 'The Uber Eats orders page took too long to load. Click Scan again.';
const LOAD_TIMEOUT_MS = 30000;
let running = false;
let scanTabId = null;
let scanId = 0;
let stopRequested = false;
// Orders sent along with each progress message. If the Uber Eats tab goes away
// mid-scan, the scan's own result is lost with it; these are kept instead.
let partial = [];

let writeQueue = Promise.resolve();
// update(scan) returns the new state, or undefined to leave it unchanged.
function writeScan(update) {
  writeQueue = writeQueue.then(async () => {
    const { scan } = await chrome.storage.local.get('scan');
    const next = update(scan);
    if (next) await chrome.storage.local.set({ scan: next });
  }).catch(() => {});
  return writeQueue;
}
const setScan = (patch) => writeScan((scan) => ({ ...(scan || {}), ...patch }));
// Only while scan `id` is still running.
const patchRunning = (id, patch) =>
  writeScan((scan) => (scan && scan.id === id && scan.state === 'running' ? { ...scan, ...patch } : undefined));

class StoppedEarly extends Error {}
class TabGone extends Error {}

async function stopScan() {
  if (!running) {
    // Nothing running here (e.g. Chrome restarted this worker mid-scan):
    // clear the stale "running" state so the popup isn't stuck.
    await writeScan((scan) => (scan && scan.state === 'running'
      ? { ...scan, state: 'error', stopping: false, finishedAt: Date.now(), error: STOPPED_EMPTY_MSG } : undefined));
    return;
  }
  stopRequested = true;
  await patchRunning(scanId, { stopping: true, stoppingAt: Date.now() });
  // The scan runs in the page's main world and checks this flag before each page.
  if (scanTabId != null) {
    await chrome.scripting.executeScript({
      target: { tabId: scanTabId },
      world: 'MAIN',
      func: () => {
        window.__uberSpendStop = true;
        if (window.__uberSpendAbort) window.__uberSpendAbort(); // cancel the page being fetched
      },
    }).catch(() => {}); // tab gone or not injected yet: the checks below catch it
  }
}

// Resolves once the tab has finished loading. Rejects if the tab is closed
// meanwhile, or if loading takes too long, so a scan can never wait forever.
// checkNow: the page may already have finished (a tab just created).
function waitForLoad(tabId, checkNow = false) {
  return new Promise((resolve, reject) => {
    const finish = (fn, arg) => {
      clearTimeout(timer);
      chrome.tabs.onUpdated.removeListener(onUpdated);
      chrome.tabs.onRemoved.removeListener(onRemoved);
      fn(arg);
    };
    const onUpdated = (id, info) => { if (id === tabId && info.status === 'complete') finish(resolve); };
    const onRemoved = (id) => { if (id === tabId) finish(reject, new TabGone(TAB_GONE_EMPTY_MSG)); };
    const timer = setTimeout(() => finish(reject, new Error(SLOW_LOAD_MSG)), LOAD_TIMEOUT_MS);
    chrome.tabs.onUpdated.addListener(onUpdated);
    chrome.tabs.onRemoved.addListener(onRemoved);
    if (checkNow) {
      chrome.tabs.get(tabId).then((t) => { if (t.status === 'complete') finish(resolve); },
        () => finish(reject, new TabGone(TAB_GONE_EMPTY_MSG)));
    }
  });
}

// Chrome's wording when the page a script runs in goes away mid-run.
const PAGE_GONE_RE = /frame with id \d+ (was|is) removed|tab was closed|no tab with id|page.*(closed|navigated|unloaded)/i;

async function startScan(tabId) {
  if (running) return;
  let dashboardOpened = false;
  running = true;
  scanTabId = tabId;
  stopRequested = false;
  partial = [];
  const id = ++scanId;
  await writeScan(() => ({ id, state: 'running', n: 0, startedAt: Date.now() }));
  chrome.action.setBadgeText({ text: '…' });
  chrome.action.setBadgeBackgroundColor({ color: '#666' });
  try {
    let tab = await chrome.tabs.get(tabId);
    if (!ORDERS_RE.test(tab.url || '')) {
      if (UBER_RE.test(tab.url || '')) {
        // Already on Uber Eats: just go to the orders page in this tab.
        const loaded = waitForLoad(tab.id);
        loaded.catch(() => {}); // handled below; avoids an unhandled rejection if update throws
        await chrome.tabs.update(tab.id, { url: ORDERS_URL });
        await loaded;
      } else {
        // Any other site (or one we can't see): leave it alone and open the
        // orders page in a new tab right next to it.
        tab = await chrome.tabs.create({ url: ORDERS_URL, windowId: tab.windowId, index: tab.index + 1 });
        scanTabId = tab.id;
        await waitForLoad(tab.id, true);
      }
      await new Promise((r) => setTimeout(r, 2500)); // let the list render
    }
    // Signed out, Uber redirects to its login site, which this extension
    // can't (and shouldn't) read: tab.url is then hidden or points elsewhere.
    if (stopRequested) throw new StoppedEarly(STOPPED_EMPTY_MSG); // stopped while the page loaded
    if (!ORDERS_RE.test((await chrome.tabs.get(tab.id)).url || '')) throw new Error(LOGIN_MSG);
    await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ['relay.js'] });
    const [{ result }] = await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      world: 'MAIN',
      func: scrapeUberEatsOrders,
    });
    if (result && result.stopped && !result.orders.length) throw new StoppedEarly(STOPPED_EMPTY_MSG);
    if (!result || !result.orders.length) throw new Error(LOGIN_MSG);
    delete result.sample;
    await setScan({ state: 'done', stopping: false, finishedAt: Date.now(), result });
    chrome.action.setBadgeText({ text: '✓' });
    chrome.action.setBadgeBackgroundColor({ color: '#06c167' });
    dashboardOpened = await openDashboard(tab.id);
  } catch (e) {
    const scannedTab = scanTabId;
    const tabClosed = scannedTab == null || await chrome.tabs.get(scannedTab).then(() => false, () => true);
    const pageGone = e instanceof TabGone || tabClosed || PAGE_GONE_RE.test(e.message || '');
    if (pageGone && !(e instanceof StoppedEarly) && partial.length) {
      // The Uber Eats tab was closed or left mid-scan: keep what was read so far, like Stop.
      const result = { source: 'api', orders: partial, stopped: true, stopReason: tabClosed ? 'tab-closed' : 'page-left' };
      await setScan({ state: 'done', stopping: false, finishedAt: Date.now(), result });
      chrome.action.setBadgeText({ text: '✓' });
      chrome.action.setBadgeBackgroundColor({ color: '#06c167' });
      dashboardOpened = await openDashboard(tabClosed ? null : scannedTab);
    } else {
      // Chrome's "Cannot access contents of the page ... must request permission"
      // means the tab isn't on ubereats.com (e.g. the login page).
      const quiet = e instanceof StoppedEarly || (pageGone && !stopRequested);
      const msg = e instanceof StoppedEarly ? e.message
        : pageGone ? (stopRequested ? STOPPED_EMPTY_MSG : TAB_GONE_EMPTY_MSG)
        : /cannot access|must request permission/i.test(e.message) ? LOGIN_MSG : e.message;
      await setScan({ state: 'error', stopping: false, finishedAt: Date.now(), error: msg });
      chrome.action.setBadgeText({ text: quiet || stopRequested ? '' : '!' });
      chrome.action.setBadgeBackgroundColor({ color: '#d33' });
    }
  } finally {
    running = false;
    scanTabId = null;
    partial = [];
  }
  // With results, the dashboard tab is the "done" signal. Otherwise (error, or
  // stopped before any orders) bring the popup back to say why. Chrome only
  // allows that while a Chrome window is focused; else the badge is the signal.
  if (dashboardOpened) return;
  try { await chrome.action.openPopup(); } catch (e) { /* badge stays */ }
}

// The dashboard tab, if one is open. Asks Chrome which tabs are showing this
// extension's dashboard page right now, so a tab that has since moved on to
// another website is never mistaken for it.
const DASHBOARD_URL = chrome.runtime.getURL('dashboard.html');
async function findDashboardTab() {
  if (!chrome.runtime.getContexts) return null; // Chrome older than 116: just open a new one
  const contexts = await chrome.runtime.getContexts({ contextTypes: ['TAB'] });
  const c = contexts.find((x) => x.tabId >= 0 && (x.documentUrl || '').startsWith(DASHBOARD_URL));
  return c ? chrome.tabs.get(c.tabId).catch(() => null) : null;
}

// Opens the dashboard next to `nextToTabId` (or in the current window), or
// brings an already open dashboard tab forward (it redraws itself from
// storage). Returns true if a dashboard tab is showing.
async function openDashboard(nextToTabId) {
  try {
    const open = await findDashboardTab();
    if (open) {
      await chrome.tabs.update(open.id, { active: true });
      await chrome.windows.update(open.windowId, { focused: true });
      return true;
    }
  } catch (e) { /* fall through: open a new one */ }
  try {
    const at = nextToTabId != null ? await chrome.tabs.get(nextToTabId).catch(() => null) : null;
    await chrome.tabs.create({
      url: DASHBOARD_URL,
      ...(at ? { windowId: at.windowId, index: at.index + 1 } : {}),
    });
    return true;
  } catch (e) {
    return false;
  }
}

chrome.runtime.onMessage.addListener((msg, sender) => {
  if (msg.type === 'openDashboard') openDashboard(msg.tabId);
  else if (msg.type === 'start') startScan(msg.tabId);
  else if (msg.type === 'stop') stopScan();
  // Progress arrives every page (~2s), which also keeps this worker alive.
  // A late one (after the scan finished) is dropped by patchRunning.
  else if (msg.type === 'progress' && sender.tab && running && sender.tab.id === scanTabId) {
    if (Array.isArray(msg.orders)) partial.push(...msg.orders);
    patchRunning(scanId, { n: msg.n });
  }
});
