# Hand & Foot Scores

Mobile-first score keeper for Hand and Foot with leagues, per-league scoring rules,
saved/resumable games, and player/partnership stats.

## Run locally

```
npm install
npm run dev
```

Without a database URL, local dev stores data in `.data/db.json`.

## Deploy

Deploys run from GitHub Actions (`.github/workflows/deploy.yml`) on every push to `main`
(or manually from the Actions tab). The Vercel project is intentionally **not** connected to Git.

One-time setup:

1. Signed in to the **LoserLeague** Vercel account, create a token at https://vercel.com/account/tokens (scope: loser-league) and add it to the GitHub repo as the
   secret `VERCEL_TOKEN` (Settings → Secrets and variables → Actions → New repository secret).
2. In Vercel (loser-league team), open the `hand-and-foot` project → **Storage → Create Database → Neon** (free plan) and
   connect it to the project. This sets `DATABASE_URL`. Re-run the workflow afterward.

Tables are created automatically on first use. Neon's free tier sleeps when idle and wakes on the next request.

## Password

The whole app, including its data routes, asks for one shared password. In Vercel, add two
environment variables for Production, then redeploy. **Without both, the live site stays locked.**

- `APP_PASSWORD`: what people type. Use a few random words; don't put it in the code.
- `SESSION_SECRET`: a different long random string (32+ characters) that signs sign-in cookies.

A device stays signed in for 400 days from its last use (the browser maximum), so regular players
aren't asked again unless they clear site data. Changing either variable and redeploying signs
everyone out. Scores not yet synced stay on the phone and are sent after signing in again.

Local dev needs no password. To try the sign-in locally, set both variables in `.env.local`.

## Notes

- **Leagues**: each game belongs to a league. *New game* defaults to the first league alphabetically.
  Leagues have their own scoring (point values, round minimums), editable under *Admin → Leagues*.
  A game keeps the rules it was started with.
- **Teams**: name a team to remember it, then pick it when starting a game. Naming a new team on the
  *New game* screen saves it; changing a saved team's players there only updates it if you tick the box.
  Under *Admin → Teams* you can add, edit and delete them. Renaming also renames it on past games; changing
  players or deleting leaves past games as they were.
- **Stats**: filter by league and by team (the players who played together). 
- **Filters**: League, Player and Team choices carry across pages until the app is closed. Starting a game
  moves the League filter to that game's league.
- **Saving**: every change auto-saves. With no signal, changes are kept on the phone and sync later.
- **Backup**: *Games → Download backup (JSON)*.
- **Daily backup**: a Vercel cron job (`vercel.json`, 10:00 UTC) calls `/api/backup`, which saves games,
  leagues and teams to `backups/` in Blob storage. One-time setup in Vercel: connect a **private** Blob
  store to the project (Storage tab), add a `CRON_SECRET` environment variable (a long random string)
  for Production, then redeploy. Download backups from the store's page. Each successful run deletes backups older than 90 days.

## Cloudflare (alternative host, branch `cloudflare`)

The same code runs on Vercel or Cloudflare Workers (via OpenNext). Vercel deploys from `main`; Cloudflare deploys from the `cloudflare` branch (`.github/workflows/deploy-cloudflare.yml`).

One-time setup:

1. Cloudflare account (free). Create an API token from the *Edit Cloudflare Workers* template.
2. GitHub repo secrets: `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID`.
3. Push the branch once, then set the app's secrets on the Worker: `npx wrangler secret put DATABASE_URL` (same Neon URL as Vercel), `APP_PASSWORD`, `SESSION_SECRET`, `CRON_SECRET`.
4. Backups: create an R2 bucket `hand-and-foot-backups`, uncomment `r2_buckets` in `wrangler.jsonc`. Set the GitHub repo *variable* `BACKUP_URL` to `https://<worker>/api/backup` and the secret `CRON_SECRET`; `.github/workflows/backup.yml` calls it daily. Leave `BACKUP_URL` unset while on Vercel.
5. Country block (free): Cloudflare dashboard → Security → WAF → Custom rules → *Country is not in US, Norway* → Block.

Local: `npm run cf:preview`. Node-runtime `proxy.ts` is experimental on OpenNext; the password gate was checked locally (redirect, 401, login cookie).
