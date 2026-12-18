# TikTok Developer Portal — Production Review Submission Sheet

Copy-paste reference for submitting the Resumora TikTok app for Production review.

## App identifiers

- **App ID:** `7598567792329377803`
- **Client key:** `awls4yqtnm5hgd09`
- **Current portal app name:** "BossMind TikTok Uploader" (rename to **Resumora** if the field is editable)

## Form fields (copy-paste values)

| Field                        | Value                                                                                      |
| ---------------------------- | ------------------------------------------------------------------------------------------ |
| **App name**                 | `Resumora` (or keep `BossMind TikTok Uploader` if renaming is blocked)                     |
| **Category**                 | `Productivity`                                                                             |
| **Description** (≤120 chars) | `Official Resumora tool to publish EN/FR/ES resume-tailoring reels to our TikTok account.` |
| **Terms of Service URL**     | `https://resumora.net/terms`                                                               |
| **Privacy Policy URL**       | `https://resumora.net/privacy`                                                             |
| **Website URL**              | `https://resumora.net`                                                                     |
| **App Icon**                 | `tiktok-app-icon-1024.png` (1024×1024 PNG, ~1.75 MB)                                       |
| **Redirect URI**             | `https://resumora.net/auth/tiktok/callback`                                                |
| **Scopes**                   | `video.publish`, `user.info.basic`                                                         |

## App icon

- **Local path (manual upload):** `D:\BossMind\bossmind-resumora-reconcile\public\social-ready\tiktok-app-icon-1024.png`
- **Alternate copy:** `D:\BossMind\bossmind-resumora\public\tiktok-app-icon-1024.png`
- Generated from `Resumora Logos/900 x 900.png`, resized to 1024×1024, PNG (RGBA), 1.75 MB (under the 5 MB limit).

## Review justification (scope `video.publish` + `user.info.basic`)

```
Owner-operated account (@resumora_global). The app publishes the owner's own
EN/FR/ES resume-tailoring Reels (tailor-en.mp4 / tailor-fr.mp4 / tailor-es.mp4)
using the Direct Post flow (video.publish). No third-party or user-generated
publishing. user.info.basic is used only to read the authenticated account's
display name/avatar for the OAuth confirmation screen.
```

## Demo video checklist (≤50 MB each, up to 5 videos)

- [ ] Show OAuth consent screen for `video.publish,user.info.basic`.
- [ ] Show the direct publish flow via `video.publish` (PULL_FROM_URL using `https://resumora.net/reels/tailor-en.mp4`).
- [ ] Show the published reel on the owner's own `@resumora_global` account.
- Keep each video under 50 MB and clearly narrated.

## The 8 portal validation errors → how to satisfy each

1. **App Icon** → upload `tiktok-app-icon-1024.png` (1024×1024).
2. **App name** → set `Resumora`.
3. **Category** → select `Productivity`.
4. **Description** → paste the 88-char description above.
5. **Terms of Service URL** → `https://resumora.net/terms`.
6. **Privacy Policy URL** → `https://resumora.net/privacy`.
7. **Website URL** → `https://resumora.net`.
8. **Redirect URI / platform config / scope justification** → add redirect `https://resumora.net/auth/tiktok/callback`, request scopes `video.publish,user.info.basic`, and paste the justification above.

## URL verification (if the portal requests a domain signature file)

TikTok may require a URL verification file (e.g. `tiktok-developers-site-verification-<id>.txt`) at the domain root. **No verification token/id is known yet** — obtain the exact filename + contents from the TikTok portal "Web URL" / domain verification step, then place it at `public/<exact-filename>` so it serves at `https://resumora.net/<exact-filename>`. Do not fabricate a token.

## Live verification (all confirmed 200)

- `https://resumora.net/terms` ✅
- `https://resumora.net/privacy` ✅
- `https://resumora.net/auth/tiktok/callback` ✅ (rewrites to `tiktokOAuthCallback` Cloud Function)
- `https://resumora.net/reels` ✅

## Config already in place (verified)

- `TIKTOK_CLIENT_KEY` = `awls4yqtnm5hgd09` (Secret Manager) ✅
- `TIKTOK_CLIENT_SECRET` = 32-char (Secret Manager) ✅
- Scopes `video.publish,user.info.basic` in `functions/tiktokOAuth.js` ✅
- Redirect `https://resumora.net/auth/tiktok/callback` in `functions/tiktokOAuth.js` + `firebase.json` rewrite ✅
- Publish script `scripts/publish-tiktok.js` (Direct Post PULL_FROM_URL) ✅

## Remaining manual action (owner, in TikTok portal)

1. Upload `tiktok-app-icon-1024.png` (path above).
2. Fill the form fields from this sheet.
3. Record + upload the demo video(s).
4. Click **Submit for review**.
