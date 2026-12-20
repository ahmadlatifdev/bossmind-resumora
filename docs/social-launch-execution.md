# Social Launch Execution Pack — Facebook, Instagram, LinkedIn

Zero / low budget organic execution for Resumora.net (`LAUNCH20`: 20% off first 20; Basic $29 /
Pro $49 / Business $79 USD). No paid spend without owner approval and a positive 20% guardrail
budget (`docs/campaigns/budget-guardrail.md`). Manual posting is the active path while Postiz
tokens are absent.

## UTM links (always include)

- LinkedIn: `https://resumora.net/pricing?utm_source=linkedin&utm_medium=social&utm_campaign=launch_first20`
- Facebook: `https://resumora.net/pricing?utm_source=facebook&utm_medium=social&utm_campaign=launch_first20`
- Instagram: `https://resumora.net/pricing?utm_source=instagram&utm_medium=social&utm_campaign=launch_first20`
- DM / generic: `https://resumora.net/pricing?utm_source=dm&utm_medium=direct&utm_campaign=launch_first20`

Ready-to-post EN/FR/ES copy lives in `docs/income-launch-week.md` (reuse verbatim; keep claims
accurate: honest AI resume tailoring, no fabricated claims, EN/FR/ES, ATS-safe, secure Stripe
checkout).

## Daily 15-minute checklist (Mon–Fri)

### 1. LinkedIn (5 min)

- [ ] **Company Page** (`https://www.linkedin.com/company/resumora369`): post/reshare once per day,
      rotating EN → FR → ES from `docs/income-launch-week.md`.
- [ ] **Personal profile**: post 2–3×/week (EN lead post, then FR/ES variants 24–48h apart) with the
      LinkedIn UTM link.
- [ ] Engage on 3–5 relevant posts (job-search tips, career coaches, HR/recruiting) with a
      helpful, non-salesy comment — never drop links in comments unless asked.
- [ ] Check accepted connections → send the follow-up DM (templates below).

### 2. Facebook (5 min)

- [ ] **Facebook Page** (`https://www.facebook.com/resumora`): 1 post/day rotating EN/FR/ES copy +
      Facebook UTM link; share the day's LinkedIn/IG creative to the Page.
- [ ] Share 1 relevant job-seeker/career-coach post to the Page with a short honest caption
      (no link spam).

### 3. Instagram (5 min)

- [ ] **Story (daily)**: reuse `public/social-ready/tailor-{en,fr,es}.mp4` clip or static frame;
      text: "Your resume ≠ the job posting. Tailor it in 3 steps — EN/FR/ES. 20% off first 20 ·
      code LAUNCH20" + **link sticker** → Instagram UTM link.
- [ ] **Feed/Reel**: 2–3×/week (the 3 EN/FR/ES reels are already live on `/reels`; reshare with
      fresh cover text).
- [ ] Interact with 3–5 job-seeker/career-coach comments/DMs; answer questions honestly.

### 4. Track (end of day, 2 min)

- [ ] Check Stripe Dashboard → **Promotion codes → `LAUNCH20`** redemptions and Payments (net).
- [ ] Note UTM clicks/sessions from GA4 (only if consent-gated analytics is live and
      `VITE_GA_MEASUREMENT_ID` set) and compare with `revenue_ledger` channel/campaign after sales.
- [ ] After any paid sale, run `node scripts/ads-budget-guardrail.mjs --apply` before considering
      any ad activation (owner approval required).
- [ ] Log the day's posts + any inbound leads in your notes; pause/rotate the weakest copy next day.

## Engagement rules (safe, non-spammy)

- Comment with substance (1–2 helpful sentences), never "check out my link" on someone else's post.
- Do not mass-DM; only reply/DM people who engage or are relevant career coaches/job seekers.
- Never make fake claims (no guaranteed interviews/jobs, no "ATS bypass", no fabricated experience).
- Disclose you built Resumora when relevant.

## B2B / referral outreach — 5 career coaches invited on LinkedIn

Status: invitations/connection requests sent to these 5 coaches. **LinkedIn limit: only 3
personalized invitations remain this month → use plain "Connect" (no note) for the others; send
the follow-up DM only once they accept.** Track status in the table below.

| Coach              | Invite / Connect status | Follow-up DM sent | Reply / next step |
| ------------------ | ----------------------- | ----------------- | ----------------- |
| Allison B. CLC     | Sent                    | ☐                 |                   |
| Coach Samer Kassas | Sent                    | ☐                 |                   |
| Patrick Cotter     | Sent                    | ☐                 |                   |
| Rebecca Neirinck   | Sent                    | ☐                 |                   |
| Doreen Sebben      | Sent                    | ☐                 |                   |

### Follow-up DM — EN (once connection accepted)

> Hi {name} — thanks for connecting. I built Resumora (resumora.net) for the resume-tailoring
> step: paste a resume + job description and it aligns bullets honestly (no fabricated claims),
> ATS-safe, EN/FR/ES. For coaches, it can save hours per client, and you can offer it to clients
> or use it in your own workflow. Pro is $49 and Business is $79 — launch week has 20% off the
> first 20 with code LAUNCH20. I'd be glad to give you a free demo so you can see if it fits your
> practice: https://resumora.net/pricing?utm_source=dm&utm_medium=direct&utm_campaign=launch_first20
> (no pressure either way).

### Follow-up DM — FR

> Bonjour {name} — merci pour la connexion. J'ai créé Resumora (resumora.net) pour l'étape
> d'adaptation du CV : collez un CV + une offre d'emploi, et l'outil aligne les puces honnêtement
> (sans rien inventer), compatible ATS, FR/EN/ES. Pour un coach, cela peut faire gagner des heures
> par client — utilisable dans votre accompagnement ou à proposer à vos clients. Pro est à 49 $ et
> Business à 79 $ ; offre de lancement -20 % pour les 20 premiers avec le code LAUNCH20. Je peux
> vous faire une démo gratuite si vous voulez voir si c'est adapté :
> https://resumora.net/pricing?utm_source=dm&utm_medium=direct&utm_campaign=launch_first20
> (sans aucune pression).

### Referral / client-use pitch (if they prefer a partnership)

> Happy to set up a simple referral option: you share Resumora with clients who need fast,
> honest tailoring, and I'll share 20% of the first payment back to you (or a free Pro seat for
> your practice) — no contracts required. Want me to send a 1-page overview + demo link?

## Postiz / auto-posting (idle — manual remains active)

- Containers healthy at `http://localhost:4007` (`/health/status` 200); no channels connected.
- Meta (Facebook/Instagram) + LinkedIn app credentials placeholders are in
  `scheduler/postiz/docker-compose.yml` / `.env.example`; connection steps and callback URLs are in
  `docs/RUNBOOK.md`. Do not attempt OAuth login loops — owner completes one-time authorization.
