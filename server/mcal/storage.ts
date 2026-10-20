import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import {
  MCALState,
  ACRRecord,
  RCLEpisode,
  PKMRecord,
  MCALOperationalTelemetry,
} from './types.js';
import { sqliteTenantStore } from './sqliteStorage.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DATA_DIR = path.resolve(__dirname, '../../data');
const STORE_PATH = path.join(DATA_DIR, 'mcal_store.json');
const TELEMETRY_PATH = path.join(DATA_DIR, 'mcal_telemetry.json');
const DEFAULT_TENANT = 'tenant-default';

const INITIAL_PKM_BASELINE: PKMRecord[] = [
  {
    id: 'pkm-1',
    category: 'entity',
    key: 'BTC',
    value: 'Bitcoin: Benchmark proof-of-work decentralized asset with strict 21M supply cap.',
    relationSubject: 'BTC',
    relationPredicate: 'isStoreOfValue',
    relationObject: 'CryptoEconomy',
    retrievalRelevance: 0.95,
    sourceReliability: 0.98,
    factualVerification: 0.99,
    provenance: 'verified_fact',
    status: 'active',
    lastVerifiedAt: new Date().toISOString(),
    createdAt: new Date().toISOString(),
    accessCount: 12,
  },
  {
    id: 'pkm-2',
    category: 'entity',
    key: 'NVDA',
    value: 'NVIDIA: Dominant enterprise AI accelerated compute, GPU architecture, and CUDA ecosystem vendor.',
    relationSubject: 'NVDA',
    relationPredicate: 'dominatesMarket',
    relationObject: 'AI_Hardware',
    retrievalRelevance: 0.92,
    sourceReliability: 0.96,
    factualVerification: 0.98,
    provenance: 'verified_fact',
    status: 'active',
    lastVerifiedAt: new Date().toISOString(),
    createdAt: new Date().toISOString(),
    accessCount: 9,
  },
  {
    id: 'pkm-3',
    category: 'academic',
    key: 'Attention Mechanisms',
    value: 'Vaswani et al. scaled dot-product attention; modern continuous attention networks utilize parabolic focal collimation to reduce hallucination.',
    relationSubject: 'ContinuousAttention',
    relationPredicate: 'reducesDrift',
    relationObject: 'LLM_Hallucination',
    retrievalRelevance: 0.88,
    sourceReliability: 0.95,
    factualVerification: 0.94,
    provenance: 'verified_fact',
    status: 'active',
    lastVerifiedAt: new Date().toISOString(),
    createdAt: new Date().toISOString(),
    accessCount: 6,
  },
  {
    id: 'pkm-4',
    category: 'market',
    key: 'Fed Policy Benchmark',
    value: 'Federal Reserve rate expectations benchmarked near 4.25%-4.50%, influencing tech valuations and debt yields.',
    relationSubject: 'FedInterestRate',
    relationPredicate: 'impacts',
    relationObject: '10Y_TreasuryYield',
    retrievalRelevance: 0.85,
    sourceReliability: 0.92,
    factualVerification: 0.91,
    provenance: 'verified_fact',
    status: 'active',
    lastVerifiedAt: new Date().toISOString(),
    createdAt: new Date().toISOString(),
    accessCount: 5,
  },
  {
    id: 'pkm-5',
    category: 'preference',
    key: 'Triunity Operational Stance',
    value: 'Conversational persona augmented by backend Euler Governor e^{ix}=cos(x)+i*sin(x), Dual Parabolic Optics, and MCAL active calibration.',
    retrievalRelevance: 0.99,
    sourceReliability: 0.99,
    factualVerification: 0.99,
    provenance: 'verified_fact',
    status: 'active',
    lastVerifiedAt: new Date().toISOString(),
    createdAt: new Date().toISOString(),
    accessCount: 15,
  },
];

const INITIAL_RCL_BASELINE: RCLEpisode[] = [
  {
    id: 'rcl-init-0',
    timestamp: new Date().toISOString(),
    sourceMessageRange: {
      startId: 'genesis-0',
      endId: 'genesis-1',
      messageCount: 2,
    },
    summary: 'System initialized MCAL active ledger. Calibrated baseline epistemics and continuous feed synchronization.',
    keyDecisions: [
      'Activated Euler Identity phase governor',
      'Established dual parabolic macro and lateral collimation targets',
    ],
    unresolvedQuestions: [],
    feedDeltas: ['Synchronized initial baseline across Finance, News, Sports, Academic, Shopping feeds.'],
    compressionRatio: 0.2,
    reintroducedCount: 0,
  },
];

interface TelemetryState {
  pciStats: MCALState['pciStats'];
  latestTelemetry?: MCALOperationalTelemetry;
}

/**
 * MCAL storage facade. Since the Phase 0 consolidation, the SQLite tenant
 * store is the single system of record for ACR/RCL/PKM records. This class
 * keeps only operational telemetry (PCI stats + latest pipeline telemetry)
 * in a small JSON sidecar, and owns the one-time legacy JSON migration.
 */
export class MCALStorage {
  private telemetry: TelemetryState;
  private migrationDone = false;

  constructor() {
    this.ensureDataDir();
    this.telemetry = this.loadTelemetry();
  }

  private ensureDataDir() {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
  }

  private loadTelemetry(): TelemetryState {
    // Prefer the telemetry sidecar; fall back to stats in the legacy store.
    for (const file of [TELEMETRY_PATH, STORE_PATH]) {
      try {
        if (fs.existsSync(file)) {
          const parsed = JSON.parse(fs.readFileSync(file, 'utf-8'));
          if (parsed && parsed.pciStats) {
            return { pciStats: parsed.pciStats, latestTelemetry: parsed.latestTelemetry };
          }
        }
      } catch {
        // Try the next source.
      }
    }
    return {
      pciStats: {
        totalSearches: 0,
        averagePrecision: 0.92,
        lastEvaluationAt: new Date().toISOString(),
      },
    };
  }

  private persistTelemetry(): void {
    try {
      this.ensureDataDir();
      const tmpPath = `${TELEMETRY_PATH}.tmp`;
      fs.writeFileSync(tmpPath, JSON.stringify(this.telemetry, null, 2), 'utf-8');
      fs.renameSync(tmpPath, TELEMETRY_PATH);
    } catch (err) {
      console.error('[MCALStorage] Error persisting telemetry:', err);
    }
  }

  /**
   * One-time migration: import records still living in the legacy JSON
   * store (mcal_store.json) into the SQLite tenant store, then archive the
   * legacy file as a timestamped backup. Safe to call repeatedly.
   */
  public migrateLegacyStore(): void {
    if (this.migrationDone) return;
    this.migrationDone = true;
    try {
      if (!fs.existsSync(STORE_PATH)) return;
      const parsed = JSON.parse(fs.readFileSync(STORE_PATH, 'utf-8'));
      if (!parsed) return;

      const existingAcr = new Set(sqliteTenantStore.getACR(DEFAULT_TENANT).map(r => r.id));
      const existingRcl = new Set(sqliteTenantStore.getRCL(DEFAULT_TENANT).map(r => r.id));
      const existingPkm = new Set(sqliteTenantStore.getPKM(DEFAULT_TENANT).map(r => r.id));
      let imported = 0;

      for (const rec of parsed.acr || []) {
        if (!existingAcr.has(rec.id)) { sqliteTenantStore.addACR(rec, DEFAULT_TENANT); imported++; }
      }
      for (const ep of parsed.rcl || []) {
        if (!existingRcl.has(ep.id)) { sqliteTenantStore.addRCL(ep, DEFAULT_TENANT); imported++; }
      }
      for (const rec of parsed.pkm || []) {
        if (!existingPkm.has(rec.id)) { sqliteTenantStore.addPKM(rec, DEFAULT_TENANT); imported++; }
      }

      const backup = `${STORE_PATH}.migrated-${Date.now()}`;
      fs.renameSync(STORE_PATH, backup);
      console.log(`[MCALStorage] Legacy JSON store migrated to SQLite (${imported} records imported). Backup kept at ${backup}`);
    } catch (err) {
      console.warn('[MCALStorage] Legacy migration skipped:', err);
    }
  }

  public getState(): MCALState {
    return this.getTenantState(DEFAULT_TENANT);
  }

  public saveState(partial: Partial<MCALState>): MCALState {
    if (partial.pciStats || partial.latestTelemetry) {
      this.telemetry = {
        pciStats: partial.pciStats || this.telemetry.pciStats,
        latestTelemetry: partial.latestTelemetry ?? this.telemetry.latestTelemetry,
      };
      this.persistTelemetry();
    }
    if (partial.acr) {
      sqliteTenantStore.clearACR(DEFAULT_TENANT);
      for (const rec of partial.acr) sqliteTenantStore.addACR(rec, DEFAULT_TENANT);
    }
    if (partial.rcl) {
      const have = new Set(sqliteTenantStore.getRCL(DEFAULT_TENANT).map(r => r.id));
      for (const ep of partial.rcl) {
        if (!have.has(ep.id)) sqliteTenantStore.addRCL(ep, DEFAULT_TENANT);
      }
    }
    if (partial.pkm) {
      const have = new Set(sqliteTenantStore.getPKM(DEFAULT_TENANT).map(r => r.id));
      for (const rec of partial.pkm) {
        if (!have.has(rec.id)) sqliteTenantStore.addPKM(rec, DEFAULT_TENANT);
      }
    }
    return this.getState();
  }

  // --- ACR Operations (SQLite tenant store is the system of record) ---
  public getACR(): ACRRecord[] {
    return sqliteTenantStore.getACR(DEFAULT_TENANT);
  }

  public appendACR(record: Omit<ACRRecord, 'id' | 'estimatedTokens'>): ACRRecord {
    // 1 token approx 4 characters for English text
    const estimatedTokens = Math.max(1, Math.ceil(record.content.length / 4));
    const newRecord: ACRRecord = {
      ...record,
      id: `acr-${Date.now()}-${Math.random().toString(36).substr(2, 5)}`,
      estimatedTokens,
    };

    sqliteTenantStore.addACR(newRecord, DEFAULT_TENANT);
    return newRecord;
  }

  public compressOldestACRExchanges(keepTokenBudget: number = 3000): RCLEpisode | null {
    const acr = sqliteTenantStore.getACR(DEFAULT_TENANT);
    const currentTokens = acr.reduce((acc, r) => acc + r.estimatedTokens, 0);
    if (currentTokens <= keepTokenBudget || acr.length < 6) {
      return null;
    }

    // Identify exchanges to compress into RCL (take the oldest 4 messages)
    const toCompressCount = Math.min(4, acr.length - 2);
    const toCompress = acr.slice(0, toCompressCount);

    const startId = toCompress[0].id;
    const endId = toCompress[toCompress.length - 1].id;
    const uncompressedTokens = toCompress.reduce((acc, r) => acc + r.estimatedTokens, 0);

    const summaries = toCompress.map(r => `[${r.role.toUpperCase()}]: ${r.content.slice(0, 100)}...`).join(' | ');
    const episodeSummary = `Compressed exchange of ${toCompress.length} turns: ${summaries}`;
    const compressedTokens = Math.ceil(episodeSummary.length / 4);
    const compressionRatio = Math.round((compressedTokens / uncompressedTokens) * 100) / 100;

    const episode: RCLEpisode = {
      id: `rcl-${Date.now()}`,
      timestamp: new Date().toISOString(),
      sourceMessageRange: {
        startId,
        endId,
        messageCount: toCompress.length,
      },
      summary: episodeSummary,
      keyDecisions: ['Displaced working dialogue compressed into episodic history to maintain token budget.'],
      unresolvedQuestions: [],
      feedDeltas: [`Token reclamation: ${uncompressedTokens} -> ${compressedTokens} tokens (ratio: ${compressionRatio})`],
      compressionRatio,
      reintroducedCount: 0,
    };

    for (const rec of toCompress) sqliteTenantStore.deleteACR(rec.id, DEFAULT_TENANT);
    sqliteTenantStore.addRCL(episode, DEFAULT_TENANT);
    return episode;
  }

  public clearACR(): void {
    sqliteTenantStore.clearACR(DEFAULT_TENANT);
  }

  // --- RCL Operations ---
  public getRCL(): RCLEpisode[] {
    return sqliteTenantStore.getRCL(DEFAULT_TENANT);
  }

  public addRCLEpisode(episode: RCLEpisode): void {
    sqliteTenantStore.addRCL(episode, DEFAULT_TENANT);
  }

  public markRCLReintroduced(episodeId: string): void {
    sqliteTenantStore.incrementRCLReintroduced(episodeId, DEFAULT_TENANT);
  }

  // --- PKM Operations ---
  public getPKM(tenantId: string = 'tenant-default'): PKMRecord[] {
    return sqliteTenantStore.getPKM(tenantId);
  }

  public addPKMRecord(record: Omit<PKMRecord, 'id' | 'createdAt' | 'accessCount'>, tenantId: string = 'tenant-default'): PKMRecord {
    const { record: sqliteSaved } = sqliteTenantStore.addPKM({
      ...record,
    }, tenantId);

    return sqliteSaved || {
      ...record,
      id: `pkm-${Date.now()}-${Math.random().toString(36).substr(2, 5)}`,
      createdAt: new Date().toISOString(),
      accessCount: 1,
    };
  }

  public updatePKMRecord(id: string, updates: Partial<PKMRecord>, tenantId: string = 'tenant-default'): PKMRecord | null {
    sqliteTenantStore.updatePKM(id, updates, tenantId);
    return sqliteTenantStore.getPKM(tenantId).find(r => r.id === id) || null;
  }

  public deletePKMRecord(id: string, tenantId: string = 'tenant-default'): boolean {
    if (!sqliteTenantStore.getPKM(tenantId).some(r => r.id === id)) return false;
    sqliteTenantStore.deletePKM(id, tenantId);
    return !sqliteTenantStore.getPKM(tenantId).some(r => r.id === id);
  }

  public incrementPKMAccess(ids: string[]): void {
    sqliteTenantStore.incrementPKMAccess(ids, DEFAULT_TENANT);
  }

  // --- Tenant-Isolated Management ---
  public getTenantState(tenantId: string = 'tenant-default'): MCALState {
    return {
      acr: sqliteTenantStore.getACR(tenantId),
      rcl: sqliteTenantStore.getRCL(tenantId),
      pkm: sqliteTenantStore.getPKM(tenantId),
      pciStats: this.telemetry.pciStats,
      latestTelemetry: this.telemetry.latestTelemetry,
    };
  }

  public purgeTenantData(tenantId: string): boolean {
    // SQLite is the only record store, so purging there purges everywhere.
    return sqliteTenantStore.purgeTenant(tenantId);
  }

  public exportTenantData(tenantId: string): any {
    return sqliteTenantStore.exportTenant(tenantId);
  }

  // --- Telemetry & Stats ---
  public setLatestTelemetry(telemetry: MCALOperationalTelemetry): void {
    this.telemetry.latestTelemetry = telemetry;
    this.persistTelemetry();
  }

  public updatePCIStats(precision: number): void {
    const prevSearches = this.telemetry.pciStats.totalSearches || 0;
    const prevAvg = this.telemetry.pciStats.averagePrecision || 0.9;
    const newAvg = (prevAvg * prevSearches + precision) / (prevSearches + 1);

    this.telemetry.pciStats = {
      totalSearches: prevSearches + 1,
      averagePrecision: Math.round(newAvg * 100) / 100,
      lastEvaluationAt: new Date().toISOString(),
    };
    this.persistTelemetry();
  }

  // Reset & Export
  public resetToBaseline(): MCALState {
    // Reset the default tenant in the SQLite system of record.
    sqliteTenantStore.clearACR(DEFAULT_TENANT);
    for (const ep of sqliteTenantStore.getRCL(DEFAULT_TENANT)) {
      sqliteTenantStore.deleteRCL(ep.id, DEFAULT_TENANT);
    }
    for (const rec of sqliteTenantStore.getPKM(DEFAULT_TENANT)) {
      sqliteTenantStore.deletePKM(rec.id, DEFAULT_TENANT);
    }
    for (const ep of INITIAL_RCL_BASELINE) sqliteTenantStore.addRCL(ep, DEFAULT_TENANT);
    for (const rec of INITIAL_PKM_BASELINE) sqliteTenantStore.addPKM(rec, DEFAULT_TENANT);

    this.telemetry = {
      pciStats: {
        totalSearches: 0,
        averagePrecision: 0.92,
        lastEvaluationAt: new Date().toISOString(),
      },
    };
    this.persistTelemetry();
    return this.getState();
  }
}

// Global persistent storage singleton
export const mcalStorage = new MCALStorage();
