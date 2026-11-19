# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Commands

| Action | Command |
|--------|---------|
| Install dependencies | `npm install` |
| Run the server | `node server.js` (serves on `PORT`, default 3000; `npm start` works via npm's default fallback) |
| Run tests | `npm test` (placeholder — exits with error; no tests exist) |
| Lint | Not configured |

Set `NODE_ENV=production` to enable the HTTP→HTTPS redirect and HSTS (requires TLS at your proxy/platform). Localhost dev is unaffected.

## Architecture

This is a full-stack AI chat application:

- **Frontend** (`public/`): Static, no-build HTML/CSS/vanilla JS. Conversation history persists in the browser's `localStorage` (`ai-chat:conversations`, `ai-chat:currentId`); UI preferences live behind cookie consent (`functional` category). Streams responses from `POST /api/chat/stream` (SSE), rendering Markdown via marked + DOMPurify + highlight.js (CDN).
- **Backend** (`server.js`): Express server that serves `public/` and proxies chat to the Groq API (`https://api.groq.com/openai/v1/chat/completions`, model `openai/gpt-oss-120b`). Loads `GROQ_API_KEY` from `.env` via `dotenv`. Applies CORS allowlist (`ALLOWED_ORIGINS`), in-memory rate limiting (`RATE_LIMIT`/min per IP), JSON body limit, message validation, security headers (CSP), and generic provider errors (no leaked internals).
- **Legal pages**: static documents at `public/privacy-policy.html` and `public/terms-and-conditions.html`, served extensionless at `/privacy-policy` and `/terms-and-conditions`.
- **Environment**: `GROQ_API_KEY` must be set in `.env` (git-ignored, already provided). See `.env.example` for `PORT`, `ALLOWED_ORIGINS`, `RATE_LIMIT`.

## Development Notes

- The same Express app serves the frontend and the API proxy; there is no build step — edit files in `public/` and refresh the browser.
- To add/modify API endpoints, edit `server.js`; the client only talks to same-origin `/api/*`.
- Chat UI files: `public/index.html`, `public/script.js`, `public/style.css`; shared legal-page styles: `public/legal.css`.
- SEO assets: `public/robots.txt`, `public/sitemap.xml`, `public/favicon.svg` (production domain is a `YOUR-DOMAIN.example` placeholder — replace before deploying; no production domain is configured yet).
- Never commit `.env`. `YOUR-DOMAIN.example` placeholders and bracketed legal placeholders (`[OPERATOR NAME]`, etc.) are intentional — do not invent values for them.
