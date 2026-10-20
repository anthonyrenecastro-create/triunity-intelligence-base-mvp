// UICL — Universal Integration & Connectivity Layer (Phase 1)
// Core contracts shared by adapters, registries, and the execution gateway.

export type ConnectionKind =
  | 'rest' | 'graphql' | 'openapi' | 'webhook' | 'websocket'
  | 'polling' | 'sql' | 'local_agent' | 'mcp';

export type ConnectionStatus =
  | 'discovered' | 'pending_authorization' | 'connected'
  | 'degraded' | 'expired' | 'revoked' | 'failed';

export type RiskCategory =
  | 'read_only' | 'reversible_write' | 'consequential_write' | 'prohibited';

export interface ConnectionConfig {
  id: string;
  name: string;
  kind: ConnectionKind;
  tenantId: string;
  status: ConnectionStatus;
  baseUrl?: string;
  /** Name of the environment variable holding the credential. Never the secret itself. */
  authEnvRef?: string;
  /** Adapter-specific settings (paths, intervals, declared capabilities...). */
  settings?: Record<string, unknown>;
  createdAt: string;
  updatedAt: string;
  lastHealthCheckAt?: string;
  lastError?: string;
}

export interface Capability {
  id: string;
  connectionId: string;
  name: string;
  description: string;
  riskCategory: RiskCategory;
  /** Minimal JSON-schema-like shape: required keys + primitive types. */
  inputSchema: {
    required?: string[];
    properties?: Record<string, { type: 'string' | 'number' | 'boolean' | 'object' | 'array' }>;
  };
  idempotent: boolean;
  /** Adapter-specific routing (e.g. REST method + path template). */
  route?: { method: string; path: string };
}

export interface AdapterContext {
  tenantId: string;
  actorId: string;
  timeoutMs: number;
  /** Resolve a credential by environment-variable name. Returns undefined when unset. */
  secret: (envRef: string) => string | undefined;
}

export interface ProvenanceRecord {
  connectionId: string;
  capabilityId: string;
  executedAt: string;
  latencyMs: number;
  source: string;
}

export interface AdapterResult {
  ok: boolean;
  data: unknown;
  provenance: ProvenanceRecord;
  error?: string;
}

export interface ConnectivityAdapter {
  readonly kind: ConnectionKind;
  healthCheck(config: ConnectionConfig, ctx: AdapterContext): Promise<{ healthy: boolean; detail?: string }>;
  discover(config: ConnectionConfig, ctx: AdapterContext): Promise<Capability[]>;
  invoke(config: ConnectionConfig, capability: Capability, input: Record<string, unknown>, ctx: AdapterContext): Promise<AdapterResult>;
}
