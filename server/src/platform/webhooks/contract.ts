import { SIGNATURE_HEADER, SIGNATURE_TOLERANCE_SECONDS } from './sign.js';

/** MUT-1783: the notice as the contract publishes it (`webhooks` in openapi.yaml), for the people who build a receiver. */
export const PARTNER_WEBHOOK_CONTRACT = {
  partnerEvent: {
    post: {
      tags: ['Partner apps'],
      summary: 'Something changed on a connected profile (MUT-1783)',
      description:
        `Sent to the address the operator registered for the connection, soon after the change and at the latest within a minute. It says what changed, never the value: read again. \`employee.created\`, \`employee.updated\` and \`employee.ended\` (MUT-1822) go only to apps that may read the people directory: \`entityId\` is the employee, \`version\` the change’s \`seq\` in the directory’s own feed, and an app hears of its own writes too. \`payroll.payslip_filed\`, \`payroll.paid\` and \`payroll.reverted\` (MUT-2431) go only to apps that may file months of hours: \`entityId\` is the filing, \`version\` its \`stateVersion\`; set the state from what you read, not from the type. Every notice is also in GET /partner/v1/{provider}/events, where \`seq\` is this \`id\`.\n\n` +
        `Check it before anything else: \`${SIGNATURE_HEADER}: t=<unix seconds>,v1=<hex>\` (two \`v1\` while a secret is being replaced).\n` +
        `1. Take the raw body, byte for byte, before parsing it.\n` +
        `2. Compute the hex HMAC-SHA256 of \`t + "." + body\` under your secret.\n` +
        `3. Accept when it equals any \`v1\`, compared in constant time, and \`t\` is within ${SIGNATURE_TOLERANCE_SECONDS / 60} minutes of now.\n\n` +
        `Answer 2xx within 5 seconds and do the work after. Anything else, a redirect included, is tried again after 1, 5, 15 and 60 minutes, then every hour for 72 hours. The same \`id\` may arrive twice, and notices may arrive out of order: act on \`version\`, not on the order. Ignore a \`type\` you do not know.`,
      requestBody: {
        required: true,
        content: {
          'application/json': {
            schema: {
              type: 'object',
              required: ['id', 'type', 'profileId', 'version', 'at'],
              properties: {
                id: { type: 'string', example: '4211' },
                type: { type: 'string', example: 'entitlements.changed' },
                profileId: { type: 'string', format: 'uuid' },
                version: { type: 'integer' },
                entityId: { type: 'string', format: 'uuid', description: 'The customer, matter, ledger event, employee or payroll filing of an entity event' },
                at: { type: 'string', format: 'date-time' },
              },
            },
          },
        },
      },
      responses: { '2XX': { description: 'Received' } },
    },
  },
};
