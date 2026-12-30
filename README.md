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
3. Click **Remove samples** to delete the example entries.
4. Type an amount and a short description.
5. Click **Add expense** or **Add income**.

The menu in the header (a hamburger button on small screens) jumps between the page sections: Overview, Add entry, Insights, and Transactions.

## Where your data lives

Your entries stay in your browser, on your device. Budgeto has no accounts and no server.

If you clear the browser data, you lose your entries. Click **Export CSV** to keep a copy. Budgeto cannot import that file yet.

The page gets its fonts from Google Fonts. Without internet, it uses the fonts on your device.

## Files

| File | Job |
|---|---|
| `index.html` | The parts of the page |
| `styles.css` | The look of the page |
| `app.js` | The logic |
| `.github/workflows/check.yml` | The check and website publish on GitHub |

## Automatic check and website

GitHub checks that the three app files exist and that `app.js` has no syntax errors. The check does not test how the app behaves.

The check runs on each push and pull request. After a push to the default branch passes, GitHub publishes the app to GitHub Pages.

Nothing runs if `README.md` is the only changed file.

To turn on the website, open **Settings**, then **Pages**. Set **Source** to **GitHub Actions**.
