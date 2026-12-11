# <img src="extension/icons/icon128.png" alt="" width="40" align="top"> uberEats_Money_Motion

A Chrome add-on that shows how much you've spent on Uber Eats. It reads your past orders while you're signed in. No password needed, and nothing leaves your computer.

![Dashboard overview](docs/dashboard-overview.png)

## Install (once)
1. Open `chrome://extensions` in Chrome.
2. Turn on **Developer mode** (top right).
3. Click **Load unpacked** and pick this project's `extension` folder.

## Use
1. Sign in at [ubereats.com](https://www.ubereats.com/ca/orders).
2. Click the add-on's icon, then **Scan my orders**. It takes about 2 minutes, and you can close the small window meanwhile.
3. When it's done, the dashboard opens in a new tab.

<img src="docs/popup.png" alt="The add-on's window with totals by year and month" width="380">

In the small window:
- **Stop** ends the scan early and keeps what's read so far.
- **Download CSV** saves every order as a spreadsheet.
- **Open dashboard** reopens the charts.

## What the dashboard shows
Spending by month and year, food types, top restaurants, food vs. fees, tax and tips, and when you order most.

![Food types, restaurants, where the money goes, and order times](docs/dashboard-habits.png)

## Problems?
- **"Please Login and open the orders !!":** sign in, open your Orders page, and scan again.
- **Changed the files?** Click the reload arrow (↻) on the add-on in `chrome://extensions`.

Made for the Canadian Uber Eats site (amounts in dollars).
