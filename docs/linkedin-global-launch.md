# LinkedIn Global Launch — Resumora

## Company Page

- **URL:** https://www.linkedin.com/company/resumora369
- **Admin id:** 144269826
- EN (default), FR, and ES taglines/descriptions already saved on the page.

## Native video post captions (paste with the staged MP4)

Videos: `D:\BossMind\bossmind-resumora-reconcile\public\social-ready\tailor-{en,fr,es}.mp4` (1080×1920, verified).

### English (`tailor-en.mp4`)

> Your resume shouldn't look like a copy of the job posting — recruiters notice. Here's a 3-step way to tailor it honestly:
>
> 1. Pick one requirement you genuinely meet.
> 2. Back it with your own result (a number, project, or outcome).
> 3. Rewrite the bullet in your own words.
>
> That turns a job description into your story. Try it on your next application → resumora.net
>
> #ResumeTips #JobSearch #CareerAdvice #ResumeWriting #GetHired

### French (`tailor-fr.mp4`)

> Votre CV ne devrait pas ressembler à une copie de l'offre d'emploi — les recruteurs le remarquent. Une méthode en 3 étapes pour l'adapter honnêtement :
>
> 1. Choisissez une exigence que vous remplissez vraiment.
> 2. Appuyez-la sur votre propre résultat.
> 3. Reformulez le point avec vos propres mots.
>
> Transformez une description de poste en votre histoire → resumora.net
>
> #CV #Emploi #ConseilsCV #RechercheEmploi #Carrière

### Spanish (`tailor-es.mp4`)

> Tu currículum no debería parecer una copia de la oferta de empleo — los reclutadores lo notan. Un método de 3 pasos para adaptarlo con honestidad:
>
> 1. Elige un requisito que cumplas de verdad.
> 2. Respáldalo con tu propio resultado.
> 3. Reescribe el punto con tus propias palabras.
>
> Convierte una descripción de puesto en tu historia → resumora.net
>
> #Currículum #BúsquedaDeEmpleo #ConsejosDeCarrera #CV #Empleo

## 2-week free organic schedule

### Week 1 — Company Page (native video posts)

| Day | Action                                                         |
| --- | -------------------------------------------------------------- |
| Mon | Post `tailor-en.mp4` (EN caption) as Company Page native video |
| Wed | Post `tailor-fr.mp4` (FR caption)                              |
| Fri | Post `tailor-es.mp4` (ES caption)                              |

### Week 2 — founder profile + Company Page + article topics

| Day | Action                                                                                                                              |
| --- | ----------------------------------------------------------------------------------------------------------------------------------- |
| Mon | Founder profile post (EN): "3 signs your resume is a copy of the job posting — and how to fix it." Link to resumora.net             |
| Wed | Company Page text post (EN): poll — "Do you tailor your resume per application? Yes / Sometimes / No"                               |
| Fri | Publish a LinkedIn Article (EN): "Tailor, don't template: how to make every application feel personal" (FR/ES follow-ups in Week 3) |

**Newsletter topics (EN/FR/ES):** "ATS-proof your resume" · "Rédigez un CV adapté à l'offre" · "Adapta tu CV sin copiarlo".

## Premium note (skipped)

Custom CTA button and featured media are locked behind LinkedIn Premium — **not purchased**. Organic posts + the website footer link are the active channels.

## LinkedIn Developer App steps (for API / Postiz auto-posting later)

1. Create an app at https://developer.linkedin.com (My Apps → Create app) with the Resumora Company Page (`resumora369`) as the app's page.
2. Under **Products**, request **"Share on LinkedIn"** (`w_member_social` for personal posts) and **"Community Management API"** (`w_organization_social` for Company Page posts).
3. Add the OAuth **redirect URI** matching Postiz:
   - local: `http://localhost:4007/integrations/social/linkedin`
   - prod: `https://<postiz-host>/integrations/social/linkedin`
4. Copy the **Client ID** and **Client Secret**, then add to Postiz env and restart:
   ```env
   LINKEDIN_CLIENT_ID=<client-id>
   LINKEDIN_CLIENT_SECRET=<client-secret>
   ```
5. Restart Postiz, open Settings → Channels → LinkedIn, connect the personal account (admin) and the `resumora369` Company Page.

## Publishing via the ready script (no Postiz login needed)

`scripts/publish-linkedin.mjs` posts a native video directly via the LinkedIn v2 UGC API. It is **ready but requires a token** — no LinkedIn token is stored yet (owner action: obtain an OAuth2 token with `w_organization_social`, or connect Postiz and export its token).

```powershell
# One-time (owner): export a valid token + the author URN, then publish each reel
$env:LINKEDIN_ACCESS_TOKEN = "<paste OAuth2 token>"
$env:LINKEDIN_AUTHOR_URN  = "urn:li:organization:144269826"   # Resumora Company Page

node scripts/publish-linkedin.mjs --lang en --dry-run
node scripts/publish-linkedin.mjs --lang en
node scripts/publish-linkedin.mjs --lang fr
node scripts/publish-linkedin.mjs --lang es
```

The script: (1) `registerUpload` → uploadUrl + asset URN, (2) PUT the MP4, (3) create a `ugcPosts` VIDEO post. It reads `tailor-{en,fr,es}.mp4` + captions from `public/social-ready/`, enforces the 200 MB limit, and supports `--video`/`--caption` overrides. Dry-run validates paths without posting.

## Staged assets (reference)

- MP4: `tailor-en.mp4`, `tailor-fr.mp4`, `tailor-es.mp4` (in `public/social-ready/`).
- Captions: `tiktok-tailor-{en,fr,es}.txt`, `instagram-tailor-{en,fr,es}.txt` (TikTok/IG style; LinkedIn captions above are the professional variants).
- App icon (for TikTok portal): `public/tiktok-app-icon-1024.png`.
