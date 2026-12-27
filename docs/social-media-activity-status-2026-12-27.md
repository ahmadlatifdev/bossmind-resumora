# Resumora.net Social Media Activity Status — All Platforms

**Recorded:** 2026-12-27 (verified via public, unauthenticated fetches)
**Scope:** Active platforms = Facebook + Instagram + TikTok only. LinkedIn is DROPPED FOREVER (2026-12-25 decision) — no profile, no links, no activity.

## 1. Website integration — https://resumora.net

| Check                       | Result                                                                                |
| --------------------------- | ------------------------------------------------------------------------------------- |
| Homepage HTTP status        | 200 (live)                                                                            |
| Social links served in HTML | Facebook, Instagram, TikTok — 3 links, icons-only bar + footer                        |
| JSON-LD `sameAs`            | `instagram.com/resumora_global/`, `facebook.com/resumora`, `tiktok.com/@resumora.com` |
| LinkedIn references         | 0 (none)                                                                              |
| Brand display               | "RESUMORA" (no `.NET`)                                                                |

## 2. Instagram — @resumora_global ✅ ACTIVE / PUBLIC

| Field             | Value                                                                             |
| ----------------- | --------------------------------------------------------------------------------- |
| Public URL        | https://www.instagram.com/resumora_global/                                        |
| Public visibility | Yes (profile meta served without login)                                           |
| Posts             | 36                                                                                |
| Followers         | 22                                                                                |
| Following         | 72                                                                                |
| Verified via      | og:description meta ("Resumora (@resumora_global) • Instagram photos and videos") |

## 3. TikTok — @resumora.com ✅ ACTIVE / PUBLIC

| Field             | Value                                     |
| ----------------- | ----------------------------------------- |
| Public URL        | https://www.tiktok.com/@resumora.com      |
| Public visibility | Yes (oEmbed + profile JSON)               |
| Display name      | "Resumora Gets You Hired"                 |
| Videos            | 1                                         |
| Followers         | 2                                         |
| Hearts (likes)    | 3                                         |
| Verified via      | TikTok oEmbed API + embedded profile JSON |

## 4. Facebook — Page live & public ⚠️ site link caveat

| Field                                      | Value                                                                                                                                                                 |
| ------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Page ID                                    | 1029999840194518                                                                                                                                                      |
| Canonical public URL (works without login) | https://www.facebook.com/people/Resumora/61581318818344/                                                                                                              |
| Public visibility                          | Yes (og meta served to unauthenticated fetchers)                                                                                                                      |
| Followers                                  | 2                                                                                                                                                                     |
| Talking about this                         | 6                                                                                                                                                                     |
| Bio                                        | "ATS-optimized resumes & cover letters"                                                                                                                               |
| Published launch posts                     | 3 × `LAUNCH20` (EN/FR/ES), IDs `1029999840194518_122132958747043960`, `1029999840194518_122132958753043960`, `1029999840194518_122132958765043960`                    |
| Post-level public visibility               | NOT re-verified today (unauthenticated post fetches show a login wall; `FACEBOOK_PAGE_ACCESS_TOKEN` is not set in this environment, so the Graph API was unavailable) |

### ⚠️ Finding — vanity link is login-walled publicly

The site links to `https://www.facebook.com/resumora` (vanity), which serves only a Facebook login wall to unauthenticated visitors — no page meta or content. The URL that publicly resolves to the brand page is `https://www.facebook.com/people/Resumora/61581318818344/`.

**Owner action (choose one):**

1. In Facebook Page settings, claim/confirm the `/resumora` vanity for this page (requires owner login), **or**
2. Update the site links to the `people/Resumora/61581318818344` URL in `src/lib/social.js:22`, `src/components/SiteFooter.tsx:29`, and the homepage JSON-LD — then redeploy hosting.

## 5. Related state

| Item                   | State                                                                            |
| ---------------------- | -------------------------------------------------------------------------------- |
| Paid ads (Meta/Google) | PAUSED, $0 spend (no activation without owner approval)                          |
| Meta ad account        | `act_1362945322265533` — balance 0, spend cap 4000 ($40.00 USD lifetime ceiling) |
| Facebook Pixel         | `1226961459895853`                                                               |
| Brand handles          | FB Page `1029999840194518`, IG `resumora_global`, TikTok `@resumora.com`         |

## 6. Verification method & limitations

- **Website:** direct HTTP fetch of the live homepage; social URLs and JSON-LD extracted from the served HTML.
- **Instagram:** public profile fetch (og meta served to crawlers).
- **TikTok:** public oEmbed endpoint + profile page embedded JSON.
- **Facebook:** public page fetch (og meta). Post-level visibility and follower refresh require the Graph API, which was not available in this environment (token absent) — flagged for owner re-verification.

## 7. Recommended next steps (organic only)

1. Resolve the Facebook vanity-link issue (section 4) so all 3 site links resolve publicly to the brand.
2. Re-verify the 3 launch posts via Graph API once `FACEBOOK_PAGE_ACCESS_TOKEN` is available in the environment.
3. Continue organic posting: FB page has 2 followers / TikTok has 1 video — post more EN/FR/ES content using the `LAUNCH20` copy in `docs/income-launch-week.md`. No paid spend without owner approval.
