# Ouber-Scrapper
Shows how much you spend on Uber Eats, grouped by year and month, using your signed-in Chrome session. It never opens individual orders: it only reads the orders list.

## Why a Chrome extension and not a console program
- **Your session is already there.** The extension runs inside the Chrome where you're signed in, so it needs no login, cookies or password.
- **A console program can't easily borrow that session.** Chrome 127+ on Windows encrypts cookies so other apps can't read them, and Chrome 136+ blocks remote-debugging (Puppeteer/Playwright) on your normal profile. A console app would need its own browser profile and a separate login, plus 2FA.
- **It reads only the list.** It calls the same JSON endpoint the orders page uses (`/_p/api/getPastOrdersV1`, ~10 orders per page, paged by the last order's UUID). Uber answers each page in about 2–3 seconds, so ~500 orders take about 2 minutes. If that endpoint changes, it falls back to reading the rendered list and clicking "Show more".

## Install (one time)
1. Open `chrome://extensions`
2. Turn on **Developer mode** (top right)
3. Click **Load unpacked** and pick the `extension/` folder

## Use
1. Click the extension icon, then **Scan my orders**. It opens https://www.ubereats.com/ca/orders if you aren't on it. The scan runs in the background, so you can close the popup and keep browsing (leave the Uber Eats tab open). When it finishes, the popup reopens if Chrome is in front, and the icon shows a green ✓ either way. Reopen the popup any time to see progress or the last results.
2. You get totals per year (expand each year for months, order counts and averages) plus an all-time total.
3. **Download CSV** saves every order for Excel or Sheets, with these columns:

   | Column | Meaning |
   |---|---|
   | `date` | Day the order was delivered (local time) |
   | `placed_at` / `delivered_at` | When you placed it and when it was delivered, `YYYY-MM-DD HH:MM` local time |
   | `delivery_minutes` | Minutes from placing to delivery (blank for cancelled or never-completed orders) |
   | `store` / `branch` | Restaurant name and that location's address |
   | `items` | `1× Name; 2× Name` (calorie tags removed; item prices left out because they exclude add-ons and don't sum to the subtotal) |
   | `total` | What you paid, as shown on the orders list |
   | `currency`, `cancelled`, `order_id` | |

Cancelled orders are excluded unless you tick "include cancelled".

## Dashboard
`dashboard/index.html` is a local spending dashboard: monthly and yearly spend, spend by food category, top restaurants, where the money goes (food, fees, tax, tip, discounts) and when you order. It has a year filter, a table view under each chart, and light and dark mode.

To refresh it:
1. In the extension, scan, then click **Export for dashboard**. It saves `ubereats-dashboard-data.json`, with every order and its receipt breakdown.
2. Open `dashboard/index.html` in Chrome and click **Load data file…**, or drop the file onto the page.

The dashboard also loads `dashboard/data.local.js` on its own if that file exists (`window.UBER_ORDERS = [...]`). Both that file and the export are git-ignored, so your order data stays out of git. An export from a stopped scan covers only your most recent orders.

Restaurants are grouped into categories by name (`CATEGORIES` at the top of the script). A new restaurant that matches no pattern lands in "Desserts & other", so add it to the right pattern there.
