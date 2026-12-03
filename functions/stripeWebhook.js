/**
 * Firebase HTTPS webhook — verify signature, enqueue, return 200 immediately.
 */
const path = require('path');
const { onRequest } = require('firebase-functions/v2/https');
const { enqueueStripeEvent, getQueueStats } = require('./lib/stripeWebhookQueue');
const { processStripeEvent } = require('./lib/stripeEventProcessor');
const { stripeWebhookSecrets, getStripeClient } = require('./lib/stripeSecrets');

function loadEnvFiles() {
  try {
    require('dotenv').config({ path: path.join(__dirname, '.env') });
    require('dotenv').config({ path: path.join(__dirname, '..', '.env.local') });
    require('dotenv').config({ path: path.join(__dirname, '..', '.env') });
  } catch (_) {
    /* optional */
  }
}

loadEnvFiles();

function registerStripeWebhook(exports) {
  exports.stripeWebhook = onRequest(
    {
      region: 'us-central1',
      cors: false,
      timeoutSeconds: 60,
      memory: '512MiB',
      secrets: stripeWebhookSecrets,
    },
    async (req, res) => {
      if (req.method !== 'POST') {
        res.status(405).send('Method Not Allowed');
        return;
      }

      const webhookSecret = process.env.STRIPE_WEBHOOK_SECRET;
      const stripe = getStripeClient();
      if (!webhookSecret || !stripe) {
        res.status(500).send('Stripe webhook not configured');
        return;
      }

      const sig = req.headers['stripe-signature'];
      if (!sig) {
        res.status(400).send('Missing Stripe-Signature header');
        return;
      }

      let event;
      try {
        // Cloud Functions v2 exposes the raw request bytes as req.rawBody (Buffer);
        // the auto-parsed req.body must NOT be used (it corrupts the HMAC payload).
        const rawBody = req.rawBody || req.body;
        event = stripe.webhooks.constructEvent(rawBody, sig, webhookSecret);
      } catch (err) {
        console.error('[stripeWebhook] signature verification failed', err.message);
        res.status(400).send(`Webhook Error: ${err.message}`);
        return;
      }

      const result = enqueueStripeEvent(event, {
        onProcess: async (evt) => {
          try {
            await processStripeEvent(evt, stripe);
          } catch (err) {
            console.error(
              '[stripeWebhook] unhandled processing error',
              err && err.message ? err.message : err
            );
          }
        },
      });

      res.status(200).json({
        received: true,
        eventId: event.id,
        type: event.type,
        ...result,
        queue: getQueueStats(),
      });
    }
  );
}

module.exports = { registerStripeWebhook };
