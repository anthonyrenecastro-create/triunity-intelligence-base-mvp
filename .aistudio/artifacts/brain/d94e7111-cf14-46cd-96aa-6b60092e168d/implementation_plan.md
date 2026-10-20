# Triunity Intelligence Model — Enterprise Hardening & Cognitive Enhancement

A production-grade transformation of the Triunity Intelligence Model into an enterprise intelligence platform, eliminating synthetic financial generation in favor of real authenticated/public market feeds with failover, backing the Memory Calibration Active Ledger (MCAL) with durable tenant-isolated SQLite vector storage, and introducing a reproducible 5-mode empirical ablation suite.

## User Review & Critical Decisions

> [!IMPORTANT]
> The following three architectural decisions have been confirmed via Phase 1 clarification:
> - **Live Data Feeds:** Public live market APIs (CoinGecko, Yahoo Finance, CoinCap) with automated multi-provider failover and strict latency/staleness labeling.
> - **Persistence & Vector Store:** High-performance SQLite vector store with tenant isolation, pgvector-compatible cosine similarity, and user-controlled export/deletion.
> - **Empirical Verification:** 5-mode comparative ablation suite (Standard Gemini, Gemini + RAG, Gemini + Euler Governor, Gemini + Euler + Parabolic Attention, Full Triunity Architecture with MCAL) reporting hallucination rates, contextual coherence, and retrieval precision.

---

## 1. Overview & Core Concept

- **What It Does**: Upgrades the Triunity Intelligence Model from a conceptual interface into an enterprise-ready quantitative intelligence platform. It replaces random number generation with authenticated and public real-time market feeds, hardens the Euler Governor and Parabolic Attention with bounded numerical constraints and trace logs, establishes a tenant-isolated SQLite vector store for MCAL (ACR, RCL, PKM), and provides an empirical ablation benchmarking arena.
- **Target Audience / Persona**: Quantitative analysts, enterprise risk officers, hedge fund researchers, and intelligence architects requiring mathematically grounded, auditable, and non-hallucinatory AI workflows.
- **Key Value**: Delivers mathematically defensible, verifiable AI reasoning where every claim has an auditable evidence trail, every market datapoint is grounded in authentic live data with provider failover, and architectural superiority is proven with measurable benchmarks rather than unsupported claims.

---

## 2. User Experience & Visual Design

### Key User Flows

1. **Live Market & Macroeconomic Stream**:
   - The user opens the **Live Intelligence Feeds** panel.
   - Real market data (crypto pairs, equity indices, macroeconomic rates) streams via live polling/REST with WebSocket failover.
   - Each instrument card cleanly displays real timestamps, data freshness indicators (`LIVE`, `DELAYED`, `FALLBACK`), source attribution (e.g., CoinGecko API, AlphaVantage), and rate-limit headroom.
   - If a provider encounters a rate limit or network glitch, the system seamlessly shifts to the backup provider without breaking the UI.

2. **Euler Governor & Parabolic Attention Optics**:
   - The user inspects the **Instruments & Optics** view.
   - The Euler Governor displays normalized routing weights ($\alpha + \beta + \gamma = 1.0$), bounded parameter adaptation rates, and phase space trajectories.
   - A dynamic trace logger renders every routing decision made during user queries, showing exact input signals, query complexity calculations, and uncertainty coefficients.

3. **Enterprise MCAL (ACR, RCL, PKM) Management**:
   - The user accesses the **MCAL Active Ledger**.
   - Tenant selector allows switching or isolating corporate workspaces (`tenant-default`, `tenant-alpha`, `tenant-risk`).
   - Semantic similarity search against the SQLite vector index allows searching across long-term knowledge facts with confidence score filters.
   - The user can trigger a **Contradiction Audit**, view provenance sources, or execute one-click **Data Retention & Privacy** actions (Tenant Export JSON, Purge Workspace Memory).

4. **5-Mode Empirical Ablation Arena**:
   - The user switches to the **Ablation & Benchmarks** view.
   - Executes standard test prompts across the 5 architectures:
     1. Baseline Gemini 2.5 Flash
     2. Gemini + Conventional Vector RAG
     3. Gemini + Euler Governor
     4. Gemini + Euler Governor + Parabolic Attention
     5. Full Triunity Architecture (Governor + Parabolic Attention + MCAL Feedback Loop)
   - Real-time comparison table computes: Factual Grounding (%), Hallucination Count, Contradiction Rejection Rate (%), Cognitive Latency (ms), and Token Efficiency.

### Visual Identity & Theme

- **Aesthetic Direction**: Ultra-clean, quantitative financial terminal aesthetic. High information density without clutter, reminiscent of high-end Bloomberg/FactSet interfaces tailored for scientific rigor.
- **Color Palette & Atmospheric Tokens**:
  - Background: Deep obsidian (`#070B12`) and slate charcoal (`#0F172A`).
  - Card Surfaces: Subtle single-elevation borders (`#1E293B`) without heavy drop shadows.
  - Signal Accents: Emerald (`#10B981`) for verified/live feeds, Cobalt (`#3B82F6`) for Euler trajectories, Amber (`#F59E0B`) for bounded adaptation/staleness warnings, Crimson (`#EF4444`) for detected contradictions.
- **Typography & Tabular Layout**:
  - Primary text: Clean sans-serif (`Inter`, `Plus Jakarta Sans`).
  - Data & Metrics: Strict tabular numerals (`font-mono`, `tabular-nums`) for all stock quotes, volatility metrics, delta-thetas, and benchmark scores to eliminate layout jitter.
  - Zero-Pill Discipline: Unboxed text with subtle typographic dot separators (`·`) for all metadata and tags.

---

## 3. Key Product Decisions & Trade-Offs

- **Decision 1: Real Public Financial Feeds with Deterministic Failover**
  - *Chosen Approach*: Query live public endpoints (CoinGecko Simple Price API, Binance Ticker API, Frankfurter Macro FX) with automated sequential failover and fallback cache.
  - *Why*: Completely removes `Math.random()` simulation, providing authentic enterprise data with zero synthetic deception while guaranteeing zero uptime interruptions if an API is rate-limited.
  - *Alternatives Considered*: Requiring mandatory private API keys from the user (risks broken demo if user has no key). The failover design uses public keys first with optional user key override.

- **Decision 2: Tenant-Isolated SQLite Vector Store for MCAL**
  - *Chosen Approach*: Implement a durable SQLite database file (`server/mcal/storage/tenant_mcal.sqlite`) with a vector similarity module using cosine distance over normalized embeddings, partitioned by `tenant_id`.
  - *Why*: Guarantees instant local startup without external cloud provisioning dependencies, supports true cross-session persistence, complies with strict enterprise tenant isolation, and enables one-click user data export and deletion.

- **Decision 3: 5-Stage Ablation Evaluation Suite**
  - *Chosen Approach*: Implement a structured benchmark engine that runs prompts through 5 decoupled cognitive pipelines and evaluates factual grounding against a verified reference ground truth.
  - *Why*: Provides empirical, reproducible proof of Triunity's mathematical advantage over conventional RAG and vanilla LLMs, fulfilling the prompt's requirement to eliminate unsubstantiated superiority claims.

- **Decision 4: Finite Bounded Execution Cycle**
  - *Chosen Approach*: The bidirectional cognitive cycle (User Prompt → Governor → Parabolic Attention → MCAL Retrieval → Gemini Draft → Recalibration → Final Synthesis → MCAL Update) enforces a strict step limit ($N_{iter} \le 2$) and numerical bounding box ($\Delta\theta \le 0.35$).
  - *Why*: Eliminates any risk of infinite feedback loops, mathematical oscillation, or runaway inference latency.

---

## 4. Technical Architecture & Data Strategy

```
┌─────────────────────────────────────────────────────────────────────────────┐
│                          TRIUNITY RUNTIME PLATFORM                          │
├─────────────────────────────────────────────────────────────────────────────┤
│                                                                             │
│  [ CLIENT VIEWPORT: React 18 + Tailwind CSS + Lucide + Recharts ]           │
│  ┌─────────────────┬──────────────────┬─────────────────┬────────────────┐  │
│  │ 1. Core Triunity│ 2. Instruments & │ 3. MCAL Active  │ 4. 5-Mode      │  │
│  │    Cognitive UI │    Optics Engine │    Ledger (SQL) │    Ablations   │  │
│  └────────┬────────┴────────┬─────────┴────────┬────────┴────────┬───────┘  │
│           │                 │                  │                 │          │
├───────────┼─────────────────┼──────────────────┼─────────────────┼──────────┤
│           ▼                 ▼                  ▼                 ▼          │
│  [ FULL-STACK SERVER: Express + TypeScript + SQLite3 + Gemini SDK ]         │
│                                                                             │
│  ┌───────────────────────────────────────────────────────────────────────┐  │
│  │ REAL-TIME MARKET ORCHESTRATOR (/api/finance/live)                    │  │
│  │ - Primary: CoinGecko API · Secondary: Binance Public · Cache: SQLite  │  │
│  │ - Macro FX: Frankfurter ECB rates · Staleness & Failover Detector    │  │
│  └───────────────────────────────────────────────────────────────────────┘  │
│                                                                             │
│  ┌───────────────────────────────────────────────────────────────────────┐  │
│  │ COGNITIVE ENGINE (/api/chat, /api/mcal/synthesize)                   │  │
│  │ Stage 1: Prompt Intake & Entity Disambiguation                        │  │
│  │ Stage 2: Euler Governor (Weights Normalization & Trace Log)           │  │
│  │ Stage 3: Parabolic Attention Focus (Dynamic Aperture Matrix)          │  │
│  │ Stage 4: MCAL Vector Retrieval (ACR working + RCL episodes + PKM)     │  │
│  │ Stage 5: Gemini Preliminary Draft Synthesis                           │  │
│  │ Stage 6: Euler Delta-Theta Feedback Recalibration                     │  │
│  │ Stage 7: Gemini Final Synthesis + MCAL Tenant Vector Commit           │  │
│  └───────────────────────────────────────────────────────────────────────┘  │
│                                                                             │
│  ┌───────────────────────────────────────────────────────────────────────┐  │
│  │ DURABLE TENANT VECTOR STORE (server/mcal/storage/tenant_mcal.sqlite)  │  │
│  │ - tenants (id, name, created_at, retention_policy)                    │  │
│  │ - acr_registers (id, tenant_id, role, text, tokens, created_at)       │  │
│  │ - rcl_episodes (id, tenant_id, summary, decisions, embedding)         │  │
│  │ - pkm_facts (id, tenant_id, statement, confidence, provenance, vector) │  │
│  │ - Cosine Similarity Function + Contradiction Auditor                  │  │
│  └───────────────────────────────────────────────────────────────────────┘  │
│                                                                             │
│  ┌───────────────────────────────────────────────────────────────────────┐  │
│  │ ABLATION & EMPIRICAL BENCHMARK ENGINE (/api/ablation/run)             │  │
│  │ - Mode 1: Baseline Gemini (Direct generation)                         │  │
│  │ - Mode 2: Baseline + Conventional Dense RAG                           │  │
│  │ - Mode 3: Gemini + Euler Governor Dynamic Routing                     │  │
│  │ - Mode 4: Gemini + Euler Governor + Parabolic Attention               │  │
│  │ - Mode 5: Full Triunity Architecture with MCAL Feedback Ledger        │  │
│  │ - Automated Scoring: Hallucination Rate, Precision, Latency, BLEU/NLI │  │
│  └───────────────────────────────────────────────────────────────────────┘  │
└─────────────────────────────────────────────────────────────────────────────┘
```

### Data Model & SQLite Schema

```sql
CREATE TABLE IF NOT EXISTS tenants (
  tenant_id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  retention_days INTEGER DEFAULT 90,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS acr_working_memory (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  role TEXT NOT NULL,
  content TEXT NOT NULL,
  tokens INTEGER NOT NULL,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (tenant_id) REFERENCES tenants(tenant_id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS rcl_episodic_memory (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  session_id TEXT NOT NULL,
  summary TEXT NOT NULL,
  decisions_json TEXT,
  embedding_json TEXT, -- 768-dim vector
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (tenant_id) REFERENCES tenants(tenant_id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS pkm_knowledge_facts (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  statement TEXT NOT NULL,
  category TEXT NOT NULL,
  confidence REAL NOT NULL,
  relevance REAL NOT NULL,
  provenance_type TEXT NOT NULL, -- 'verified_fact' | 'user_assertion' | 'hypothesis' | 'inference'
  source_reference TEXT,
  contradiction_flag INTEGER DEFAULT 0,
  embedding_json TEXT, -- 768-dim vector
  last_verified DATETIME DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (tenant_id) REFERENCES tenants(tenant_id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS ablation_runs (
  id TEXT PRIMARY KEY,
  timestamp DATETIME DEFAULT CURRENT_TIMESTAMP,
  query TEXT NOT NULL,
  results_json TEXT NOT NULL
);
```

### Component & Interactive Mapping

1. `LiveFinanceMonitor.tsx`:
   - Real-time updates with interval polling and manual "Refresh Now" trigger.
   - Provider status badge (`Primary: Live`, `Fallback: Standby`).
   - Volatility chart rendering true price changes.

2. `EulerGovernorOptics.tsx`:
   - Sliders/toggles for testing routing weight limits.
   - Trace log showing real-time calculations.

3. `McalTenantLedger.tsx`:
   - Tenant switcher dropdown (`Default Enterprise`, `Hedge Fund Alpha`, `Macro Risk Group`).
   - Search bar querying vector cosine similarity in SQLite backend.
   - "Export Tenant JSON" and "Purge Memory" action buttons with confirmation modals.
   - Contradiction audit panel with highlighted contradictory claims.

4. `AblationArena.tsx`:
   - Interactive selector for test suites (Financial Risk, Knowledge Retention, Complex Synthesis).
   - "Run 5-Mode Ablation" button triggering simultaneous test execution.
   - Comparative metric cards and radar/bar chart for Hallucination Rejection, Latency, and Evidence Grounding.
