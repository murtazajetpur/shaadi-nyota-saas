import { makePaddleSandboxWebhook, readPaddleSandboxWebhookSecret } from '../server/paddle-sandbox.js';

export default {
  fetch: makePaddleSandboxWebhook({
    getWebhookSecret: () => readPaddleSandboxWebhookSecret(process.env),
  }),
};
