# Lumina Deployment Guide

This document explains how to deploy the Lumina AI chat app to Render (or any similar Node.js platform). No secrets are stored in this file or in the repository — all keys are provided at deploy time as environment variables.

## Prerequisites

- Node.js 18 or newer (LTS recommended) for local development
- A GitHub account with this repository pushed to it
- One AI provider API key (for example a Groq key from https://console.groq.com, or any OpenAI-compatible provider key)

## Local Setup

1. Clone the repository and enter the folder.
2. Run `npm install`.
3. Copy `.env.example` to `.env` and fill in the values you need. The only value that must be filled in is the provider key (for example `GROQ_API_KEY`); everything else has a default.
4. Run `npm start` — the app is served on `http://localhost:3000`.
5. Run `npm test` to check the test suite.

The `.env` file is git-ignored. Never commit it.

## Environment Variables

All variables are read from the environment (a `.env` file locally, the platform's Environment tab on Render). Defaults below are the values the app uses when a variable is not set.

### Required

| Variable | Default | Notes |
|----------|---------|-------|
| `GROQ_API_KEY` | *(none — required)* | Groq API key, server-side only. Never put it in frontend code. |

`AI_API_KEY` can be used instead of `GROQ_API_KEY` (either one is enough).

### Core

| Variable | Default | Notes |
|----------|---------|-------|
| `PORT` | `3000` | Port the server listens on. Render injects this automatically. |
| `TRUST_PROXY` | `0` | Set to `1` in production behind a reverse proxy (Render requires this): the app then binds to `0.0.0.0` and rate limiting sees the real client IP. |
| `NODE_ENV` | *(unset)* | Set to `production` to enable the HTTP-to-HTTPS redirect and HSTS (only meaningful if TLS is terminated at your proxy). Leave unset for local development. |
| `ALLOWED_ORIGINS` | `http://localhost:3000,http://127.0.0.1:3000,http://localhost:3001,http://127.0.0.1:3001` | Comma-separated CORS allowlist. In production, set it to your site's origin, for example `https://lumina-ai-chat-1.onrender.com`. |
| `SITE_URL` | `https://lumina-ai-chat-1.onrender.com` | Canonical/OG/sitemap base URL used by the server. The static files in `public/` already carry the production domain, so this variable is normally only needed if you deploy to a different domain. |

### AI Provider

| Variable | Default | Notes |
|----------|---------|-------|
| `AI_PROVIDER` | `groq` | Which provider module runs AI calls: `groq` / `router` / `openrouter` / `gemini`. |
| `AI_PROVIDER_URL` | `https://api.groq.com/openai/v1/chat/completions` | Provider API endpoint. |
| `AI_MODEL` | `openai/gpt-oss-120b` | Default model ID. |
| `AI_TEMPERATURE` | `0.3` | Generation temperature, 0–1. |
| `AI_MAX_TOKENS` | *(unset)* | Max output tokens; unset uses the provider default. |
| `ROUTER_API_KEY` | *(unset)* | FreeLLMAPI router key; the `router` provider is disabled without it. |
| `ROUTER_BASE_URL` | `https://api.freellmapi.com/v1/chat/completions` | Router base URL. |
| `ROUTER_MODEL` | `auto` | Router default model. |
| `OPENROUTER_API_KEY` | *(unset)* | OpenRouter key; provider disabled without it. |
| `OPENROUTER_BASE_URL` | `https://openrouter.ai/api/v1/chat/completions` | OpenRouter endpoint. |
| `OPENROUTER_MODEL` | `openrouter/free` | OpenRouter default model. |
| `GEMINI_API_KEY` | *(unset)* | Gemini key; provider disabled without it. |
| `GEMINI_BASE_URL` | `https://generativelanguage.googleapis.com/v1beta/openai/chat/completions` | Gemini endpoint. |
| `GEMINI_MODEL` | `gemini-2.0-flash` | Gemini default model. |

### Security and Quotas

| Variable | Default | Notes |
|----------|---------|-------|
| `RATE_LIMIT` | `30` | Max chat API requests per IP per minute. |
| `SESSION_TTL_MS` | `2592000000` (30 days) | Session lifetime in milliseconds. |
| `MAX_USERS` | *(unset = unlimited)* | Total registration cap. Set a positive integer to enable; unset, empty, or `0` means off. The demo account does not count toward this cap. |
| `DAILY_MESSAGE_LIMIT` | *(unset = unlimited)* | Per-user daily message cap. Set a positive integer to enable. |
| `DEMO_EMAIL` | *(unset)* | Demo account email. See "Demo Account" below. |
| `DEMO_PASSWORD` | *(unset)* | Demo account password. Must be at least 8 characters. |
| `HTTPS_VERIFIED` | *(unset)* | Set to `true` ONLY after you have verified that TLS/HTTPS works at your proxy/platform. When set, responses carry the HSTS header (`Strict-Transport-Security`), which makes browsers refuse plain HTTP for a while — do not set it before HTTPS is proven working. |

### Optional Features

| Variable | Default | Notes |
|----------|---------|-------|
| `SEARCH_PROVIDER` | `tavily` | Web search provider: `tavily` or `brave`. Search is hidden in the UI without a key. |
| `SEARCH_API_KEY` | *(unset)* | Search API key; without it the search toggle is disabled and the UI says why. |
| `SEARCH_MAX_RESULTS` | `5` | Max search results per request (1–10). |
| `AUTO_TITLE_AI` | `1` | AI auto-title for new conversations; set to `0` to skip the provider call (titles fall back to a cleaned first message). |
| `UPLOAD_DIR` | `./data/uploads` | Where uploaded files are stored (git-ignored). |
| `UPLOAD_MAX_BYTES` | `4194304` (4 MB) | Max decoded bytes per uploaded file. |
| `UPLOAD_MAX_TEXT_CHARS` | `16000` | Max characters for text-type uploads. |
| `DB_PATH` | `./data/lumina.db` | SQLite database file. On Render this lives on the ephemeral disk — see "Free Plan Limits". |

## Render Deployment Steps

1. **Push the repo to GitHub** and open the [Render dashboard](https://dashboard.render.com/) → New → **Web Service** → connect your repository.
2. **Basic settings:**
   - Build Command: `npm install`
   - Start Command: `npm start`
   - Runtime: Node
   - Instance Type: Free (single instance)
   - Region: **use a US region** — see the region note below.
3. **Environment variables:** Service → Environment tab. Required minimum:
   ```
   NODE_ENV=production
   TRUST_PROXY=1
   GROQ_API_KEY=<your key>
   SITE_URL=<your site origin>
   ALLOWED_ORIGINS=<your site origin>
   ```
   Add optional variables (search key, demo account, `HTTPS_VERIFIED`, ...) only when you want that feature.
4. **Deploy**, then open the live URL in a browser and check: the page loads, you can register/login, and a chat request streams an answer.
5. **After HTTPS works**, set `HTTPS_VERIFIED=true` and redeploy. This turns on HSTS.

### Region note

Some Render regions cannot reach certain AI provider APIs (or the provider blocks traffic from those regions). If chat requests fail with provider/timeout errors, redeploy in a **US region** (Oregon or Central US). The currently live instance runs on `https://lumina-ai-chat-1.onrender.com`.

## Free Plan Limits

| Limit | What it means for you |
|-------|----------------------|
| **Sleep** | Free instances sleep after about 15 minutes of inactivity. The first request after a sleep takes several extra seconds to boot. This is normal, not an error. |
| **Ephemeral disk** | The filesystem is wiped on every deploy and daily restart. Anything stored on disk (the SQLite database at `data/lumina.db`, uploaded files) is lost on each deploy/restart. For persistent data, attach an external database or object storage; do not rely on the local disk. |
| **SMTP blocked** | Outbound SMTP (port 587) is blocked on free Render. Email-sending features cannot work on the free plan; use a transactional email service if you need email. |
| **Daily reboot** | Free instances are rebooted once a day; combined with ephemeral disk, this also resets disk state. |

## Demo Account

If both `DEMO_EMAIL` and `DEMO_PASSWORD` are set, the server creates that user on startup if it does not already exist. The demo account does not count toward the `MAX_USERS` cap and can log in even when the cap is reached. The password must be at least 8 characters; if the seed is skipped, the server logs a warning only — it never logs credentials.

For a public repo demo, set a password that is a throwaway value you control, and **rotate it** (change the variable and redeploy) if you ever share the live URL publicly.

## Rotating Provider Keys

1. In your provider's console (for Groq: https://console.groq.com → API Keys), **revoke/rotate** the old key and create a new one.
2. Update the Render service: Environment tab → change `GROQ_API_KEY` (and the relevant variable for other providers) → the service redeploys automatically.
3. Do not commit keys anywhere. `.env` is git-ignored; if a key ever leaked into git history, rotate it first, then clean the history (this was checked for this repo — see the secret scan report).

## Verification Checklist

- [ ] `npm test` passes locally
- [ ] Live URL loads, login/registration works
- [ ] A chat message streams a provider answer
- [ ] If `HTTPS_VERIFIED=true` is set, HSTS header is present in the response
- [ ] `ALLOWED_ORIGINS` matches your production origin exactly
