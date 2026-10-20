import { createHmac, timingSafeEqual } from 'node:crypto';
import type {
  AdapterContext,
  AdapterResult,
  Capability,
  ConnectionConfig,
  ConnectionKind,
  ConnectivityAdapter,
} from '../types.js';

export const WEBHOOK_CAPABILITIES: Capability[] = [
  {
    id: 'webhook.receive',
    connectionId: 'webhook-inbound',
    name: 'Receive signed webhook',
    description: 'Accepts an inbound webhook event after HMAC verification. Inbound only; never invokable from the gateway.',
    riskCategory: 'read_only',
    inputSchema: { properties: { payload: { type: 'object' }, signature: { type: 'string' } } },
    idempotent: true,
  },
];

/** Verifies a sha256 HMAC signature over the raw request body. */
export function verifyWebhookSignature(secret: string, rawBody: string, signature: string): boolean {
  const expected = createHmac('sha256', secret).update(rawBody).digest('hex');
  if (expected.length !== signature.length) return false;
  return timingSafeEqual(Buffer.from(expected), Buffer.from(signature));
}

export class WebhookAdapter implements ConnectivityAdapter {
  readonly kind: ConnectionKind = 'webhook';

  public async healthCheck(config: ConnectionConfig, ctx: AdapterContext): Promise<{ healthy: boolean; detail?: string }> {
    if (config.authEnvRef && !ctx.secret(config.authEnvRef)) {
      return { healthy: false, detail: `Signing secret ${config.authEnvRef} is not set` };
    }
    return { healthy: true, detail: 'Webhook receiver configured' };
  }

  public async discover(config: ConnectionConfig, _ctx: AdapterContext): Promise<Capability[]> {
    return WEBHOOK_CAPABILITIES.map(c => ({ ...c, connectionId: config.id }));
  }

  public async invoke(config: ConnectionConfig, capability: Capability, _input: Record<string, unknown>, _ctx: AdapterContext): Promise<AdapterResult> {
    const provenance = {
      connectionId: config.id,
      capabilityId: capability.id,
      executedAt: new Date().toISOString(),
      latencyMs: 0,
      source: 'webhook:inbound',
    };
    return {
      ok: false,
      data: null,
      provenance,
      error: 'webhook.receive is inbound-only: events arrive over HTTP to the webhook receiver route and cannot be invoked from the gateway.',
    };
  }
}
