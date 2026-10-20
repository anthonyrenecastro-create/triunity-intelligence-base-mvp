import { CapabilityRegistry, ConnectionRegistry } from './registry.js';
import { TrustedExecutionGateway } from './gateway.js';
import { RestAdapter } from './adapters/restAdapter.js';
import { SqlAdapter, SQL_CAPABILITIES } from './adapters/sqlAdapter.js';
import { WebhookAdapter, WEBHOOK_CAPABILITIES } from './adapters/webhookAdapter.js';
import { PollingAdapter } from './adapters/pollingAdapter.js';
import { LocalAgentAdapter, LOCAL_AGENT_CAPABILITIES } from './adapters/localAgentAdapter.js';
import type { ConnectivityAdapter } from './types.js';

export const connectionRegistry = new ConnectionRegistry();
export const capabilityRegistry = new CapabilityRegistry();

export const adapters = new Map<string, ConnectivityAdapter>([
  ['rest', new RestAdapter()],
  ['polling', new PollingAdapter()],
  ['sql', new SqlAdapter()],
  ['webhook', new WebhookAdapter()],
  ['local_agent', new LocalAgentAdapter()],
]);

export const gateway = new TrustedExecutionGateway(connectionRegistry, capabilityRegistry, adapters);

// Built-in connections (Phase 1 seeds). The MCAL SQL connection is live: it
// is backed by the in-process SQLite tenant store.
connectionRegistry.register({
  id: 'mcal-sql',
  name: 'MCAL SQLite Tenant Store',
  kind: 'sql',
  tenantId: 'tenant-default',
  status: 'connected',
});
capabilityRegistry.registerMany(SQL_CAPABILITIES);

connectionRegistry.register({
  id: 'local-agent',
  name: 'Local Agent (unpaired)',
  kind: 'local_agent',
  tenantId: 'tenant-default',
});
capabilityRegistry.registerMany(LOCAL_AGENT_CAPABILITIES);

connectionRegistry.register({
  id: 'webhook-inbound',
  name: 'Inbound Webhooks',
  kind: 'webhook',
  tenantId: 'tenant-default',
  status: 'connected',
  authEnvRef: 'WEBHOOK_SIGNING_SECRET',
});
capabilityRegistry.registerMany(WEBHOOK_CAPABILITIES);

export * from './types.js';
export { TrustedExecutionGateway } from './gateway.js';
export type { AuditEntry, ExecutionEvidence, ExecutionRequest } from './gateway.js';
