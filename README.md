# Budgeto

> **🚧 Work in progress.** Budgeto is not finished. Some things can break or change.

## What is this?

Budgeto is a notebook for your money. It runs in your web browser and uses Philippine pesos (₱).

- When you get money, you write it down as **Income**.
- When you spend money, you write it down as **Expense**.
- Budgeto adds the numbers and shows how much is left.
- It also shows where your money went, such as food, transport, or rent.

## How to use it

1. Download all the files into one folder.
2. Open `index.html` in your web browser.
3. On first use, Budgeto asks what you want:
   - **Try sample data** — example entries to look around with.
   - **Start fresh** — an empty notebook.
4. Type an amount and a short description.
5. Click **Add expense** or **Add income**.

The menu in the header (a hamburger button on small screens) jumps between the page sections: Overview, Add entry, Insights, and Transactions.

On a phone, a round **Add** button floats at the bottom-right of the screen. It jumps straight to the entry form from anywhere, and it hides itself while the form is already on screen so it never covers other controls.

## Reading the numbers

- **Money in** — everything you recorded as income.
- **Money out** — your real spending. Money you put into savings is *not* counted here.
- **Saved** — money you moved into savings (the "Savings / Ipon" category), shown on its own.
- **Balance** = Money in − Money out − Saved. Saving doesn't change how the balance is computed — it just isn't called "spent" anymore.

The **Income kept** meter splits the month's income into Spent, Saved, and Kept, and the percentage next to it is the kept share. The "Where the money went" list shows spending only; savings has its own number above.

## Rent every month: repeating entries

Tick **Repeat monthly** when you add rent, salary, or any bill that comes back every month. Budgeto fills in each month's entry automatically — including the months already gone by, the moment you add it. It never creates the same entry twice: a month is skipped if you already logged that entry yourself, and deleting one month keeps it deleted. Editing or deleting a repeating entry only touches that month.

## Staying on track: monthly limits

Every category in "Where the money went" has a small gauge button. Tap it to set a **monthly limit** for that category. The bar turns amber when you reach 80% of the limit and red when you pass it, and the row shows your spending as a percentage of the limit. Limits are kept in this browser and apply per month.

## Ipon with a plan: savings goals

Under the six-month chart you can add **savings goals** — a name and a target amount. Savings deposits from the goal's start month onward count toward it, and the bar fills as you get close. When you reach the goal, Budgeto tells you: *Abot na!*

## Your currency, your dates

The gear button in the header opens **Settings**. Pick a currency (peso is the default) and a date format (month-first or day-first). Switching currency **only changes the symbol** — your amounts are not converted and stay exactly as they are. The date format also decides how Budgeto reads ambiguous dates from CSV files like `05/03/2026`.

## Install it, use it offline

Open the published website once and you can install Budgeto as an app (from your browser's address bar or menu). It then works offline: the app, fonts, and icons are kept on your device, and updates are fetched the next time you are online. None of this touches a copy opened straight from a folder — that one always works as-is.

The fonts are stored in this repository, so the page contacts no one: no Google, no servers, no accounts.

## Fixing a mistake: edit an entry

Every transaction row has a pencil button next to the trash button. Click it to change the type, amount, category, date, or description. The same rules apply as when adding: the amount must be more than 0 with up to 2 decimals, the description is required, and the date must be between 2000 and 2100.

- The entry keeps its place and history in your ledger (its internal id and creation time never change).
- **Cancel** closes the dialog without saving.
- After saving, an **Undo** button appears for a few seconds and puts the old values back.

## Keeping a copy: backup, restore, and CSV

| Button | What it does |
|---|---|
| **Export CSV** | Spreadsheet-friendly copy for reading in Excel or Sheets. |
| **Download backup** | A JSON file made for putting your data back into Budgeto. |
| **Import CSV** | Read a CSV file that Budgeto's own **Export CSV** made. |
| **Restore backup** | Put a Budgeto backup file back in. |
| **Reset data** | Erase everything in this browser. Asks first. |

### What goes into a backup or export

- The JSON backup has a `version` number (currently `1`), the export time, and every entry with its id, type, amount, category, date, description, and creation time.
- **Sample entries never appear in a backup or a CSV export.** They are just for looking around.
- If you only have sample entries, Budgeto tells you there is nothing real to export yet.

### Restoring or importing

Budgeto always shows a **preview before anything is written**: how many entries will be added, and each row it will skip with the reason (bad date, bad amount, unknown type, or a duplicate).

- **Duplicate protection:** a row that matches an entry already in your ledger — or one that appears twice in the same file — is skipped, never added twice.
- Unknown category names are placed in **Other** and counted in the preview.
- The savings category used to be called "Savings & IP Fund"; older export files with that name still import into the same category.
- The CSV import understands the file that **Export CSV** makes, including the `'` mark Budgeto adds in front of text a spreadsheet could read as a formula (`=sum` becomes `'=sum` in the file; the mark is removed again on import). Dates like `2026-12-30`, `2026/12/30`, and `12/30/2026` are understood.
- You choose: **Add to current** (keeps what you have) or **Replace all**.
  - Before a replace, Budgeto keeps a safety copy of your current ledger in this browser (`budgeto.transactions.v1.backup`), and offers **Undo** right after, in case you change your mind.
  - Sample entries are always kept by a replace; they are never written over.

## Where your data lives

Your entries stay in your browser, on your device. Budgeto has no accounts and no server.

- `budgeto.transactions.v1` — your entries. Amounts are stored as **whole centavos** (₱1,420.50 is saved as `142050`), so the app never loses centavos to decimal rounding.
- `budgeto.prefs.v1` — your choices (theme, first-use answer, last saved time).
- `budgeto.transactions.v1.backup` — a safety copy: your data as it was before Budgeto changed its storage format, before a replace, or when Budgeto repairs damaged data.

Older data (decimal pesos, schema version 1) upgrades automatically the first time the app opens it: every amount moves to whole centavos, the original data is kept in the backup key, and nothing is lost. The upgrade runs once.

If you clear the browser data, you lose your entries — so keep a **Download backup** file somewhere safe. Backup files carry a `version` number (currently `2`); older version-1 backups with decimal amounts still restore correctly.

The page gets its fonts from Google Fonts. Without internet, it uses the fonts on your device.

## Files

| File | Job |
|---|---|
| `index.html` | The parts of the page |
| `styles.css` | The look of the page |
| `money.js` | The calculations: money and dates, categories, totals, repeats, limits, goals, import and export helpers. No page code. |
| `storage.js` | Saving, loading, and the data-format migration. No page code. |
| `screens.js` | The page pieces: views, forms, toasts, menus |
| `app.js` | App start and wiring |
| `sw.js` | The offline service worker for the published site |
| `manifest.webmanifest` | Makes the app installable |
| `fonts/`, `icons/` | The app's fonts and install icons, stored here |
| `tests/` | The automatic tests (run with `npm test`) |
| `package.json` | Dev-only test dependencies — the app itself has none |
| `.github/workflows/check.yml` | The check, tests, and website publish on GitHub |

The four script files load in order and share one scope, so opening `index.html` straight from a folder still works — no build step, no server.

## Automatic check and website

On every push and pull request, GitHub:

1. Checks that all six app files exist.
2. Runs a syntax check on each script file.
3. Runs the **unit tests** — money, dates, totals, migration, import, and export.
4. Runs the **browser tests** — real clicks against the real page: first use, add, edit, delete, undo, restore, and the old-data migration.
5. Only if all of that passes, publishes the app to GitHub Pages. A failed test means the site is **not** published.

Nothing runs if `README.md` is the only changed file.

To run the tests yourself: `npm install` once (test-only dependencies), then `npm test`. The first browser-test run downloads a headless Chromium.

To turn on the website, open **Settings**, then **Pages**. Set **Source** to **GitHub Actions**.
