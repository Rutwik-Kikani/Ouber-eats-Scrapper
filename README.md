# Uber Eats Spending Tracker

A small Chrome add-on that shows how much you've spent on Uber Eats: by year, by month, by restaurant and by type of food.

It reads your past orders from the Uber Eats website while you're signed in, then shows the totals and a dashboard with charts. You don't type a password, and nothing leaves your computer.

## How it's useful to you
- **See the real total.** Find out what Uber Eats has cost you this year, this month, or ever.
- **Spot your habits.** See which restaurants and foods you spend the most on, and which days and hours you order most.
- **See where the money goes.** Find out how much went to the food itself, and how much to fees, tax and tips, minus discounts.
- **Keep a record.** Download every order as a spreadsheet (CSV) for Excel or Google Sheets, for budgeting or expense reports.

## Set it up (one time, about 1 minute)
1. Download this project and unzip it, if you haven't already.
2. In Chrome, go to `chrome://extensions`.
3. Turn on **Developer mode** (switch at the top right).
4. Click **Load unpacked** and choose the `extension` folder inside this project.
5. Optional: click the puzzle-piece icon in Chrome's toolbar and pin **Uber Eats Spending Tracker** so its icon is always visible.

## Use it
1. Sign in to https://www.ubereats.com in Chrome.
2. Click the add-on's icon, then **Scan my orders**.
   - It opens your Uber Eats orders page if you're not on it already.
   - It takes about 2 minutes for 500 orders. You can close the small window and keep browsing; just leave the Uber Eats tab open.
3. When it's done, the **dashboard opens in a new tab** with your charts, and the icon shows a green ✓.

**Buttons in the small window:**
- **Stop:** ends the scan early. You still get the orders it read so far (your most recent ones), marked "Partial scan".
- **Scan again:** starts a fresh, full scan.
- **Download CSV:** saves every order as a spreadsheet.
- **Open dashboard:** brings the dashboard back if you closed it.
- **Include cancelled:** adds cancelled orders to the totals.

## What the dashboard shows
- Total spent, number of orders, average order and average delivery time.
- Spending per month (pick the year from its own dropdown) and per year.
- Spending by type of food (Indian, pizza, coffee and so on) and your top restaurants.
- Where the money goes: food, fees, tax, tip and discounts.
- When you order: busiest days and hours.

Use the year dropdown at the top to look at one year. Every chart can also be shown as a table.

## What's in the spreadsheet (CSV)
One row per order:
- **When:** order date, when you placed it, when it arrived, and how many minutes it took.
- **What:** restaurant, its address, the items and how many.
- **Cost:** food, tax, fees, discounts, tip, other offers or adjustments, and the total you paid. Each row adds up to the total.
- **Other:** delivery type, whether it was cancelled, and the order number.

## Your privacy
- It only reads your order list. It never opens individual orders.
- It never collects your delivery address, the driver's name or your payment details.
- Your orders are kept inside Chrome on your computer. Nothing is uploaded or sent anywhere.
- It only has access to ubereats.com.

## If something goes wrong
- **"Please Login and open the orders !!":** sign in to Uber Eats in Chrome, open your Orders page, and scan again.
- **Numbers look out of date:** click **Scan again**.
- **After updating the files:** go to `chrome://extensions` and click the reload arrow (↻) on the add-on.

## Good to know
- Built for the Canadian Uber Eats site (ubereats.com/ca), so amounts are in dollars.
- Restaurants are sorted into food types by name. One it doesn't recognize goes into "Desserts & other". To fix that, add its name to the list at the top of `extension/dashboard.js`.
- The `test_data/` folder is kept out of git, so order data you keep there never gets uploaded to GitHub by accident. Keep downloaded CSV files there or outside this project.
