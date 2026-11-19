# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Commands

| Action | Command |
|--------|---------|
| Install dependencies | `npm install` |
| Run the server | `node server.js` (serves on PORT, default 3000; `npm start` also works via npm's default `node server.js` fallback) |
| Run tests | `npm test` (placeholder — exits with error; no tests exist) |
| Lint | Not configured |

## Architecture

This is a full-stack AI chat application:

- **Frontend** (`public/`): Static HTML chat interface (`index.html`, `script.js`, `style.css`). Client keeps conversation history in memory and POSTs to `/api/chat`.
- **Backend** (`server.js`): Express server that serves `public/` and proxies `POST /api/chat` to the Groq API (`https://api.groq.com/openai/v1/chat/completions`, model `openai/gpt-oss-120b`). Loads `GROQ_API_KEY` from `.env` via `dotenv`.
- **Environment**: `GROQ_API_KEY` must be set in `.env` (already provided, git-ignored).

## Development Notes

- Same Express app serves the frontend and the `/api/chat` proxy
- To add/modify API endpoints, edit `server.js`
- Chat UI files: `public/index.html`, `public/script.js`, `public/style.css`