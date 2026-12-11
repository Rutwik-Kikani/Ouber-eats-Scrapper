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
1. Click the extension icon, then **Scan my orders**. It opens https://www.ubereats.com/ca/orders if you aren't on it. The scan runs in the background, so you can close the popup and keep browsing (leave the Uber Eats tab open). When it finishes, or you press **Stop** after some orders were read, the dashboard opens in a new tab next to the Uber Eats tab (or an open dashboard tab comes forward and redraws), and the icon shows a green ✓. If the scan fails, the popup reopens instead to say why. Reopen the popup any time to see progress or the last results.
2. You get totals per year (expand each year for months, order counts and averages) plus an all-time total.
3. **Download CSV** saves every order for Excel or Sheets, with these columns:

   | Column | Meaning |
   |---|---|
   | `date` | Day the order was delivered (local time) |
   | `placed_at` / `delivered_at` | When you placed it and when it was delivered, `YYYY-MM-DD HH:MM` local time |
   | `delivery_minutes` | Minutes from placing to delivery (blank for cancelled or never-completed orders) |
   | `store` / `branch` | Restaurant name and that location's address |
   | `items` | `1× Name; 2× Name` (calorie tags removed; item prices left out because they exclude add-ons and don't sum to the subtotal) |
   | `item_count` | Total quantity across the items |
   | `subtotal`, `tax`, `fees`, `membership_discounts`, `tip` | The receipt breakdown. Fees include service and delivery fees and their taxes; discounts are negative |
   | `offers_and_adjustments` | Everything else on the receipt (offers, credits, adjustments), so each row adds up to `total` |
   | `total` | What you paid, as shown on the orders list |
   | `fulfillment` | Uber's delivery type, e.g. `DELIVERY` |
   | `currency`, `cancelled`, `order_id` | |

   The breakdown columns are blank if the scan fell back to reading the page's list instead of Uber's data.

Cancelled orders are excluded unless you tick "include cancelled".

## Dashboard
The extension's dashboard page (`extension/dashboard.html`) shows your last scan: monthly and yearly spend, spend by food category, top restaurants, where the money goes (food, fees, tax, tip, discounts) and when you order. It has a year filter, a table view under each chart, and light and dark mode.

- It opens by itself when a scan finishes or is stopped with orders, and redraws if you scan again while it's open. A stopped scan is marked **Partial scan**.
- **Spend by month** shows one year at a time (the latest first), with its own year dropdown, so it stays readable with many years of orders. Picking a year at the top of the page also switches it.
- **Open dashboard** in the popup brings it back after you close it.
- **Load data file…** still opens a saved `ubereats-dashboard-data.json`.

Your order data stays in Chrome's extension storage; nothing is uploaded, and data files are git-ignored.

Restaurants are grouped into categories by name (`CATEGORIES` at the top of `extension/dashboard.js`). A new restaurant that matches no pattern lands in "Desserts & other", so add it to the right pattern there.
