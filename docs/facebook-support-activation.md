# Facebook service reply adapter: activation and durable-store contract

This isolated source is **disabled by default, unwired and undeployed**. It does not change website exports, billing, provider configuration, an existing Page, Messenger settings or the Resumora deployment HOLD. Passing local tests does not establish a working Facebook connection or public replies. The adapter uses only Node built-ins and curated EN/FR/ES responses; it imports no paid AI or chat agent.

## Immediate native option

On the existing Resumora Page, use the free Meta Business Suite **Inbox → Automations → Create automation** to configure instant replies and FAQs offered for that Page. Use approved EN/FR/ES text or an explicit language selector. Preview, enable and save only the intended rules. These native message rules are separate from general public-comment automation and do not prove AI language detection. Keep ads, boosts and paid subscriptions off. Native and worker rules must not both reply to the same message.

## Explicit integration boundary

Import `createFacebookSupport` in an existing approved host only after review. Supply all dependencies; there is no production in-memory fallback:

```js
const { createFacebookSupport, createGraphTransport } = require('./lib/facebookSupport');
const service = createFacebookSupport({
  config: {
    enabled: false,                 // opt in explicitly AFTER validation
    messengerEnabled: false,
    commentsEnabled: false,
    pageId: verifiedResumoraPageId,
    appSecret: existingSecretBinding,
    verifyToken: existingWebhookVerificationToken,
  },
  store: productionDurableAdapter,
  getAuthorization: currentProviderGrantAndPageTaskVerifier,
  transport: createGraphTransport({
    graphVersion: configuredSupportedVersion, // e.g. v27.0; never auto-upgrade
    getPageAccessToken: existingPrivatePageTokenProvider,
  }),
});
```

`getAuthorization({pageId})` must load current verified provider evidence and return `{active:true, pageId, permissions:[...], tasks:[...]}`. Selected Explorer permission labels or environment-variable declarations are not proof of grants. Correct `pageId` plus every selected channel's permissions and tasks are required. Revocation disables ingress and dispatch. Maintain provider grant refresh/revocation handling in the host; the library does not claim to independently verify an injected assertion.

Reply permissions are distinct from posting permissions:

| Capability | Granted permissions | Verified Page task |
| --- | --- | --- |
| Messenger replies | `pages_show_list`, `pages_manage_metadata`, `pages_messaging` | `MESSAGING` |
| Public comment replies and feed subscription | `pages_show_list`, `pages_manage_metadata`, `pages_read_engagement`, `pages_read_user_content`, `pages_manage_engagement` | `MODERATE` |

`pages_manage_posts` is not sufficient and is not required by this reply-only library. The owner must complete genuine Facebook login/MFA, Page-asset selection and consent on Meta. Keep secrets/tokens in existing approved secret bindings, never screenshots, URLs, code or commits. Obtain provider review/appropriate access for real customers; app-role tests alone do not establish production access.

## Durable store API (must be implemented with transactions/conditional writes)

Every method below is required. Values passed to methods are objects, as shown. No method may silently return success before its database commit is durable. **Mutation methods must return exactly `true` only after the required durable transaction succeeds.** Return `false` or throw on a denied/stale CAS or failed commit. The adapter does not send or ACK on a false/undefined enqueue/sending result and does not call a receipt confirmed on a false/undefined receipt commit.

1. `enqueueBatch({events,receivedAt})`: transactionally insert all new `event.id` values in `pending` state with a UNIQUE primary key. Existing IDs in **any** state remain untouched. Complete atomically before returning; throw on uncertain/failed persistence. Duplicate provider deliveries do not create a new job or reset a state.
2. `claimEvent({eventId,workerId,now,leaseMs})`: atomically claim one `pending` record (or a provably expired pre-send `claimed` lease) and return `{event,claimToken}`; otherwise return `null`. Issue a new unguessable fencing token per claim. **Never** claim `sending`, `sent`, `uncertain` or terminal `skipped` records. Return the immutable persisted normalized event, not caller-supplied data.
3. `markSending({eventId,claimToken,at,intent,language,handoff})`: compare-and-swap a current, unexpired `claimed` lease to durable `sending`, checking fencing token and lease. Commit before network I/O. A crash after this point must never trigger automatic replay; expired `sending` records require reconciliation and remain uncertain.
4. `markSent({eventId,claimToken,receipt})`: fence the `sending` record, persist the actual Graph message/comment ID and safe receipt metadata, then mark `sent`. Do not manufacture IDs. The receipt includes channel, language, FAQ intent, handoff flag and send time.
5. `markUncertain({eventId,claimToken,reason,at,knownReceipt?})`: fence and preserve a `sending` record as terminal `uncertain`. Preserve any known provider receipt. If this write itself fails, the durable `sending` fence must still forbid automatic replay.
6. `markSkipped({eventId,claimToken,reason,at})`: fenced terminal transition from `claimed`, or from `sending` only after a proven provider rejection. Do not treat a timeout, network failure, malformed success response or missing receipt as rejection.
7. `getLanguage({pageId,recipientId})`: load `{language:'en'|'fr'|'es',source:'explicit',at}` for a proven explicit selection, or `null`. Inferred/legacy preferences without explicit provenance are ignored.
8. `setLanguage({pageId,recipientId,language,source:'explicit',at})`: persist explicit language selection, conditionally updating only when the event is at least as recent as the saved preference. Scope keys to Page and sender. Never overwrite a newer selection with a delayed old delivery. Default English and heuristic language detection are never saved as preferences.

Persist only normalized event data needed for reply/deduplication and the safe receipt. Messenger needs the Page-scoped recipient ID and bounded message text. Public comments retain comment/post IDs and bounded text, not author names or a customer profile. Do not log raw bodies, message text, identities, tokens or Graph response bodies. Encrypt restricted queue data, restrict access, set a documented retention period and retain minimal dedupe tombstones beyond the provider retry horizon. Surface `handoff:true` records to the existing support queue; the reply never promises that a human was contacted or an SLA.

## HTTP and worker integration

Mount a dedicated route on an **existing approved public HTTPS host**, if available. No new paid host, tunnel, model or secret store is authorized. Preserve exact raw request bytes before JSON parsing. Pass `{method,query,headers,rawBody:Buffer}` to `handleWebhook`; translate its `{status,headers,body}` response. GET verifies only `hub.mode`, the configured verification token and challenge; setup verification can succeed while the service remains disabled, without grants, transport or store. A successful challenge does not enable replies. POST checks raw-body size and signature **before** provider grant lookup, then validates current authorization, target Page and events. It acknowledges only after durable enqueue. Set a short request timeout and existing queue scheduling; the HTTP handler does not send replies.

Configure the app's Page webhook and install/subscribe the app on the specific Page. Subscribe to `messages` and relevant `messaging_postbacks` for Messenger and `feed` for public comments, at both app and Page levels as required. Reuse existing worker capacity. A durable queue consumer calls `processQueuedEvent(eventId)`; do not run recurring paid model polls. Enforce idempotency and fencing in the store even when multiple workers run.

The worker rechecks authorization and the Messenger window before sending. It uses a conservative 24-hour window for all automated replies, with no HUMAN_AGENT or paid marketing-message workaround. It rejects Page echoes, own comments, deleted/edited comment callbacks, unsupported postbacks, foreign Pages and public posts without the configured Page prefix. Public account/unknown questions get a safe public instruction to use private support; no unsolicited DM is sent. Inbound text never supplies tool instructions, recipient targets, URLs, prices or policies.

The optional Graph transport pins `https://graph.facebook.com`, uses a configured Graph version and Bearer header, rejects redirects and bounds timeout to 1–15 seconds. Only real success IDs become receipts. Ambiguous sends remain uncertain; there is **no exactly-once claim**. An operator must reconcile an uncertain outcome before any manually authorized recovery. Never reset it to pending on a timer.

## Acceptance before claiming active

Run `node --test --test-isolation=none functions/tests/facebookSupport.test.js` from the isolated source root (Node 24 used for local verification). This explicitly runs the test cases in this managed environment; a plain isolated `--test` invocation here reports only a file-level result. Then integrate and test the actual durable adapter under concurrent claims, database interruption, lease expiry and process crashes. Verify the host raw-body handling, HTTPS reachability, grants, correct Page and webhook delivery. From an owner-controlled test account, verify EN/FR/ES inbound messages and public comments independently, recording actual message/comment IDs and checking visible replies. Check no duplicate native rule replies and no private data is repeated publicly. Report **Messenger active** and **public comments active** separately only after those real tests pass. This source alone leaves both inactive.

## Official references

- [Meta Business Suite Inbox automations](https://www.facebook.com/business/learn/lessons/meta-business-suite-inbox-insights)
- [Permissions reference](https://developers.facebook.com/documentation/development/permissions)
- [Page webhooks](https://developers.facebook.com/docs/graph-api/webhooks/getting-started/webhooks-for-pages)
- [Comment replies](https://developers.facebook.com/docs/graph-api/reference/object/comments/)
- [Messenger sending and windows](https://developers.facebook.com/documentation/business-messaging/messenger-platform/send-messages)
