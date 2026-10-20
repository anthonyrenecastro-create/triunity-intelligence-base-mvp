import assert from 'node:assert';
import { CapabilityRegistry, ConnectionRegistry } from '../server/connectivity/registry.js';
import { TrustedExecutionGateway } from '../server/connectivity/gateway.js';
import { assertPublicUrl } from '../server/connectivity/adapters/restAdapter.js';
import { verifyWebhookSignature } from '../server/connectivity/adapters/webhookAdapter.js';
import { createHmac } from 'node:crypto';
import type {
  AdapterResult,
  Capability,
  ConnectivityAdapter,
} from '../server/connectivity/types.js';

let passed = 0;
function check(name: string, fn: () => void) {
  fn();
  passed += 1;
  console.log(`ok - ${name}`);
}
async function checkAsync(name: string, fn: () => Promise<void>) {
  await fn();
  passed += 1;
  console.log(`ok - ${name}`);
}

// A stub read-only adapter: never touches the network.
const stubAdapter: ConnectivityAdapter = {
  kind: 'rest',
  async healthCheck() { return { healthy: true }; },
  async discover() { return []; },
  async invoke(config, capability): Promise<AdapterResult> {
    return {
      ok: true,
      data: { echo: capability.id },
      provenance: {
        connectionId: config.id,
        capabilityId: capability.id,
        executedAt: new Date().toISOString(),
        latencyMs: 1,
        source: 'stub',
      },
    };
  },
};

function buildGateway() {
  const connections = new ConnectionRegistry();
  const capabilities = new CapabilityRegistry();
  connections.register({
    id: 'stub-conn', name: 'Stub', kind: 'rest', tenantId: 'tenant-default', status: 'connected',
  });
  const readCap: Capability = {
    id: 'stub.read', connectionId: 'stub-conn', name: 'Read', description: 'stub read',
    riskCategory: 'read_only', inputSchema: { required: ['q'], properties: { q: { type: 'string' } } },
    idempotent: true,
  };
  const writeCap: Capability = {
    id: 'stub.write', connectionId: 'stub-conn', name: 'Write', description: 'stub write',
    riskCategory: 'consequential_write', inputSchema: {}, idempotent: false,
  };
  capabilities.registerMany([readCap, writeCap]);
  const gateway = new TrustedExecutionGateway(connections, capabilities, new Map([['rest', stubAdapter]]));
  return { gateway, connections };
}

async function main() {
  check('registry enforces lifecycle transitions', () => {
    const reg = new ConnectionRegistry();
    reg.register({ id: 'c1', name: 'C1', kind: 'rest', tenantId: 'tenant-default' });
    reg.transition('c1', 'connected');
    assert.throws(() => reg.transition('c1', 'discovered'));
  });

  await checkAsync('gateway denies unknown capability', async () => {
    const { gateway } = buildGateway();
    const res = await gateway.execute({ capabilityId: 'nope', actorId: 'owner', tenantId: 'tenant-default', ownerAuthenticated: true });
    assert.equal(res.ok, false);
    assert.match(res.error || '', /Unknown capability/);
  });

  await checkAsync('gateway denies unauthenticated execution', async () => {
    const { gateway } = buildGateway();
    const res = await gateway.execute({ capabilityId: 'stub.read', input: { q: 'x' }, actorId: 'anon', tenantId: 'tenant-default', ownerAuthenticated: false });
    assert.equal(res.ok, false);
    assert.match(res.error || '', /Owner authentication/);
  });

  await checkAsync('gateway denies tenant mismatch', async () => {
    const { gateway } = buildGateway();
    const res = await gateway.execute({ capabilityId: 'stub.read', input: { q: 'x' }, actorId: 'owner', tenantId: 'tenant-other', ownerAuthenticated: true });
    assert.equal(res.ok, false);
    assert.match(res.error || '', /Tenant mismatch/);
  });

  await checkAsync('gateway blocks write capabilities in the read-only increment', async () => {
    const { gateway } = buildGateway();
    const res = await gateway.execute({ capabilityId: 'stub.write', actorId: 'owner', tenantId: 'tenant-default', ownerAuthenticated: true });
    assert.equal(res.ok, false);
    assert.match(res.error || '', /approval workflow/);
  });

  await checkAsync('gateway validates required inputs', async () => {
    const { gateway } = buildGateway();
    const res = await gateway.execute({ capabilityId: 'stub.read', input: {}, actorId: 'owner', tenantId: 'tenant-default', ownerAuthenticated: true });
    assert.equal(res.ok, false);
    assert.match(res.error || '', /Missing required input: q/);
  });

  await checkAsync('gateway executes read-only capability and writes audit', async () => {
    const { gateway } = buildGateway();
    const res = await gateway.execute({ capabilityId: 'stub.read', input: { q: 'hello' }, actorId: 'owner', tenantId: 'tenant-default', ownerAuthenticated: true });
    assert.equal(res.ok, true);
    assert.deepEqual(res.data, { echo: 'stub.read' });
    const audit = gateway.listAudit(5);
    assert.ok(audit.some(a => a.id === res.auditId && a.decision === 'allowed'));
  });

  await checkAsync('SSRF guard blocks loopback, metadata and non-http targets', async () => {
    await assert.rejects(() => assertPublicUrl('http://127.0.0.1/admin'));
    await assert.rejects(() => assertPublicUrl('http://169.254.169.254/latest/meta-data'));
    await assert.rejects(() => assertPublicUrl('http://localhost:3000/api'));
    await assert.rejects(() => assertPublicUrl('file:///etc/passwd'));
  });

  check('webhook signature verification', () => {
    const secret = 'test-secret';
    const body = JSON.stringify({ event: 'ping' });
    const sig = createHmac('sha256', secret).update(body).digest('hex');
    assert.equal(verifyWebhookSignature(secret, body, sig), true);
    assert.equal(verifyWebhookSignature(secret, body, 'deadbeef'), false);
    assert.equal(verifyWebhookSignature(secret, body + 'x', sig), false);
  });

  console.log(`\n${passed} connectivity checks passed`);
}

main().catch(err => {
  console.error('CONNECTIVITY TEST FAILURE:', err);
  process.exit(1);
});
