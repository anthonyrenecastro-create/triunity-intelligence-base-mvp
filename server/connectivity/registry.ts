import type { Capability, ConnectionConfig, ConnectionStatus } from './types.js';

const TRANSITIONS: Record<ConnectionStatus, ConnectionStatus[]> = {
  discovered: ['pending_authorization', 'connected', 'failed', 'revoked'],
  pending_authorization: ['connected', 'failed', 'revoked', 'expired'],
  connected: ['degraded', 'expired', 'revoked', 'failed'],
  degraded: ['connected', 'failed', 'revoked', 'expired'],
  expired: ['pending_authorization', 'revoked', 'failed'],
  failed: ['discovered', 'revoked'],
  revoked: ['discovered'],
};

export class ConnectionRegistry {
  private connections = new Map<string, ConnectionConfig>();

  public register(config: Omit<ConnectionConfig, 'createdAt' | 'updatedAt' | 'status'> & { status?: ConnectionStatus }): ConnectionConfig {
    const now = new Date().toISOString();
    const full: ConnectionConfig = {
      ...config,
      status: config.status || 'discovered',
      createdAt: now,
      updatedAt: now,
    };
    this.connections.set(full.id, full);
    return full;
  }

  public get(id: string): ConnectionConfig | undefined {
    return this.connections.get(id);
  }

  public list(tenantId?: string): ConnectionConfig[] {
    const all = [...this.connections.values()];
    return tenantId ? all.filter(c => c.tenantId === tenantId) : all;
  }

  public transition(id: string, next: ConnectionStatus, error?: string): ConnectionConfig {
    const conn = this.connections.get(id);
    if (!conn) throw new Error(`Unknown connection: ${id}`);
    if (!TRANSITIONS[conn.status].includes(next)) {
      throw new Error(`Invalid connection transition: ${conn.status} -> ${next}`);
    }
    conn.status = next;
    conn.updatedAt = new Date().toISOString();
    if (error) conn.lastError = error;
    return conn;
  }

  public setHealth(id: string, healthy: boolean, detail?: string): ConnectionConfig {
    const conn = this.connections.get(id);
    if (!conn) throw new Error(`Unknown connection: ${id}`);
    conn.lastHealthCheckAt = new Date().toISOString();
    if (healthy && (conn.status === 'connected' || conn.status === 'degraded')) {
      conn.status = 'connected';
      conn.lastError = undefined;
    } else if (!healthy && conn.status === 'connected') {
      conn.status = 'degraded';
      conn.lastError = detail;
    }
    conn.updatedAt = new Date().toISOString();
    return conn;
  }

  public remove(id: string): boolean {
    return this.connections.delete(id);
  }
}

export class CapabilityRegistry {
  private capabilities = new Map<string, Capability>();

  public register(capability: Capability): Capability {
    this.capabilities.set(capability.id, capability);
    return capability;
  }

  public registerMany(caps: Capability[]): void {
    for (const c of caps) this.register(c);
  }

  public get(id: string): Capability | undefined {
    return this.capabilities.get(id);
  }

  public list(connectionId?: string): Capability[] {
    const all = [...this.capabilities.values()];
    return connectionId ? all.filter(c => c.connectionId === connectionId) : all;
  }

  public removeForConnection(connectionId: string): void {
    for (const [id, cap] of this.capabilities) {
      if (cap.connectionId === connectionId) this.capabilities.delete(id);
    }
  }
}
