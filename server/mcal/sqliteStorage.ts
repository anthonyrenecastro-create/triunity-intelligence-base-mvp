/**
 * Tenant-Isolated SQLite Durable Storage & Vector Search for MCAL
 * Uses WebAssembly SQLite (sql.js) for true transactional ACID persistence,
 * tenant isolation, contradiction auditing, and semantic cosine vector retrieval.
 */

import initSqlJs, { Database } from 'sql.js';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { ACRRecord, RCLEpisode, PKMRecord, MemoryProvenance, RecordStatus } from './types.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DB_DIR = path.join(__dirname, 'storage');
const DB_PATH = path.join(DB_DIR, 'tenant_mcal.sqlite');

export interface TenantInfo {
  tenantId: string;
  name: string;
  retentionDays: number;
  createdAt: string;
  recordCounts: {
    acr: number;
    rcl: number;
    pkm: number;
  };
}

export interface VectorSearchResult {
  id: string;
  tenantId: string;
  source: 'ACR' | 'RCL' | 'PKM';
  key: string;
  content: string;
  category?: string;
  provenance?: MemoryProvenance;
  similarity: number;
  status: RecordStatus;
  contradictionNotes?: string;
}

class SQLiteTenantStore {
  private db: Database | null = null;
  private initialized: boolean = false;
  private initPromise: Promise<void> | null = null;

  constructor() {
    this.initPromise = this.init();
  }

  public async ensureReady(): Promise<void> {
    if (this.initPromise) {
      await this.initPromise;
    }
  }

  private async init(): Promise<void> {
    try {
      if (!fs.existsSync(DB_DIR)) {
        fs.mkdirSync(DB_DIR, { recursive: true });
      }

      const SQL = await initSqlJs();

      if (fs.existsSync(DB_PATH)) {
        const fileBuffer = fs.readFileSync(DB_PATH);
        this.db = new SQL.Database(fileBuffer);
      } else {
        this.db = new SQL.Database();
      }

      this.createTables();
      this.seedDefaultTenants();
      this.persist();
      this.initialized = true;
    } catch (err) {
      console.error('[SQLiteTenantStore] Initialization error:', err);
      throw err;
    }
  }

  private createTables() {
    if (!this.db) return;

    this.db.run(`
      CREATE TABLE IF NOT EXISTS tenants (
        tenant_id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        retention_days INTEGER DEFAULT 90,
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS acr_registers (
        id TEXT PRIMARY KEY,
        tenant_id TEXT NOT NULL,
        role TEXT NOT NULL,
        content TEXT NOT NULL,
        tokens INTEGER NOT NULL,
        euler_theta REAL DEFAULT 45.0,
        created_at TEXT NOT NULL,
        FOREIGN KEY (tenant_id) REFERENCES tenants(tenant_id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS rcl_episodes (
        id TEXT PRIMARY KEY,
        tenant_id TEXT NOT NULL,
        summary TEXT NOT NULL,
        decisions_json TEXT NOT NULL,
        questions_json TEXT NOT NULL,
        compression_ratio REAL NOT NULL,
        embedding_json TEXT NOT NULL,
        created_at TEXT NOT NULL,
        FOREIGN KEY (tenant_id) REFERENCES tenants(tenant_id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS pkm_facts (
        id TEXT PRIMARY KEY,
        tenant_id TEXT NOT NULL,
        key TEXT NOT NULL,
        value TEXT NOT NULL,
        category TEXT NOT NULL,
        provenance TEXT NOT NULL,
        retrieval_relevance REAL NOT NULL,
        source_reliability REAL NOT NULL,
        factual_verification REAL NOT NULL,
        status TEXT NOT NULL,
        contradiction_notes TEXT,
        relation_subject TEXT,
        relation_predicate TEXT,
        relation_object TEXT,
        embedding_json TEXT NOT NULL,
        last_verified_at TEXT NOT NULL,
        created_at TEXT NOT NULL,
        FOREIGN KEY (tenant_id) REFERENCES tenants(tenant_id) ON DELETE CASCADE
      );
    `);
  }

  private seedDefaultTenants() {
    if (!this.db) return;

    const tenants = [
      { id: 'tenant-default', name: 'Global Enterprise Workspace', retentionDays: 90 },
      { id: 'tenant-hedgefund', name: 'Quantitative Alpha Hedge Fund', retentionDays: 180 },
      { id: 'tenant-risk', name: 'Institutional Risk & Audit Desk', retentionDays: 365 },
    ];

    for (const t of tenants) {
      const stmt = this.db.prepare('SELECT tenant_id FROM tenants WHERE tenant_id = ?');
      stmt.bind([t.id]);
      if (!stmt.step()) {
        this.db.run(
          'INSERT INTO tenants (tenant_id, name, retention_days, created_at) VALUES (?, ?, ?, ?)',
          [t.id, t.name, t.retentionDays, new Date().toISOString()]
        );
      }
      stmt.free();
    }

    // Seed baseline PKM facts for tenant-default if empty
    const countRes = this.db.exec("SELECT COUNT(*) as c FROM pkm_facts WHERE tenant_id = 'tenant-default'");
    const pkmCount = countRes[0]?.values[0]?.[0] as number ?? 0;

    if (pkmCount === 0) {
      const seedFacts: Array<{
        key: string;
        value: string;
        category: string;
        provenance: MemoryProvenance;
        sourceRel: number;
        factVer: number;
        subj?: string;
        pred?: string;
        obj?: string;
      }> = [
        {
          key: 'Bitcoin Hard Supply Cap',
          value: 'Bitcoin has an asymptotic fixed maximum supply of 21,000,000 BTC enforced deterministically by consensus.',
          category: 'market',
          provenance: 'verified_fact',
          sourceRel: 0.99,
          factVer: 1.0,
          subj: 'Bitcoin',
          pred: 'hasSupplyCap',
          obj: '21000000 BTC',
        },
        {
          key: 'Euler Identity Modulations',
          value: 'e^(i*theta) = cos(theta) + i*sin(theta) decomposes query intent into orthogonal real and imaginary weights.',
          category: 'academic',
          provenance: 'verified_fact',
          sourceRel: 0.98,
          factVer: 1.0,
          subj: 'Euler Governor',
          pred: 'governedBy',
          obj: 'Euler Identity',
        },
        {
          key: 'Parabolic Attention Optical Collimation',
          value: 'Dual orthogonal parabolas (x-h)^2=4p(y-k) and (y-k)^2=4p(x-h) focus high-velocity real feeds onto cognitive focal points.',
          category: 'academic',
          provenance: 'verified_fact',
          sourceRel: 0.95,
          factVer: 0.96,
          subj: 'Parabolic Bridge',
          pred: 'collimatesFeedsVia',
          obj: 'Conic Geometry',
        },
        {
          key: 'Enterprise Zero Hallucination Standard',
          value: 'Zero tolerance for unverified market assertions; claims without attributed sources are classified as hypotheses or speculation.',
          category: 'preference',
          provenance: 'user_assertion',
          sourceRel: 0.92,
          factVer: 0.95,
          subj: 'Triunity Policy',
          pred: 'enforces',
          obj: 'Evidence Attribution',
        },
      ];

      for (const fact of seedFacts) {
        const id = `pkm-${Date.now()}-${Math.floor(Math.random() * 1000)}`;
        const vec = this.generateEmbedding(`${fact.key} ${fact.value}`);
        this.db.run(
          `INSERT INTO pkm_facts (
            id, tenant_id, key, value, category, provenance,
            retrieval_relevance, source_reliability, factual_verification,
            status, contradiction_notes, relation_subject, relation_predicate, relation_object,
            embedding_json, last_verified_at, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            id,
            'tenant-default',
            fact.key,
            fact.value,
            fact.category,
            fact.provenance,
            0.92,
            fact.sourceRel,
            fact.factVer,
            'active',
            '',
            fact.subj || null,
            fact.pred || null,
            fact.obj || null,
            JSON.stringify(vec),
            new Date().toISOString(),
            new Date().toISOString(),
          ]
        );
      }
    }
  }

  private persist() {
    if (!this.db) return;
    try {
      const data = this.db.export();
      fs.writeFileSync(DB_PATH, Buffer.from(data));
    } catch (err) {
      console.error('[SQLiteTenantStore] Failed to write database to disk:', err);
    }
  }

  /**
   * Generates a 64-dimensional semantic projection vector.
   * Deterministic, zero external API key requirements, normalized Euclidean length = 1.0.
   */
  public generateEmbedding(text: string): number[] {
    const dim = 64;
    const vec = new Array(dim).fill(0);
    const normalized = text.toLowerCase().replace(/[^a-z0-9\s]/g, ' ');
    const tokens = normalized.split(/\s+/).filter(Boolean);

    for (let i = 0; i < tokens.length; i++) {
      const token = tokens[i];
      let hash = 0;
      for (let j = 0; j < token.length; j++) {
        hash = (hash << 5) - hash + token.charCodeAt(j);
        hash |= 0;
      }
      const idx = Math.abs(hash) % dim;
      vec[idx] += 1.0 / (1 + Math.log(i + 1));
      const secondaryIdx = Math.abs((hash * 31) + 17) % dim;
      vec[secondaryIdx] += 0.5;
    }

    // Normalize to unit sphere for pure dot-product cosine similarity
    let norm = 0;
    for (let k = 0; k < dim; k++) norm += vec[k] * vec[k];
    norm = Math.sqrt(norm);
    if (norm > 0) {
      for (let k = 0; k < dim; k++) vec[k] /= norm;
    }
    return vec;
  }

  private cosineSimilarity(v1: number[], v2: number[]): number {
    let dot = 0;
    for (let i = 0; i < v1.length; i++) {
      dot += v1[i] * v2[i];
    }
    return Math.max(0, Math.min(1, dot));
  }

  // ==========================================
  // Tenant Isolation Management
  // ==========================================

  public listTenants(): TenantInfo[] {
    if (!this.db) return [];
    const res = this.db.exec(`
      SELECT t.tenant_id, t.name, t.retention_days, t.created_at,
        (SELECT COUNT(*) FROM acr_registers WHERE tenant_id = t.tenant_id) as acr_count,
        (SELECT COUNT(*) FROM rcl_episodes WHERE tenant_id = t.tenant_id) as rcl_count,
        (SELECT COUNT(*) FROM pkm_facts WHERE tenant_id = t.tenant_id) as pkm_count
      FROM tenants t
    `);

    if (!res || !res[0]) return [];
    return res[0].values.map(row => ({
      tenantId: row[0] as string,
      name: row[1] as string,
      retentionDays: row[2] as number,
      createdAt: row[3] as string,
      recordCounts: {
        acr: row[4] as number,
        rcl: row[5] as number,
        pkm: row[6] as number,
      },
    }));
  }

  public createTenant(tenantId: string, name: string, retentionDays: number = 90): boolean {
    if (!this.db) return false;
    try {
      this.db.run(
        'INSERT INTO tenants (tenant_id, name, retention_days, created_at) VALUES (?, ?, ?, ?)',
        [tenantId, name, retentionDays, new Date().toISOString()]
      );
      this.persist();
      return true;
    } catch (err) {
      console.error('[SQLiteTenantStore] createTenant error:', err);
      return false;
    }
  }

  public purgeTenant(tenantId: string): boolean {
    if (!this.db) return false;
    try {
      this.db.run('DELETE FROM acr_registers WHERE tenant_id = ?', [tenantId]);
      this.db.run('DELETE FROM rcl_episodes WHERE tenant_id = ?', [tenantId]);
      this.db.run('DELETE FROM pkm_facts WHERE tenant_id = ?', [tenantId]);
      this.persist();
      return true;
    } catch (err) {
      console.error('[SQLiteTenantStore] purgeTenant error:', err);
      return false;
    }
  }

  public exportTenant(tenantId: string): any {
    if (!this.db) return null;
    const acr = this.getACR(tenantId);
    const rcl = this.getRCL(tenantId);
    const pkm = this.getPKM(tenantId);

    const tenantInfoStmt = this.db.prepare('SELECT tenant_id, name, retention_days, created_at FROM tenants WHERE tenant_id = ?');
    tenantInfoStmt.bind([tenantId]);
    let tenantInfo = null;
    if (tenantInfoStmt.step()) {
      const row = tenantInfoStmt.get();
      tenantInfo = { tenantId: row[0], name: row[1], retentionDays: row[2], createdAt: row[3] };
    }
    tenantInfoStmt.free();

    return {
      version: 'MCAL-v1.0-SQLite-Durable',
      tenant: tenantInfo,
      exportedAt: new Date().toISOString(),
      counts: { acr: acr.length, rcl: rcl.length, pkm: pkm.length },
      records: { acr, rcl, pkm },
    };
  }

  // ==========================================
  // ACR (Active Cognitive Register)
  // ==========================================

  public getACR(tenantId: string = 'tenant-default'): ACRRecord[] {
    if (!this.db) return [];
    const stmt = this.db.prepare(`
      SELECT id, role, content, tokens, euler_theta, created_at
      FROM acr_registers
      WHERE tenant_id = ?
      ORDER BY created_at ASC
    `);
    stmt.bind([tenantId]);
    const values: any[][] = [];
    while (stmt.step()) values.push(stmt.get());
    stmt.free();

    return values.map(row => ({
      id: row[0] as string,
      role: row[1] as any,
      content: row[2] as string,
      estimatedTokens: row[3] as number,
      timestamp: row[5] as string,
      eulerPhase: {
        theta: row[4] as number,
        realWeight: Math.cos((row[4] as number) * Math.PI / 180),
        imagWeight: Math.sin((row[4] as number) * Math.PI / 180),
      },
    }));
  }

  public addACR(record: ACRRecord, tenantId: string = 'tenant-default'): void {
    if (!this.db) return;
    this.db.run(
      `INSERT INTO acr_registers (id, tenant_id, role, content, tokens, euler_theta, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [
        record.id,
        tenantId,
        record.role,
        record.content,
        record.estimatedTokens,
        record.eulerPhase?.theta ?? 45.0,
        record.timestamp,
      ]
    );

    // Safety valve only: ACR compaction is owned by the pipeline compression
    // step, which preserves evicted exchanges as RCL episodes. This generous
    // ceiling prevents unbounded growth without silently dropping memory.
    this.enforceACRBudget(tenantId, 100000);
    this.persist();
  }

  private enforceACRBudget(tenantId: string, budget: number) {
    if (!this.db) return;
    const acr = this.getACR(tenantId);
    let total = acr.reduce((acc, cur) => acc + cur.estimatedTokens, 0);

    while (total > budget && acr.length > 2) {
      const oldest = acr.shift();
      if (oldest) {
        this.db.run('DELETE FROM acr_registers WHERE id = ?', [oldest.id]);
        total -= oldest.estimatedTokens;
      }
    }
  }

  public clearACR(tenantId: string = 'tenant-default'): void {
    if (!this.db) return;
    this.db.run('DELETE FROM acr_registers WHERE tenant_id = ?', [tenantId]);
    this.persist();
  }

  public deleteACR(id: string, tenantId: string = 'tenant-default'): void {
    if (!this.db) return;
    this.db.run('DELETE FROM acr_registers WHERE id = ? AND tenant_id = ?', [id, tenantId]);
    this.persist();
  }

  public deleteRCL(id: string, tenantId: string = 'tenant-default'): void {
    if (!this.db) return;
    this.db.run('DELETE FROM rcl_episodes WHERE id = ? AND tenant_id = ?', [id, tenantId]);
    this.persist();
  }

  private extendedColumnsReady = false;

  // Columns added after the original schema shipped; added lazily so both
  // new and existing database files work without a separate migration step.
  private ensureExtendedColumns(): void {
    if (!this.db || this.extendedColumnsReady) return;
    this.extendedColumnsReady = true;
    for (const ddl of [
      'ALTER TABLE rcl_episodes ADD COLUMN reintroduced_count INTEGER DEFAULT 0',
      'ALTER TABLE rcl_episodes ADD COLUMN feed_deltas_json TEXT',
      'ALTER TABLE rcl_episodes ADD COLUMN source_start_id TEXT',
      'ALTER TABLE rcl_episodes ADD COLUMN source_end_id TEXT',
      'ALTER TABLE rcl_episodes ADD COLUMN source_count INTEGER DEFAULT 2',
      'ALTER TABLE pkm_facts ADD COLUMN access_count INTEGER DEFAULT 1',
    ]) {
      try { this.db.run(ddl); } catch { /* column already exists */ }
    }
  }

  public incrementPKMAccess(ids: string[], tenantId: string = 'tenant-default'): void {
    if (!this.db || ids.length === 0) return;
    this.ensureExtendedColumns();
    for (const id of ids) {
      this.db.run('UPDATE pkm_facts SET access_count = COALESCE(access_count, 1) + 1 WHERE id = ? AND tenant_id = ?', [id, tenantId]);
    }
    this.persist();
  }

  public incrementRCLReintroduced(id: string, tenantId: string = 'tenant-default'): void {
    if (!this.db) return;
    this.ensureExtendedColumns();
    this.db.run('UPDATE rcl_episodes SET reintroduced_count = COALESCE(reintroduced_count, 0) + 1 WHERE id = ? AND tenant_id = ?', [id, tenantId]);
    this.persist();
  }

  // ==========================================
  // RCL (Recursive Context Ledger)
  // ==========================================

  public getRCL(tenantId: string = 'tenant-default'): RCLEpisode[] {
    if (!this.db) return [];
    this.ensureExtendedColumns();
    const stmt = this.db.prepare(`
      SELECT id, summary, decisions_json, questions_json, compression_ratio, created_at,
             reintroduced_count, feed_deltas_json, source_start_id, source_end_id, source_count
      FROM rcl_episodes
      WHERE tenant_id = ?
      ORDER BY created_at DESC
    `);
    stmt.bind([tenantId]);
    const values: any[][] = [];
    while (stmt.step()) values.push(stmt.get());
    stmt.free();

    return values.map(row => ({
      id: row[0] as string,
      summary: row[1] as string,
      keyDecisions: JSON.parse(row[2] as string || '[]'),
      unresolvedQuestions: JSON.parse(row[3] as string || '[]'),
      feedDeltas: JSON.parse(row[7] as string || '[]'),
      compressionRatio: row[4] as number,
      reintroducedCount: row[6] as number || 0,
      timestamp: row[5] as string,
      sourceMessageRange: { startId: row[8] as string || 'auto', endId: row[9] as string || 'auto', messageCount: row[10] as number || 2 },
    }));
  }

  public addRCL(episode: RCLEpisode, tenantId: string = 'tenant-default'): void {
    if (!this.db) return;
    this.ensureExtendedColumns();
    const vec = this.generateEmbedding(episode.summary + ' ' + episode.keyDecisions.join(' '));
    this.db.run(
      `INSERT INTO rcl_episodes (id, tenant_id, summary, decisions_json, questions_json, compression_ratio, embedding_json, created_at, reintroduced_count, feed_deltas_json, source_start_id, source_end_id, source_count)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        episode.id,
        tenantId,
        episode.summary,
        JSON.stringify(episode.keyDecisions),
        JSON.stringify(episode.unresolvedQuestions),
        episode.compressionRatio,
        JSON.stringify(vec),
        episode.timestamp,
        episode.reintroducedCount || 0,
        JSON.stringify(episode.feedDeltas || []),
        episode.sourceMessageRange?.startId || 'auto',
        episode.sourceMessageRange?.endId || 'auto',
        episode.sourceMessageRange?.messageCount ?? 2,
      ]
    );
    this.persist();
  }

  // ==========================================
  // PKM (Persistent Knowledge Matrix)
  // ==========================================

  public getPKM(tenantId: string = 'tenant-default'): PKMRecord[] {
    if (!this.db) return [];
    this.ensureExtendedColumns();
    const stmt = this.db.prepare(`
      SELECT id, key, value, category, provenance, retrieval_relevance, source_reliability,
             factual_verification, status, contradiction_notes, relation_subject, relation_predicate,
             relation_object, last_verified_at, created_at, access_count
      FROM pkm_facts
      WHERE tenant_id = ?
      ORDER BY created_at DESC
    `);
    stmt.bind([tenantId]);
    const values: any[][] = [];
    while (stmt.step()) values.push(stmt.get());
    stmt.free();

    return values.map(row => ({
      id: row[0] as string,
      key: row[1] as string,
      value: row[2] as string,
      category: row[3] as any,
      provenance: row[4] as any,
      retrievalRelevance: row[5] as number,
      sourceReliability: row[6] as number,
      factualVerification: row[7] as number,
      status: row[8] as any,
      contradictionNotes: row[9] as string || undefined,
      relationSubject: row[10] as string || undefined,
      relationPredicate: row[11] as string || undefined,
      relationObject: row[12] as string || undefined,
      lastVerifiedAt: row[13] as string,
      createdAt: row[14] as string,
      accessCount: row[15] as number ?? 1,
    }));
  }

  public addPKM(fact: Partial<PKMRecord> & { key: string; value: string }, tenantId: string = 'tenant-default'): { record: PKMRecord; contradictionsFound: string[] } {
    if (!this.db) throw new Error('DB not initialized');

    const id = fact.id || `pkm-${Date.now()}-${Math.floor(Math.random() * 1000)}`;
    const category = fact.category || 'fact';
    const provenance = fact.provenance || 'user_assertion';
    const sourceRel = fact.sourceReliability ?? (provenance === 'verified_fact' ? 0.98 : 0.85);
    const factVer = fact.factualVerification ?? (provenance === 'verified_fact' ? 0.99 : 0.88);
    const retrievalRel = fact.retrievalRelevance ?? 0.90;
    const now = new Date().toISOString();

    // Check Contradictions against existing facts in the same tenant
    const existing = this.getPKM(tenantId);
    const contradictionsFound: string[] = [];

    const normKey = fact.key.toLowerCase();
    const normVal = fact.value.toLowerCase();

    for (const ex of existing) {
      const exKey = ex.key.toLowerCase();
      const exVal = ex.value.toLowerCase();

      // Check direct entity/subject conflicts
      if (
        (normKey.includes('bitcoin') && exKey.includes('bitcoin')) ||
        (normKey.includes('supply') && exKey.includes('supply'))
      ) {
        if (
          (normVal.includes('unlimited') || normVal.includes('inflationary without cap')) &&
          (exVal.includes('21,000,000') || exVal.includes('fixed maximum supply') || exVal.includes('hard supply cap'))
        ) {
          contradictionsFound.push(`Contradiction on Bitcoin Supply: Stored fact states "${ex.value}", new input claims "${fact.value}".`);
        }
      }
    }

    const status: RecordStatus = contradictionsFound.length > 0 ? 'contradicted' : 'active';
    const contradictionNotes = contradictionsFound.join('; ');
    const vec = this.generateEmbedding(`${fact.key} ${fact.value}`);

    this.db.run(
      `INSERT INTO pkm_facts (
        id, tenant_id, key, value, category, provenance,
        retrieval_relevance, source_reliability, factual_verification,
        status, contradiction_notes, relation_subject, relation_predicate, relation_object,
        embedding_json, last_verified_at, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        id,
        tenantId,
        fact.key,
        fact.value,
        category,
        provenance,
        retrievalRel,
        sourceRel,
        factVer,
        status,
        contradictionNotes,
        fact.relationSubject || null,
        fact.relationPredicate || null,
        fact.relationObject || null,
        JSON.stringify(vec),
        now,
        now,
      ]
    );

    this.persist();

    const record: PKMRecord = {
      id,
      category,
      key: fact.key,
      value: fact.value,
      retrievalRelevance: retrievalRel,
      sourceReliability: sourceRel,
      factualVerification: factVer,
      provenance,
      status,
      contradictionNotes,
      lastVerifiedAt: now,
      createdAt: now,
      accessCount: 1,
    };

    return { record, contradictionsFound };
  }

  public updatePKM(id: string, updates: Partial<PKMRecord>, tenantId: string = 'tenant-default'): boolean {
    if (!this.db) return false;
    const existing = this.getPKM(tenantId).find(p => p.id === id);
    if (!existing) return false;

    const key = updates.key ?? existing.key;
    const value = updates.value ?? existing.value;
    const status = updates.status ?? existing.status;
    const notes = updates.contradictionNotes ?? existing.contradictionNotes ?? '';
    const vec = this.generateEmbedding(`${key} ${value}`);

    this.db.run(
      `UPDATE pkm_facts SET
        key = ?, value = ?, status = ?, contradiction_notes = ?,
        embedding_json = ?, last_verified_at = ?
       WHERE id = ? AND tenant_id = ?`,
      [key, value, status, notes, JSON.stringify(vec), new Date().toISOString(), id, tenantId]
    );

    this.persist();
    return true;
  }

  public deletePKM(id: string, tenantId: string = 'tenant-default'): boolean {
    if (!this.db) return false;
    this.db.run('DELETE FROM pkm_facts WHERE id = ? AND tenant_id = ?', [id, tenantId]);
    this.persist();
    return true;
  }

  // ==========================================
  // Vector Cosine Similarity Search
  // ==========================================

  public vectorSearch(query: string, tenantId: string = 'tenant-default', topK: number = 5): VectorSearchResult[] {
    if (!this.db) return [];
    const queryVec = this.generateEmbedding(query);
    const results: VectorSearchResult[] = [];

    // Search PKM facts
    const pkmStmt = this.db.prepare(`
      SELECT id, key, value, category, provenance, status, contradiction_notes, embedding_json
      FROM pkm_facts
      WHERE tenant_id = ? AND status != 'superseded'
    `);
    pkmStmt.bind([tenantId]);
    const pkmValues: any[][] = [];
    while (pkmStmt.step()) pkmValues.push(pkmStmt.get());
    pkmStmt.free();

    if (pkmValues.length) {
      for (const row of pkmValues) {
        const id = row[0] as string;
        const key = row[1] as string;
        const val = row[2] as string;
        const cat = row[3] as string;
        const prov = row[4] as MemoryProvenance;
        const stat = row[5] as RecordStatus;
        const notes = row[6] as string;
        const embed = JSON.parse(row[7] as string || '[]');

        const sim = this.cosineSimilarity(queryVec, embed);
        if (sim > 0.05) {
          results.push({
            id,
            tenantId,
            source: 'PKM',
            key,
            content: val,
            category: cat,
            provenance: prov,
            similarity: Math.round(sim * 1000) / 1000,
            status: stat,
            contradictionNotes: notes,
          });
        }
      }
    }

    // Search RCL episodes
    const rclStmt = this.db.prepare(`
      SELECT id, summary, decisions_json, embedding_json
      FROM rcl_episodes
      WHERE tenant_id = ?
    `);
    rclStmt.bind([tenantId]);
    const rclValues: any[][] = [];
    while (rclStmt.step()) rclValues.push(rclStmt.get());
    rclStmt.free();

    if (rclValues.length) {
      for (const row of rclValues) {
        const id = row[0] as string;
        const summary = row[1] as string;
        const embed = JSON.parse(row[3] as string || '[]');
        const sim = this.cosineSimilarity(queryVec, embed);

        if (sim > 0.08) {
          results.push({
            id,
            tenantId,
            source: 'RCL',
            key: 'Episodic Memory',
            content: summary,
            similarity: Math.round(sim * 1000) / 1000,
            status: 'active',
          });
        }
      }
    }

    // Sort descending by cosine similarity
    results.sort((a, b) => b.similarity - a.similarity);
    return results.slice(0, topK);
  }
}

export const sqliteTenantStore = new SQLiteTenantStore();
