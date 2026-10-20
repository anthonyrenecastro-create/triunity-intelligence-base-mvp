import { mcalStorage } from '../../mcal/storage.js';
import { sqliteTenantStore } from '../../mcal/sqliteStorage.js';
import type {
  AdapterContext,
  AdapterResult,
  Capability,
  ConnectionConfig,
  ConnectionKind,
  ConnectivityAdapter,
} from '../types.js';

/**
 * Scoped SQL adapter (Phase 1): exposes the MCAL tenant store through a
 * fixed set of parameterized capability templates. Callers never supply
 * raw SQL; every capability maps to a prepared store operation.
 */
export const SQL_CAPABILITIES: Capability[] = [
  {
    id: 'mcal.get_tenant_state',
    connectionId: 'mcal-sql',
    name: 'Get tenant MCAL state',
    description: 'Returns the ACR/RCL/PKM state for one tenant from the SQLite store.',
    riskCategory: 'read_only',
    inputSchema: { properties: { tenantId: { type: 'string' } } },
    idempotent: true,
  },
  {
    id: 'mcal.search_memory',
    connectionId: 'mcal-sql',
    name: 'Search tenant memory',
    description: 'Vector search across PKM facts and RCL episodes for one tenant.',
    riskCategory: 'read_only',
    inputSchema: {
      required: ['query'],
      properties: { query: { type: 'string' }, tenantId: { type: 'string' }, topK: { type: 'number' } },
    },
    idempotent: true,
  },
  {
    id: 'mcal.list_tenants',
    connectionId: 'mcal-sql',
    name: 'List tenants',
    description: 'Lists the tenants registered in the MCAL SQLite store.',
    riskCategory: 'read_only',
    inputSchema: {},
    idempotent: true,
  },
];

export class SqlAdapter implements ConnectivityAdapter {
  readonly kind: ConnectionKind = 'sql';

  public async healthCheck(_config: ConnectionConfig, _ctx: AdapterContext): Promise<{ healthy: boolean; detail?: string }> {
    return { healthy: true, detail: 'SQLite tenant store (in-process)' };
  }

  public async discover(config: ConnectionConfig, _ctx: AdapterContext): Promise<Capability[]> {
    return SQL_CAPABILITIES.map(c => ({ ...c, connectionId: config.id }));
  }

  public async invoke(config: ConnectionConfig, capability: Capability, input: Record<string, unknown>, ctx: AdapterContext): Promise<AdapterResult> {
    const started = Date.now();
    const provenance = {
      connectionId: config.id,
      capabilityId: capability.id,
      executedAt: new Date().toISOString(),
      latencyMs: 0,
      source: 'sqlite:mcal',
    };
    try {
      const tenantId = typeof input.tenantId === 'string' ? input.tenantId : ctx.tenantId;
      let data: unknown;
      switch (capability.id) {
        case 'mcal.get_tenant_state':
          data = mcalStorage.getTenantState(tenantId);
          break;
        case 'mcal.search_memory': {
          const query = String(input.query || '');
          const topK = typeof input.topK === 'number' ? Math.min(Math.max(input.topK, 1), 25) : 5;
          data = sqliteTenantStore.vectorSearch(query, tenantId, topK);
          break;
        }
        case 'mcal.list_tenants':
          data = sqliteTenantStore.listTenants();
          break;
        default:
          throw new Error(`Unknown SQL capability: ${capability.id}`);
      }
      provenance.latencyMs = Date.now() - started;
      return { ok: true, data, provenance };
    } catch (err: any) {
      provenance.latencyMs = Date.now() - started;
      return { ok: false, data: null, provenance, error: err.message || 'SQL invoke failed' };
    }
  }
}
