# Resumora Scheduler & Token Layer (Postiz)

Self-hosted social publishing scheduler so Instagram/TikTok tokens refresh
permanently and EN/FR/ES reels publish without recurring token failures.

## Stack

- **Postiz** (`ghcr.io/gitroomhq/postiz-app`) — scheduler + provider OAuth + token store.
- **PostgreSQL 17** — channel/post/token persistence.
- **Redis 7.2** — job queue.
- **Temporal 1.28** (+ Elasticsearch + Postgres) — workflow engine for scheduling.

## Secrets (Google Secret Manager)

| Secret                                       | Purpose                              |
| -------------------------------------------- | ------------------------------------ |
| `POSTIZ_JWT_SECRET`                          | Auth/session signing (96 hex chars). |
| `POSTIZ_ENCRYPTION_KEY`                      | Encrypted token storage.             |
| `POSTIZ_DB_PASSWORD`                         | Postiz Postgres password.            |
| `META_APP_ID` / `META_APP_SECRET`            | Instagram (Meta Graph API) OAuth.    |
| `TIKTOK_CLIENT_KEY` / `TIKTOK_CLIENT_SECRET` | TikTok Login Kit / Content Posting.  |

Generate + store secrets and write the local `.env`:

```powershell
gcloud config set account ahmadlatifzz20@gmail.com
node scheduler/postiz/setup-secrets.mjs
```

## Deploy

```powershell
cd scheduler/postiz
docker compose up -d
docker compose ps          # all services healthy
Invoke-WebRequest http://localhost:4007 -UseBasicParsing   # expect 200
```

## Provider configuration (done in the Postiz UI / API once running)

- **Instagram** — Meta Graph API. Scopes: `instagram_basic`,
  `instagram_content_publish`, `pages_show_list`, `pages_read_engagement`.
  Requires a linked Instagram Business Account on the Resumora page.
- **TikTok** — Content Posting API. Scope: `video.publish`, `user.info.basic`.
  Requires the TikTok Production app to be approved for `video.publish`.

## Token-health

Postiz refreshes OAuth tokens automatically on expiry (it stores both access +
refresh tokens and renews them ahead of each scheduled publish). A token-health
cron can additionally probe each connected channel and surface expired/revoked
tokens before a publish window.

## Human-consent step (one-time)

Postiz cannot mint the _first_ Instagram/TikTok token — Meta and TikTok require
an authenticated consent. The single authorization URLs are:

- **Instagram** (Meta Graph API) — the existing OAuth entry point:
  `https://resumora.net/api/instagram/oauth/login?admin=<url-encoded ADMIN_REFUND_PASSWORD>`
  (password in Secret Manager `ADMIN_REFUND_PASSWORD`).
- **TikTok** (Login Kit) — authorize endpoint (scope `video.publish,user.info.basic`,
  redirect `https://resumora.net/auth/tiktok/callback`):
  `https://www.tiktok.com/v2/auth/authorize/?client_key=awls4yqtnm5hgd09&scope=video.publish%2Cuser.info.basic&response_type=code&redirect_uri=https%3A%2F%2Fresumora.net%2Fauth%2Ftiktok%2Fcallback&state=<random>`
  The `tiktokOAuthStart` function generates the exact `state` and 302s here.

## Production domain

Local dev runs on `http://localhost:4007`. For production, set
`POSTIZ_MAIN_URL=https://scheduler.resumora.net` and add that domain's OAuth
redirect URI (`https://scheduler.resumora.net/api/...`) to the Meta and TikTok
apps, behind a reverse proxy (Caddy/Nginx).
