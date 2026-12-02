# Kaarjoo landing page

A self-contained static site (HTML, CSS and a little JavaScript, no build step and no dependencies) that explains Kaarjoo and links to the Windows download on GitHub Releases. It is published with GitHub Pages by `.github/workflows/pages.yml`.

```
site/
├── index.html          # the page; its text is Persian (the default language)
├── assets/
│   ├── en.js           # English text, keyed like the data-i18n attributes in index.html
│   ├── main.js         # language switch, mobile menu, "How it works" tabs, scroll reveals
│   ├── styles.css      # v3 dark tokens from apps/desktop/src/styles/tokens.css, logical properties only
│   ├── fonts/          # Inter + Vazirmatn subsets (SIL OFL 1.1, see fonts/README.md)
│   ├── og-image.png    # 1200x630 link preview
│   └── icon-*.png, favicon-32.png   # copies of the app icon
└── .nojekyll
```

## Languages

- **Persian is the default** (owner decision 2026-12-02): `index.html` is written in Persian with `lang="fa" dir="rtl"` and `data-default-lang="fa"`. English is one click away in the header.
- Every translatable element has `data-i18n="key"` (its inner HTML is replaced) or `data-i18n-attr="attr:key;attr:key"` (for `aria-label`, `content` and so on). The English for each key lives in `assets/en.js`.
- When you add or change text, change it in both places. In the browser console, `main.js` warns about any key that has no English.
- The visitor's choice is saved in `localStorage` (`kaarjoo-site-lang`) and shown in the URL as `?lang=en`. A small inline script in `<head>` applies a saved English choice before the first paint.
- Write layout CSS with logical properties (`margin-inline-start`, `inset-inline-end`, `padding-block`, ...) so both directions keep working. Wrap Latin names inside Persian sentences in `<bdi>`.

## Preview locally

Serve the folder with any static server and open the printed address. For example, with Python:

```
python -m http.server 8080 --directory site
```

Opening `index.html` straight from disk mostly works, but browsers may block the fonts from a `file://` page.

## Release checklist

The page names the current version in a few places. On a new release, search `index.html` and `assets/en.js` for `1.0.0`, `۱٫۰٫۰`, `1.0`, `۱٫۰` and `115` (the installer size) and update them. The download buttons point at `https://github.com/ferdouskazemi/kaarjoo/releases/latest`, the same place the app's updater reads, so they need no change.

When a macOS build exists, replace the "Coming soon" card in the download section with a real download.

## Rules

- Never put real personal data on this page: no names, emails, phone numbers, cities, employers or résumé content of anyone. The screens use made-up companies (Brightline Studio, Lumen Health, Orbit Freight, Cobalt & Pine).
- Only describe what the app really does. If a feature changes, change the page.
