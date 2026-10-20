import type {
  AdapterContext,
  AdapterResult,
  Capability,
  ConnectionConfig,
  ConnectionKind,
  ConnectivityAdapter,
} from '../types.js';

export const LOCAL_AGENT_CAPABILITIES: Capability[] = [
  {
    id: 'local.read_file',
    connectionId: 'local-agent',
    name: 'Read local file',
    description: 'NOT IMPLEMENTED: reading files on the host machine stays disabled until a local agent with an approved trust policy is paired (Phase 6).',
    riskCategory: 'prohibited',
    inputSchema: { required: ['path'], properties: { path: { type: 'string' } } },
    idempotent: true,
  },
  {
    id: 'local.run_command',
    connectionId: 'local-agent',
    name: 'Run local command',
    description: 'NOT IMPLEMENTED: executing commands on the host machine stays disabled until a local agent with an approved trust policy is paired (Phase 6).',
    riskCategory: 'prohibited',
    inputSchema: { required: ['command'], properties: { command: { type: 'string' } } },
    idempotent: false,
  },
];

/**
 * Local-agent interface contract (Phase 1): declares the file/command
 * capabilities a future local agent would offer, but every capability is
 * classified 'prohibited' and invoke() refuses to execute. Pairing a real
 * local agent under an approved policy is Phase 6 scope.
 */
export class LocalAgentAdapter implements ConnectivityAdapter {
  readonly kind: ConnectionKind = 'local_agent';

  public async healthCheck(_config: ConnectionConfig, _ctx: AdapterContext): Promise<{ healthy: boolean; detail?: string }> {
    return { healthy: false, detail: 'No local agent is paired with this deployment' };
  }

  public async discover(config: ConnectionConfig, _ctx: AdapterContext): Promise<Capability[]> {
    return LOCAL_AGENT_CAPABILITIES.map(c => ({ ...c, connectionId: config.id }));
  }

  public async invoke(config: ConnectionConfig, capability: Capability, _input: Record<string, unknown>, _ctx: AdapterContext): Promise<AdapterResult> {
    const provenance = {
      connectionId: config.id,
      capabilityId: capability.id,
      executedAt: new Date().toISOString(),
      latencyMs: 0,
      source: 'local_agent',
    };
    return {
      ok: false,
      data: null,
      provenance,
      error: `Capability ${capability.id} is classified '${capability.riskCategory}' with no paired local agent. Pairing requires an approved trust policy (Phase 6).`,
    };
  }
}
