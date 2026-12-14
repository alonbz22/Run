# Notes for Claude: the "גשם במגן" rain app

The project lives in `rain-app/`. It is a mobile-first Hebrew RTL web app for the Kibbutz Magen rain gauge.
- Live site: https://magensrain.kibbutz-magen.workers.dev
- Reader login address: `/mudad`
- Human handover guide: `rain-app/HANDOVER.md`

## Working with the owner
- The owner is not a developer. Reply in Hebrew, in plain language.
- **Before deploying any visual or wording change, show a screenshot (or mockup) and wait for approval.** Small text fixes the owner dictates word for word can go live directly.
- Never ask for passwords or API keys in chat. Use the secure credential form; reader passwords are set with `npm run user:create` in a hidden prompt.
- Do not commit Excel files or private documents. The GitHub repo is public.

## Architecture
- **Cloudflare Worker:** `rain-app/src/worker.js`.
  - It serves the API (`/api/*`) and the static files.
  - The static files in `rain-app/public/` are embedded into the worker by `scripts/embed-assets.mjs`, which writes `src/assets.generated.js`. Do not edit the generated file.
- **D1 database:** `rain-db`. The id is in `wrangler.toml`. Rain data lives only there, not in git.
- **Front end:** plain ES modules.
  - `public/js/app.js`: UI.
  - `public/js/model.js`: calculations.
  - `public/styles.css`
  - `public/index.html`
  - `public/sw.js`: service worker.
  - Chart.js is in `public/vendor/`.
- **Secrets:** `SESSION_SECRET` and the optional `VIEW_CODE` are Cloudflare worker secrets. Never print or change them.

## Local development and checks
```bash
cd rain-app
npm install
npm run db:init:local && npm run db:seed:local   # first time only: local copy of the data
npm run dev                                      # http://localhost:8787 (restart after changing files in public/)
npm test
```
- Playwright with Chromium is available in Claude Code cloud sessions.
- Check every tab on a phone-sized viewport (390px) and on desktop (1280px). Check for page errors before deploying.

## Releasing
1. **Bump the cache version in three places** on every release. Use the same new number N everywhere:
   - `public/index.html`: `styles.css?v=N` and `app.js?v=N`
   - `public/js/app.js`: the `model.js?v=N` import
   - `public/sw.js`: `?v=N` and the cache name `rain-magen-vN`
2. **Deploy:**
   ```bash
   cd rain-app
   CLOUDFLARE_ACCOUNT_ID=<account id from the Cloudflare dashboard> CI=true npm run deploy
   ```
   - The API token comes from the session's network secret for `api.cloudflare.com`. Set `CLOUDFLARE_API_TOKEN` to any placeholder if wrangler asks for one; the proxy replaces it.
   - The account id is shown on the Cloudflare dashboard's Workers page.
3. **Verify the live site:** wait about 20 seconds after deploying, load the site, and check for page errors.
4. **Commit and push** to the working branch.

## Limits and data notes
- **Worker size:**
  - The free plan allows about 3 MiB gzipped. The current worker is about 2.6 MiB, mostly photos.
  - Photos are JPEGs about 820px wide, 60–100 KB each, in `public/photos/`.
  - Photos are listed in the `PHOTOS` array in `app.js`.
- **Seasons:**
  - Seasons run from September to August.
  - Monthly totals go back to 1950-51. The seasons 1950-51 and 1954-55 are incomplete.
  - Daily data starts in 2013-14.
- **Reader access:**
  - Only `/mudad` shows the login popup and button. The address bar is then rewritten to `/`.
  - The public address has no login option.
  - Editor sessions last 30 days.
