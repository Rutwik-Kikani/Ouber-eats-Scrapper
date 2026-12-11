# Uber Eats Spending Tracker

A Chrome add-on that shows how much you've spent on Uber Eats, with simple charts. It reads your past orders while you're signed in to Uber Eats. You don't enter a password, and your data never leaves your computer.

## What you get
- **Your totals:** spending per year and per month.
- **Your habits:** top restaurants, favourite food types, and the days and times you order most.
- **Where the money goes:** food vs. fees, tax and tips, minus discounts.
- **A spreadsheet:** every order in a CSV file for Excel or Google Sheets.

## Set it up (once)
1. In Chrome, open `chrome://extensions`.
2. Turn on **Developer mode** (top right).
3. Click **Load unpacked** and pick the `extension` folder from this project.
4. Optional: pin the add-on from Chrome's puzzle-piece menu so its icon is always visible.

## Use it
1. Sign in to ubereats.com in Chrome.
2. Click the add-on's icon, then **Scan my orders**. It takes about 2 minutes. You can keep browsing; just leave the Uber Eats tab open.
3. When it's done, your dashboard opens in a new tab.

In the add-on's small window:
- **Stop** ends the scan early and keeps the orders read so far.
- **Download CSV** saves your orders as a spreadsheet.
- **Open dashboard** reopens the charts.

## Privacy
It only reads your order list on ubereats.com. It doesn't collect your address, payment details or the driver's name, and nothing is uploaded.

## Problems?
- **"Please Login and open the orders !!":** sign in to Uber Eats, open your Orders page, and scan again.
- **Changed the files?** Click the reload arrow (↻) on the add-on in `chrome://extensions`.

Made for the Canadian Uber Eats site (amounts in dollars).
