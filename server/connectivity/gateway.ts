import type {
  AdapterContext,
  Capability,
  ConnectivityAdapter,
  ProvenanceRecord,
  RiskCategory,
} from './types.js';
import { CapabilityRegistry, ConnectionRegistry } from './registry.js';

export interface ExecutionRequest {
  capabilityId: string;
  input?: Record<string, unknown>;
  actorId: string;
  tenantId: string;
  /** Gateway execution requires an authenticated owner in this increment. */
  ownerAuthenticated: boolean;
  timeoutMs?: number;
}

export interface AuditEntry {
  id: string;
  timestamp: string;
  actorId: string;
  tenantId: string;
  connectionId?: string;
  capabilityId: string;
  riskCategory?: RiskCategory;
  decision: 'allowed' | 'denied' | 'error';
  reason?: string;
  latencyMs?: number;
}

export interface ExecutionEvidence {
  ok: boolean;
  data: unknown;
  provenance?: ProvenanceRecord;
  auditId: string;
  error?: string;
}

const MAX_AUDIT = 500;
const DEFAULT_TIMEOUT_MS = 15_000;
const MAX_TIMEOUT_MS = 60_000;

/**
 * Trusted Execution Gateway (Phase 3, read-only increment).
 * Pipeline: resolve capability -> connection/tenant checks -> authentication
 * -> risk policy (read_only only) -> input schema validation -> circuit
 * breaker -> adapter invocation with bounded retry for idempotent reads ->
 * provenance + durable audit entry. No stage may be skipped: authorization
 * is never influenced by routing or relevance scores.
 */
export class TrustedExecutionGateway {
  private audit: AuditEntry[] = [];
  private breakers = new Map<string, { failures: number; openUntil: number }>();

  constructor(
    private connections: ConnectionRegistry,
    private capabilities: CapabilityRegistry,
    private adapters: Map<string, ConnectivityAdapter>,
  ) {}

  public listAudit(limit = 100): AuditEntry[] {
    return this.audit.slice(-limit).reverse();
  }

  private record(entry: Omit<AuditEntry, 'id' | 'timestamp'>): string {
    const full: AuditEntry = {
      ...entry,
      id: `audit-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      timestamp: new Date().toISOString(),
    };
    this.audit.push(full);
    if (this.audit.length > MAX_AUDIT) this.audit.splice(0, this.audit.length - MAX_AUDIT);
    return full.id;
  }

  private validateInput(capability: Capability, input: Record<string, unknown>): string | null {
    const schema = capability.inputSchema || {};
    for (const key of schema.required || []) {
      if (input[key] === undefined || input[key] === null) return `Missing required input: ${key}`;
    }
    for (const [key, spec] of Object.entries(schema.properties || {})) {
      const value = input[key];
      if (value === undefined) continue;
      const actual = Array.isArray(value) ? 'array' : typeof value;
      if (actual !== spec.type) return `Input ${key} must be of type ${spec.type}`;
    }
    return null;
  }

  private breakerOpen(connectionId: string): boolean {
    const b = this.breakers.get(connectionId);
    return !!b && b.openUntil > Date.now();
  }

  private breakerSuccess(connectionId: string): void {
    this.breakers.delete(connectionId);
  }

  private breakerFailure(connectionId: string): void {
    const b = this.breakers.get(connectionId) || { failures: 0, openUntil: 0 };
    b.failures += 1;
    if (b.failures >= 3) b.openUntil = Date.now() + 30_000;
    this.breakers.set(connectionId, b);
  }

  public async execute(req: ExecutionRequest): Promise<ExecutionEvidence> {
    const input = req.input || {};
    const capability = this.capabilities.get(req.capabilityId);
    if (!capability) {
      const auditId = this.record({
        actorId: req.actorId, tenantId: req.tenantId, capabilityId: req.capabilityId,
        decision: 'denied', reason: 'Unknown capability',
      });
      return { ok: false, data: null, auditId, error: `Unknown capability: ${req.capabilityId}` };
    }

    const base = {
      actorId: req.actorId,
      tenantId: req.tenantId,
      connectionId: capability.connectionId,
      capabilityId: capability.id,
      riskCategory: capability.riskCategory,
    };
    const deny = (reason: string): ExecutionEvidence => ({
      ok: false,
      data: null,
      auditId: this.record({ ...base, decision: 'denied', reason }),
      error: reason,
    });

    const connection = this.connections.get(capability.connectionId);
    if (!connection) return deny(`Unknown connection: ${capability.connectionId}`);
    if (connection.status === 'revoked') return deny(`Connection ${connection.id} is revoked`);
    if (connection.tenantId !== req.tenantId) return deny('Tenant mismatch: the connection belongs to another tenant');
    if (!req.ownerAuthenticated) return deny('Owner authentication is required for gateway execution');

    // Risk policy: this increment executes read-only capabilities only.
    if (capability.riskCategory === 'prohibited') {
      return deny(`Capability ${capability.id} is classified 'prohibited'`);
    }
    if (capability.riskCategory !== 'read_only') {
      return deny(`Capability ${capability.id} is classified '${capability.riskCategory}' and requires the owner approval workflow, which is not enabled in this increment`);
    }

    const validationError = this.validateInput(capability, input);
    if (validationError) return deny(validationError);

    if (this.breakerOpen(connection.id)) {
      return deny(`Circuit breaker is open for connection ${connection.id}; retry later`);
    }

    const adapter = this.adapters.get(connection.kind);
    if (!adapter) return deny(`No adapter registered for connection kind '${connection.kind}'`);

    const ctx: AdapterContext = {
      tenantId: req.tenantId,
      actorId: req.actorId,
      timeoutMs: Math.min(Math.max(req.timeoutMs || DEFAULT_TIMEOUT_MS, 1_000), MAX_TIMEOUT_MS),
      secret: (envRef: string) => process.env[envRef],
    };

    const attempts = capability.idempotent ? 2 : 1;
    let lastError = 'Adapter invocation failed';
    for (let attempt = 0; attempt < attempts; attempt++) {
      const result = await adapter.invoke(connection, capability, input, ctx);
      if (result.ok) {
        this.breakerSuccess(connection.id);
        const auditId = this.record({ ...base, decision: 'allowed', latencyMs: result.provenance.latencyMs });
        return { ok: true, data: result.data, provenance: result.provenance, auditId };
      }
      lastError = result.error || lastError;
      if (attempt + 1 < attempts) await new Promise(r => setTimeout(r, 250));
    }

    this.breakerFailure(connection.id);
    const auditId = this.record({ ...base, decision: 'error', reason: lastError });
    return { ok: false, data: null, auditId, error: lastError };
  }
}
