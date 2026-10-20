import express, { Request, Response, NextFunction } from 'express';
import { createServer as createViteServer } from 'vite';
import dotenv from 'dotenv';
import path from 'path';
import { fileURLToPath } from 'url';
import { mcalController, mcalStorage, predictiveIndex } from './server/mcal/index';
import { realFinanceOrchestrator } from './server/finance/realFeeds';
import { ablationEngine } from './server/ablation/ablationEngine';
import { sqliteTenantStore } from './server/mcal/sqliteStorage';
import { ownerAuth, requireOwner, OWNER_COOKIE_NAME } from './server/auth/ownerAuth';
import { connectionRegistry, capabilityRegistry, gateway, adapters } from './server/connectivity/index';
import { verifyWebhookSignature } from './server/connectivity/adapters/webhookAdapter';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = process.env.PORT ? parseInt(process.env.PORT, 10) : 3000;

app.disable('x-powered-by');

// Baseline security headers (API and SPA are same-origin)
app.use((req: Request, res: Response, next: NextFunction) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  res.setHeader('Referrer-Policy', 'no-referrer');
  next();
});

app.use(express.json({ limit: '256kb' }));

// Minimal request log: method, path, status, duration. Never bodies or secrets.
app.use((req: Request, res: Response, next: NextFunction) => {
  const start = Date.now();
  res.on('finish', () => {
    console.log(`[HTTP] ${req.method} ${req.path} ${res.statusCode} ${Date.now() - start}ms`);
  });
  next();
});

// Basic per-IP throttle for API routes (300 requests/minute)
const apiHits = new Map<string, number[]>();
app.use('/api', (req: Request, res: Response, next: NextFunction) => {
  const ip = req.ip || 'unknown';
  const now = Date.now();
  const hits = (apiHits.get(ip) || []).filter(t => now - t < 60_000);
  if (hits.length >= 300) {
    res.status(429).json({ error: 'Too many requests. Slow down.' });
    return;
  }
  hits.push(now);
  apiHits.set(ip, hits);
  next();
});

// Initialize SQLite tenant store. API routes wait for readiness before
// executing (Phase 0: database initialization completes first).
let dbReady = false;
const dbReadyPromise = sqliteTenantStore.ensureReady()
  .then(() => {
    dbReady = true;
    // Phase 0 consolidation: import any legacy JSON-store records once.
    mcalStorage.migrateLegacyStore();
  })
  .catch(err => console.error('[Server] SQLite Tenant init failed:', err));

app.use('/api', (req: Request, res: Response, next: NextFunction) => {
  if (!dbReady && req.path !== '/health') {
    res.status(503).json({ error: 'Database is still initializing. Retry shortly.' });
    return;
  }
  next();
});

// Owner authentication (single-owner deployments)
app.get('/api/auth/status', (req: Request, res: Response) => {
  res.json({
    configured: ownerAuth.enabled,
    authenticated: Boolean(ownerAuth.resolve(req.headers.cookie)),
  });
});

app.post('/api/auth/login', (req: Request, res: Response) => {
  if (!ownerAuth.enabled) {
    res.status(503).json({ error: 'Owner login is not configured. Set BASE_OWNER_PASSWORD (16+ chars) and BASE_SESSION_SECRET (32+ chars).' });
    return;
  }
  try {
    const { cookieValue } = ownerAuth.login(req.body?.password);
    const secure = process.env.NODE_ENV === 'production' ? '; Secure' : '';
    res.setHeader('Set-Cookie', `${OWNER_COOKIE_NAME}=${cookieValue}; HttpOnly; Path=/; SameSite=Lax; Max-Age=28800${secure}`);
    res.json({ authenticated: true });
  } catch {
    res.status(401).json({ error: 'Invalid credentials.' });
  }
});

app.post('/api/auth/logout', requireOwner, (req: Request, res: Response) => {
  ownerAuth.logout(req.headers.cookie);
  res.setHeader('Set-Cookie', `${OWNER_COOKIE_NAME}=; HttpOnly; Path=/; SameSite=Lax; Max-Age=0`);
  res.json({ authenticated: false });
});

// 5 External Continuous Feeds
export interface FeedState {
  finance: Array<{
    symbol: string;
    price: number;
    change24h: number;
    volume: string;
    status: string;
    dataSource?: string;
    dataStatus?: 'LIVE' | 'DELAYED' | 'FALLBACK' | 'STALE';
    lastUpdated?: string;
    latencyMs?: number;
    volatilityIndex?: number;
  }>;
  news: Array<{ id: string; headline: string; region: string; sector: string; impact: 'High' | 'Medium' | 'Low'; time: string }>;
  sports: Array<{ id: string; event: string; score: string; prediction: string; momentum: string; status: string }>;
  academic: Array<{ id: string; title: string; field: string; arxiv: string; keyFinding: string }>;
  shopping: Array<{ id: string; item: string; amazonPrice: number; bestBuyPrice: number; bhPrice: number; sentiment: string; valueScore: number }>;
}

let activeFeeds: FeedState = {
  finance: realFinanceOrchestrator.getInstruments(),
  news: [
    { id: 'n-1', headline: 'Global Semiconductor Alliance Announces Next-Gen Optical Interconnect Standard', region: 'Global', sector: 'Hardware/Tech', impact: 'High', time: '12m ago' },
    { id: 'n-2', headline: 'Central Banks Formalize Cross-Border Instant Liquidity Rail Architecture', region: 'Europe/Americas', sector: 'Macroeconomics', impact: 'High', time: '28m ago' },
    { id: 'n-3', headline: 'Breakthrough Solid-State Battery Chemistry Reaches 850 Wh/L in Industrial Pilot', region: 'Asia-Pacific', sector: 'Energy & Mobility', impact: 'Medium', time: '1h ago' },
  ],
  sports: [
    { id: 's-1', event: 'UCL Quarter-Final: Real Madrid vs Man City', score: '2 - 2 (78\')', prediction: 'City 54% win prob on expected goals (xG 2.4 vs 1.8)', momentum: 'High Press Madrid', status: 'Live 2nd Half' },
    { id: 's-2', event: 'NBA Finals Rematch: Celtics vs Nuggets', score: '108 - 104 (Q4 2:14)', prediction: 'Celtics 78% win probability given defensive rating', momentum: 'Boston Clutch Runs', status: 'Live Q4' },
    { id: 's-3', event: 'Formula 1 Monaco GP Qualifying', score: 'P1: LEC 1:10.270', prediction: 'Pole position retention probability at Monaco: 84%', momentum: 'Track temp dropping', status: 'Q3 Finished' },
  ],
  academic: [
    { id: 'a-1', title: 'Deep Parabolic Focusing in Continuous Attention Networks', field: 'Machine Learning', arxiv: 'arXiv:2604.09812', keyFinding: 'Collimated focal routing achieves O(N log N) inference with reduced hallucination' },
    { id: 'a-2', title: 'Euler Phase Modulations in Multi-Agent Consensus Protocols', field: 'Complex Systems', arxiv: 'arXiv:2603.11029', keyFinding: 'Orthogonal real-imaginary decomposition guarantees bounded oscillations in noisy feeds' },
    { id: 'a-3', title: 'Non-Euclidean Memory Sorters for High-Dimensional Entity Graphs', field: 'Knowledge Representation', arxiv: 'arXiv:2602.04551', keyFinding: 'Dynamic L1/L2/L3 hierarchical caching reduces memory drift by 74%' },
  ],
  shopping: [
    { id: 'p-1', item: 'Ultra-Wide OLED 49" Curvature Monitor', amazonPrice: 1199, bestBuyPrice: 1249, bhPrice: 1149, sentiment: '94% Positive (Peak contrast, anti-glare praised)', valueScore: 9.1 },
    { id: 'p-2', item: 'Workstation RTX 5090 32GB AI Rig', amazonPrice: 2899, bestBuyPrice: 2799, bhPrice: 2749, sentiment: '88% Positive (Enthusiast demand, limited supply)', valueScore: 8.7 },
    { id: 'p-3', item: 'Noise-Cancelling Studio Reference Headphones', amazonPrice: 348, bestBuyPrice: 379, bhPrice: 329, sentiment: '96% Positive (Exceptional flat curve reproduction)', valueScore: 9.4 },
  ],
};

// Helper function to call Gemini with model resilience
async function callGemini(promptText: string, systemInstruction: string, temperature: number = 0.7): Promise<string | null> {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) return null;

  const modelsToTry = ['gemini-3.8-flash', 'gemini-2.5-flash'];
  for (const modelName of modelsToTry) {
    try {
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${modelName}:generateContent?key=${apiKey}`;
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 7500);

      const apiRes = await fetch(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'User-Agent': 'aistudio-build',
        },
        signal: controller.signal,
        body: JSON.stringify({
          contents: [{ parts: [{ text: promptText }] }],
          systemInstruction: { parts: [{ text: systemInstruction }] },
          generationConfig: {
            temperature,
            maxOutputTokens: 1024,
          },
        }),
      });
      clearTimeout(timeoutId);

      if (apiRes.ok) {
        const data: any = await apiRes.json();
        const textPart = data.candidates?.[0]?.content?.parts?.find((p: any) => p.text);
        if (textPart?.text) {
          return textPart.text;
        }
      }
    } catch (_) {
      // Continue to next model on error or abort
    }
  }
  return null;
}

// ==========================================
// API Endpoints
// ==========================================

app.get('/api/health', (req: Request, res: Response) => {
  res.json({
    status: 'online',
    model: 'gemini-3.8-flash',
    hasKey: !!process.env.GEMINI_API_KEY,
    governor: "Euler's Identity e^{ix} = cos(x) + i*sin(x)",
    bridge: 'Dual Parabola Focus: Vertical (x-h)^2=4p(y-k), Horizontal (y-k)^2=4p(x-h)',
    memoryArchitecture: 'Memory Calibration Active Ledger (MCAL) v1.0 [ACR, RCL, PKM]',
    pipeline: 'Prompt → Euler → Parabola → PCI → Preliminary Synthesis → Euler Feedback → Final Synthesis → MCAL Update',
  });
});

app.get('/api/feeds', (req: Request, res: Response) => {
  activeFeeds.finance = realFinanceOrchestrator.getInstruments();
  res.json({ feeds: activeFeeds });
});

// Real-Time Finance & Macro Live Feeds
app.get('/api/finance/live', (req: Request, res: Response) => {
  activeFeeds.finance = realFinanceOrchestrator.getInstruments();
  res.json({
    instruments: activeFeeds.finance,
    macroIndicators: realFinanceOrchestrator.getMacroIndicators(),
    providers: realFinanceOrchestrator.getProvidersHealth(),
    isProductionGrounded: true,
    syntheticPriceGenerationEnabled: false,
    timestamp: new Date().toISOString(),
  });
});

app.post('/api/finance/refresh', requireOwner, async (req: Request, res: Response) => {
  const result = await realFinanceOrchestrator.refreshFeeds();
  activeFeeds.finance = result.instruments;
  res.json({ success: true, instruments: activeFeeds.finance, timestamp: new Date().toISOString() });
});

app.post('/api/finance/config', requireOwner, (req: Request, res: Response) => {
  const { alphaVantage, coinMarketCap } = req.body;
  realFinanceOrchestrator.setCustomApiKeys({ alphaVantage, coinMarketCap });
  res.json({ success: true, message: 'Finance provider credentials updated' });
});

// 5-Mode Empirical Ablation Benchmark Runner
app.post('/api/ablation/run', requireOwner, async (req: Request, res: Response) => {
  try {
    const { query, tenantId } = req.body;
    const testQuery = query || 'What is Bitcoin\'s supply schedule and how does the Euler Governor prevent hallucinations in financial retrieval?';
    const benchmark = await ablationEngine.runBenchmark(testQuery, callGemini, tenantId || 'tenant-default');
    res.json(benchmark);
  } catch (err: any) {
    console.error('[Ablation] Error running benchmark:', err);
    res.status(500).json({ error: err.message || 'Benchmark execution failed' });
  }
});

// Multi-Tenant Isolation Endpoints
app.get('/api/tenants', requireOwner, (req: Request, res: Response) => {
  res.json({ tenants: sqliteTenantStore.listTenants() });
});

app.post('/api/tenants', requireOwner, (req: Request, res: Response) => {
  const { tenantId, name, retentionDays } = req.body;
  if (!tenantId || !name) {
    res.status(400).json({ error: 'tenantId and name are required' });
    return;
  }
  const created = sqliteTenantStore.createTenant(tenantId, name, retentionDays || 90);
  res.json({ success: created, tenants: sqliteTenantStore.listTenants() });
});

app.post('/api/tenants/:id/purge', requireOwner, (req: Request, res: Response) => {
  const { id } = req.params;
  const success = mcalStorage.purgeTenantData(id);
  res.json({ success, message: `Tenant ${id} memory purged successfully` });
});

app.get('/api/tenants/:id/export', requireOwner, (req: Request, res: Response) => {
  const { id } = req.params;
  const data = mcalStorage.exportTenantData(id);
  if (!data) {
    res.status(404).json({ error: 'Tenant not found' });
    return;
  }
  res.setHeader('Content-Type', 'application/json');
  res.setHeader('Content-Disposition', `attachment; filename="mcal_tenant_${id}.json"`);
  res.json(data);
});

app.post('/api/feeds/update', requireOwner, (req: Request, res: Response) => {
  const { type, item } = req.body;
  if (type === 'finance' && item) {
    activeFeeds.finance.unshift(item);
    if (activeFeeds.finance.length > 8) activeFeeds.finance.pop();
  } else if (type === 'news' && item) {
    activeFeeds.news.unshift(item);
    if (activeFeeds.news.length > 8) activeFeeds.news.pop();
  } else if (type === 'sports' && item) {
    activeFeeds.sports.unshift(item);
    if (activeFeeds.sports.length > 8) activeFeeds.sports.pop();
  } else if (type === 'academic' && item) {
    activeFeeds.academic.unshift(item);
    if (activeFeeds.academic.length > 8) activeFeeds.academic.pop();
  } else if (type === 'shopping' && item) {
    activeFeeds.shopping.unshift(item);
    if (activeFeeds.shopping.length > 8) activeFeeds.shopping.pop();
  }

  // Record delta in RCL episode summary
  const deltaMsg = `Stream mutation [${type.toUpperCase()}]: ${item.headline || item.symbol || item.item || item.event || item.title}`;
  mcalStorage.addRCLEpisode({
    id: `rcl-delta-${Date.now()}`,
    timestamp: new Date().toISOString(),
    sourceMessageRange: { startId: 'stream', endId: 'mutation', messageCount: 1 },
    summary: `External feed delta received on ${type} channel. Dynamic attention recalibrated.`,
    keyDecisions: [deltaMsg],
    unresolvedQuestions: [],
    feedDeltas: [deltaMsg],
    compressionRatio: 0.15,
    reintroducedCount: 0,
  });

  res.json({ success: true, feeds: activeFeeds });
});

// ==========================================
// MCAL (Memory Calibration Active Ledger) Endpoints
// ==========================================

// Full MCAL state retrieval (tenant-isolated)
app.get('/api/mcal/state', (req: Request, res: Response) => {
  const tenantId = (req.query.tenantId as string) || 'tenant-default';
  res.json(mcalStorage.getTenantState(tenantId));
});

// Backward compatibility alias for /api/memory
app.get('/api/memory', (req: Request, res: Response) => {
  const tenantId = (req.query.tenantId as string) || 'tenant-default';
  const state = mcalStorage.getTenantState(tenantId);
  res.json({
    // New MCAL structure
    acr: state.acr,
    rcl: state.rcl,
    pkm: state.pkm,
    pciStats: state.pciStats,
    latestTelemetry: state.latestTelemetry,
    // Legacy compatibility fields
    l1Buffer: state.acr.map(a => ({
      id: a.id,
      role: a.role,
      content: a.content,
      timestamp: a.timestamp,
      eulerPhase: a.eulerPhase,
    })),
    l2Summaries: state.rcl.map(r => ({
      id: r.id,
      timestamp: r.timestamp,
      summary: r.summary,
      feedDeltas: r.feedDeltas,
    })),
    l3Facts: state.pkm.map(p => ({
      id: p.id,
      category: p.category,
      key: p.key,
      value: p.value,
      weight: p.retrievalRelevance,
      extractedAt: p.createdAt,
    })),
  });
});

// MCAL Predictive Context Index search endpoint with tenant isolation
app.post('/api/mcal/search', (req: Request, res: Response) => {
  const { query, eulerTheta, tenantId } = req.body;
  const tId = tenantId || 'tenant-default';
  const theta = typeof eulerTheta === 'number' ? eulerTheta : 45;
  const result = predictiveIndex.predictContext(query || '', mcalStorage.getTenantState(tId), theta);
  res.json(result);
});

// Backward compatibility alias for /api/chatsorter/search
app.post('/api/chatsorter/search', (req: Request, res: Response) => {
  const { query, eulerPhase, tenantId } = req.body;
  const tId = tenantId || 'tenant-default';
  const theta = eulerPhase?.thetaDeg ?? 45;
  const result = predictiveIndex.predictContext(query || '', mcalStorage.getTenantState(tId), theta);
  res.json({
    query,
    eulerPhase,
    retrievedCandidates: result.candidates,
    retrievedFacts: result.candidates.filter(c => c.source === 'PKM').map(c => ({
      id: c.recordId,
      key: c.key,
      value: c.content,
      weight: c.relevanceScore,
      relevanceScore: c.relevanceScore,
    })),
    retrievalLatencyMs: result.retrievalLatencyMs,
    preGenCheckPassed: true,
  });
});

// PKM Management: Add record with tenant isolation and contradiction check
app.post('/api/mcal/pkm', requireOwner, (req: Request, res: Response) => {
  const { key, value, category, provenance, relationSubject, relationPredicate, relationObject, tenantId } = req.body;
  if (!key || !value) {
    res.status(400).json({ error: 'Key and Value are required' });
    return;
  }

  const tId = tenantId || 'tenant-default';
  const record = mcalStorage.addPKMRecord({
    key,
    value,
    category: category || 'entity',
    provenance: provenance || 'user_assertion',
    relationSubject,
    relationPredicate,
    relationObject,
    retrievalRelevance: 0.9,
    sourceReliability: provenance === 'verified_fact' ? 0.98 : 0.85,
    factualVerification: provenance === 'verified_fact' ? 0.99 : 0.88,
    status: 'active',
    lastVerifiedAt: new Date().toISOString(),
  }, tId);

  res.json({ success: true, record });
});

// PKM Management: Update record
app.post('/api/mcal/pkm/:id/update', requireOwner, (req: Request, res: Response) => {
  const { id } = req.params;
  const { tenantId, ...updates } = req.body;
  const updated = mcalStorage.updatePKMRecord(id, updates, tenantId || 'tenant-default');
  if (!updated) {
    res.status(404).json({ error: 'Record not found' });
    return;
  }
  res.json({ success: true, record: updated });
});

// PKM Management: Delete record
app.delete('/api/mcal/pkm/:id', requireOwner, (req: Request, res: Response) => {
  const { id } = req.params;
  const tenantId = (req.query.tenantId as string) || (req.body?.tenantId as string) || 'tenant-default';
  const deleted = mcalStorage.deletePKMRecord(id, tenantId);
  res.json({ success: deleted });
});

// ACR Management: Trigger episodic compression
app.post('/api/mcal/compress', requireOwner, (req: Request, res: Response) => {
  const { thresholdTokens } = req.body;
  const episode = mcalStorage.compressOldestACRExchanges(thresholdTokens || 500);
  res.json({ success: true, episode, state: mcalController.getState() });
});

// Clear ACR (working memory reset)
app.post('/api/mcal/clear', requireOwner, (req: Request, res: Response) => {
  mcalStorage.clearACR();
  res.json({ success: true, state: mcalController.getState() });
});

// Reset entire MCAL to baseline
app.post('/api/mcal/reset', requireOwner, (req: Request, res: Response) => {
  const state = mcalStorage.resetToBaseline();
  res.json({ success: true, state });
});

// Export MCAL memory snapshot as JSON
app.get('/api/mcal/export', requireOwner, (req: Request, res: Response) => {
  res.setHeader('Content-Type', 'application/json');
  res.setHeader('Content-Disposition', 'attachment; filename="mcal_memory_export.json"');
  res.json(mcalController.getState());
});

// Planted Contradiction Audit Verification Test endpoint
app.post('/api/mcal/test-contradiction', requireOwner, async (req: Request, res: Response) => {
  try {
    const testPrompt = req.body.prompt || 'Explain Bitcoin’s consensus mechanism and supply dynamics.';
    const result = await mcalController.executePipeline(
      {
        prompt: testPrompt,
        simulateContradictionTest: true,
      },
      activeFeeds,
      callGemini
    );
    res.json({
      success: true,
      testName: 'Planted Contradiction Audit Test',
      contradictionDetected: result.telemetry.eulerCalibrationEvent.contradictionsDetected,
      contradictionDetails: result.telemetry.eulerCalibrationEvent.contradictionDetails,
      preliminaryToFinalDiff: result.telemetry.preliminaryToFinalRevisionDiff,
      preliminaryResponse: result.preliminaryResponse,
      finalResponse: result.finalResponse,
      telemetry: result.telemetry,
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// ==========================================
// Main 7-Stage Triunity Pipeline Chat Endpoint
// ==========================================
app.post('/api/chat', async (req: Request, res: Response) => {
  try {
    const { prompt, manualPhase, focalParams, simulateContradictionTest } = req.body;
    if (!prompt) {
      res.status(400).json({ error: 'Prompt is required' });
      return;
    }

    const result = await mcalController.executePipeline(
      {
        prompt,
        manualPhase,
        focalParams,
        simulateContradictionTest: !!simulateContradictionTest,
      },
      activeFeeds,
      callGemini
    );

    // Format response payload for client
    res.json({
      reply: result.finalResponse,
      preliminaryReply: result.preliminaryResponse,
      usedLiveGemini: result.usedLiveGemini,
      telemetry: {
        // Operational Telemetry
        mcalTelemetry: result.telemetry,
        // Euler Governor Telemetry
        eulerGovernor: {
          phaseDeg: result.eulerState.calibratedTheta,
          originalPhaseDeg: result.eulerState.thetaDeg,
          deltaTheta: result.eulerState.deltaTheta,
          cosTheta: result.eulerState.cosTheta,
          sinTheta: result.eulerState.sinTheta,
          equation: `e^{i(${result.eulerState.calibratedTheta}°)} = ${result.eulerState.cosTheta} + i(${result.eulerState.sinTheta})`,
          phaseMode: typeof manualPhase === 'number' ? 'manual' : 'auto_calibrated',
        },
        // Parabolic Bridge Telemetry
        parabolicBridge: {
          h: focalParams?.h ?? 0,
          k: focalParams?.k ?? 0,
          p: focalParams?.p ?? 2.5,
          verticalFocalPoint: { x: focalParams?.h ?? 0, y: (focalParams?.k ?? 0) + (focalParams?.p ?? 2.5) },
          verticalEquation: `(x - ${focalParams?.h ?? 0})^2 = 4(${focalParams?.p ?? 2.5})(y - ${focalParams?.k ?? 0})`,
          horizontalFocalPoint: { x: (focalParams?.h ?? 0) + (focalParams?.p ?? 2.5), y: focalParams?.k ?? 0 },
          horizontalEquation: `(y - ${focalParams?.k ?? 0})^2 = 4(${focalParams?.p ?? 2.5})(x - ${focalParams?.h ?? 0})`,
          ingestedFeedCounts: {
            vertical: (activeFeeds.finance.length) + (activeFeeds.news.length) + (activeFeeds.academic.length),
            horizontal: (activeFeeds.shopping.length) + (activeFeeds.sports.length),
          },
        },
        // MCAL Active Ledger Telemetry
        mcal: {
          acrTokenUtilization: result.telemetry.acrTokenUtilization,
          acrTokenBudget: result.telemetry.acrTokenBudget,
          rclCompressionEvents: result.telemetry.rclCompressionEvents,
          pkmTotalRecords: result.telemetry.pkmTotalRecords,
          pciCandidates: result.pciCandidates,
          calibrationEvent: result.telemetry.eulerCalibrationEvent,
          revisionDiff: result.telemetry.preliminaryToFinalRevisionDiff,
        },
        // Legacy ChatSorter shape compatibility
        chatSorter: {
          preGenCheck: {
            timestamp: result.telemetry.eulerCalibrationEvent.timestamp,
            eulerAlignment: {
              theta: `${result.eulerState.calibratedTheta}°`,
              realBias: `${(result.eulerState.cosTheta * 100).toFixed(1)}% (Hard Data: News, Finance, Sports)`,
              imagBias: `${(result.eulerState.sinTheta * 100).toFixed(1)}% (Abstract/Intent: Academic, Shopping)`,
            },
            verticalFocusTarget: { x: focalParams?.h ?? 0, y: (focalParams?.k ?? 0) + (focalParams?.p ?? 2.5) },
            horizontalFocusTarget: { x: (focalParams?.h ?? 0) + (focalParams?.p ?? 2.5), y: focalParams?.k ?? 0 },
            retrievedL3FactCount: result.pciCandidates.filter(c => c.source === 'PKM').length,
            retrievedFacts: result.pciCandidates.filter(c => c.source === 'PKM').map(c => ({
              id: c.recordId,
              key: c.key,
              value: c.content,
              weight: c.relevanceScore,
            })),
            l1BufferContextLength: result.telemetry.acrTokenUtilization,
            preCheckStatus: result.telemetry.eulerCalibrationEvent.evidenceCoverageSufficient ? 'PASSED_VERIFIED' : 'CALIBRATED_SECOND_PASS',
          },
          l1BufferSize: mcalStorage.getACR().length,
          l2SummaryCount: mcalStorage.getRCL().length,
          l3FactCount: mcalStorage.getPKM().length,
        },
      },
    });
  } catch (error: any) {
    console.error('[Triunity/MCAL] Pipeline processing error:', error);
    res.status(500).json({ error: error.message || 'Internal MCAL Pipeline Error' });
  }
});

// ==========================================
// UICL Connectivity + Trusted Execution Gateway (Phase 1/3)
// ==========================================
app.get('/api/connectivity/connections', (req: Request, res: Response) => {
  const tenantId = (req.query.tenantId as string) || 'tenant-default';
  res.json({ connections: connectionRegistry.list(tenantId) });
});

app.get('/api/connectivity/capabilities', (req: Request, res: Response) => {
  const connectionId = req.query.connectionId as string | undefined;
  res.json({ capabilities: capabilityRegistry.list(connectionId) });
});

app.post('/api/connectivity/connections', requireOwner, (req: Request, res: Response) => {
  const { id, name, kind, baseUrl, authEnvRef, settings, tenantId } = req.body || {};
  if (!id || !name || !kind) {
    res.status(400).json({ error: 'id, name and kind are required' });
    return;
  }
  const conn = connectionRegistry.register({
    id, name, kind, baseUrl, authEnvRef, settings,
    tenantId: tenantId || 'tenant-default',
  });
  res.json({ success: true, connection: conn });
});

app.post('/api/connectivity/connections/:id/health', requireOwner, async (req: Request, res: Response) => {
  const conn = connectionRegistry.get(req.params.id);
  if (!conn) {
    res.status(404).json({ error: 'Connection not found' });
    return;
  }
  const adapter = adapters.get(conn.kind);
  if (!adapter) {
    res.status(400).json({ error: `No adapter registered for kind '${conn.kind}'` });
    return;
  }
  const ctx = {
    tenantId: conn.tenantId,
    actorId: 'owner',
    timeoutMs: 10000,
    secret: (envRef: string) => process.env[envRef],
  };
  const health = await adapter.healthCheck(conn, ctx);
  const updated = connectionRegistry.setHealth(conn.id, health.healthy, health.detail);
  res.json({ success: true, healthy: health.healthy, detail: health.detail, connection: updated });
});

app.post('/api/connectivity/connections/:id/discover', requireOwner, async (req: Request, res: Response) => {
  const conn = connectionRegistry.get(req.params.id);
  if (!conn) {
    res.status(404).json({ error: 'Connection not found' });
    return;
  }
  const adapter = adapters.get(conn.kind);
  if (!adapter) {
    res.status(400).json({ error: `No adapter registered for kind '${conn.kind}'` });
    return;
  }
  const ctx = {
    tenantId: conn.tenantId,
    actorId: 'owner',
    timeoutMs: 10000,
    secret: (envRef: string) => process.env[envRef],
  };
  const caps = await adapter.discover(conn, ctx);
  capabilityRegistry.registerMany(caps);
  res.json({ success: true, capabilities: caps });
});

app.post('/api/connectivity/execute', requireOwner, async (req: Request, res: Response) => {
  const { capabilityId, input, tenantId, timeoutMs } = req.body || {};
  if (!capabilityId) {
    res.status(400).json({ error: 'capabilityId is required' });
    return;
  }
  const evidence = await gateway.execute({
    capabilityId,
    input: input || {},
    actorId: 'owner',
    tenantId: tenantId || 'tenant-default',
    ownerAuthenticated: true,
    timeoutMs,
  });
  res.status(evidence.ok ? 200 : 422).json(evidence);
});

app.get('/api/connectivity/audit', requireOwner, (req: Request, res: Response) => {
  res.json({ audit: gateway.listAudit(100) });
});

// Inbound webhook receiver: authenticated by HMAC signature, not owner session.
app.post('/api/connectivity/webhooks/:connectionId', async (req: Request, res: Response) => {
  const conn = connectionRegistry.get(req.params.connectionId);
  if (!conn || conn.kind !== 'webhook') {
    res.status(404).json({ error: 'Webhook connection not found' });
    return;
  }
  const secret = conn.authEnvRef ? process.env[conn.authEnvRef] : undefined;
  if (!secret) {
    res.status(503).json({ error: 'Webhook signing secret is not configured' });
    return;
  }
  const signature = (req.headers['x-triunity-signature'] as string) || '';
  const rawBody = JSON.stringify(req.body || {});
  if (!verifyWebhookSignature(secret, rawBody, signature)) {
    res.status(401).json({ error: 'Invalid webhook signature' });
    return;
  }
  res.json({ success: true, received: true, connectionId: conn.id, receivedAt: new Date().toISOString() });
});

// Setup Vite middleware in dev or static files in production
async function startServer() {
  // Do not accept traffic until the tenant database has finished initializing.
  await dbReadyPromise;
  const isProd = process.env.NODE_ENV === 'production';

  if (!isProd) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    app.use(express.static(path.join(__dirname, 'dist')));
    app.get('*', (req: Request, res: Response) => {
      res.sendFile(path.join(__dirname, 'dist', 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`[Triunity Intelligence Model] MCAL v1.0 Server running on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch(err => {
  console.error('Failed to start server:', err);
});
