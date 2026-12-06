# Kaarjoo landing page

A self-contained static site (HTML, CSS and a little JavaScript, no build step and no dependencies) that explains Kaarjoo and links to the Windows download on GitHub Releases. It is published with GitHub Pages by `.github/workflows/pages.yml`.

```
site/
├── index.html          # the page; its text is English (the default language)
├── assets/
│   ├── fa.js           # Persian text, keyed like the data-i18n attributes in index.html
│   ├── main.js         # language switch, mobile menu, "How it works" tabs, scroll reveals
│   ├── styles.css      # v3 dark tokens from apps/desktop/src/styles/tokens.css, logical properties only
│   ├── fonts/          # Inter + Vazirmatn subsets (SIL OFL 1.1, see fonts/README.md)
│   ├── og-image.png    # 1200x630 link preview
│   └── icon-*.png, favicon-32.png   # copies of the app icon
└── .nojekyll
```

## Languages

- **English is the default** (owner decision 2026-12-02): `index.html` is written in English with `lang="en" dir="ltr"` and `data-default-lang="en"`. Persian is one click away in the header.
- Every translatable element has `data-i18n="key"` (its inner HTML is replaced) or `data-i18n-attr="attr:key;attr:key"` (for `aria-label`, `content` and so on). The Persian for each key lives in `assets/fa.js`.
- When you add or change text, change it in both places. In the browser console, `main.js` warns about any key that has no Persian.
- The visitor's choice is saved in `localStorage` (`kaarjoo-site-lang`) and shown in the URL as `?lang=fa`. A small inline script in `<head>` applies a saved Persian choice before the first paint, so there is no flash of English.
- `main.js` reads the default from `data-default-lang`, so switching the default later means swapping the text between `index.html` and the dictionary file and changing that attribute.
- Write layout CSS with logical properties (`margin-inline-start`, `inset-inline-end`, `padding-block`, ...) so both directions keep working. Wrap Latin names inside Persian sentences in `<bdi>`.

## Preview locally

Serve the folder with any static server and open the printed address. For example, with Python:

```
python -m http.server 8080 --directory site
```

Opening `index.html` straight from disk mostly works, but browsers may block the fonts from a `file://` page.

## Release checklist

The page names the current version in a few places. On a new release, search `index.html` and `assets/fa.js` for `1.0.0`, `۱٫۰٫۰`, `1.0`, `۱٫۰` and the installer name `Kaarjoo-Setup-1.0.0.exe` (Kaarjoo's own setup, built from `apps/installer`; it carries the NSIS installer inside), and update them. For 1.0.0 the page gives the size of the setup on the release (113,851,392 bytes, "about 109 MB"). Take any size from the release's Assets list, never from a local build: a setup built on a computer with the GNU/gnullvm Rust toolchain is a different file (it needs WebView2Loader.dll beside it). The download buttons point at `https://github.com/ferdouskazemi/kaarjoo/releases/latest`, the same place the app's updater reads, so they need no change.

When a macOS build exists, replace the "Not available yet" card in the download section with a real download.

## Rules

- Never put real personal data on this page: no names, emails, phone numbers, cities, employers or résumé content of anyone. The screens use made-up companies (Brightline Studio, Lumen Health, Orbit Freight, Cobalt & Pine).
- Only describe what the app really does. If a feature changes, change the page.
