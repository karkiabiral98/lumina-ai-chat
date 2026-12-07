# Vendor Libraries

Self-hosted front-end dependencies — no external CDNs used at runtime.

| Package              | Version   | Source file                  | Installed via             |
|-----------------------|-----------|------------------------------|---------------------------|
| marked                | 12.0.2    | `node_modules/marked/marked.min.js`      | dev dependency (browser build)  |
| DOMPurify             | 3.1.5     | `node_modules/dompurify/dist/purify.min.js` | dev dependency (browser build)  |
| highlight.js          | 11.9.0    | `node_modules/highlight.js/lib/index.js`  | dev dependency (shipped bundled)  |
| highlight.js theme    | 11.9.0    | `node_modules/highlight.js/styles/atom-one-dark.min.css` | dev dependency (CSS only)       |
| KaTeX                 | 0.19.1    | `node_modules/katex/dist/katex.min.js` | pinned dependency (MathML-only build, no CSS/fonts) |

These are the versions pinned in `package.json`. Reinstall with `npm install` to refresh copies into `public/vendor/`.
