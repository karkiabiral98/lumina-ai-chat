Skip these blockers, do not ask about them again: Groq key/credits, SEARCH_API_KEY, mail transport.

Do this instead:
1. Search: if SEARCH_API_KEY is missing, disable the web search toggle in the UI and show "Web search not configured". Do not crash.
2. Mail: add a dev mode. If no mail transport is configured, print the password reset link in the server console only (never in the API response) and mention it in README.
3. Groq: keep the provider, but if it fails, fall back to the next provider with a clear UI message.

Then show the contents of PROGRESS.md (done vs left) and continue with the next unfinished phase.

Rules: never read or print .env. No taskkill/kill/rm with wildcards. Do not git commit. Do not touch the CSP. Temp files only in .tmp-test/. If a 429 happens twice, stop and write the stopping point in PROGRESS.md.