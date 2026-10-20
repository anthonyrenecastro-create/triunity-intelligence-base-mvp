import { RestAdapter } from './restAdapter.js';
import type {
  AdapterContext,
  AdapterResult,
  Capability,
  ConnectionConfig,
  ConnectionKind,
  ConnectivityAdapter,
} from '../types.js';

interface PollJob {
  timer: NodeJS.Timeout;
  consecutiveFailures: number;
}

/**
 * Polling adapter (Phase 1): runs a declared REST capability on an interval.
 * Failure tracking feeds the connection lifecycle (degraded after 3
 * consecutive failed polls); timers are unref'd so they never hold the
 * process open.
 */
export class PollingAdapter implements ConnectivityAdapter {
  readonly kind: ConnectionKind = 'polling';
  private rest = new RestAdapter();
  private jobs = new Map<string, PollJob>();

  public start(config: ConnectionConfig, makeCtx: () => AdapterContext, onDegraded: (consecutive: number) => void): void {
    this.stop(config.id);
    const intervalMs = Math.max(10_000, Number(config.settings?.intervalMs) || 60_000);
    let consecutive = 0;
    const tick = async () => {
      const caps = (config.settings?.capabilities as Capability[] | undefined) || [];
      const cap = caps[0];
      if (!cap) return;
      const res = await this.rest.invoke(config, cap, {}, makeCtx());
      consecutive = res.ok ? 0 : consecutive + 1;
      const job = this.jobs.get(config.id);
      if (job) job.consecutiveFailures = consecutive;
      if (consecutive >= 3) onDegraded(consecutive);
    };
    const timer = setInterval(tick, intervalMs);
    timer.unref?.();
    this.jobs.set(config.id, { timer, consecutiveFailures: 0 });
  }

  public stop(id: string): void {
    const job = this.jobs.get(id);
    if (job) clearInterval(job.timer);
    this.jobs.delete(id);
  }

  public jobStatus(id: string): { consecutiveFailures: number } | undefined {
    const job = this.jobs.get(id);
    return job ? { consecutiveFailures: job.consecutiveFailures } : undefined;
  }

  public async healthCheck(config: ConnectionConfig, ctx: AdapterContext): Promise<{ healthy: boolean; detail?: string }> {
    const detail = await this.rest.healthCheck(config, ctx);
    const job = this.jobs.get(config.id);
    if (job && job.consecutiveFailures >= 3) {
      return { healthy: false, detail: `Poller degraded: ${job.consecutiveFailures} consecutive failures (${detail.detail || ''})` };
    }
    return detail;
  }

  public async discover(config: ConnectionConfig, _ctx: AdapterContext): Promise<Capability[]> {
    const declared = (config.settings?.capabilities as Capability[] | undefined) || [];
    return declared.map(c => ({ ...c, connectionId: config.id }));
  }

  public async invoke(config: ConnectionConfig, capability: Capability, input: Record<string, unknown>, ctx: AdapterContext): Promise<AdapterResult> {
    // A manual poll is one REST cycle.
    return this.rest.invoke(config, capability, input, ctx);
  }
}
