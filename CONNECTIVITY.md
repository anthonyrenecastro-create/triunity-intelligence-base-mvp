# Triunity Intelligence — Native Connectivity (UICL + TEG)

Status: Phase 0 repairs complete; Phase 1 UICL core implemented; Phase 3
Trusted Execution Gateway implemented in its **read-only** increment.
This document states plainly what is live, what is interface-only, and what
is not built yet. Nothing here should be read as claiming a live external
integration that has not been credentialed and execution-tested.

## Architecture

- `server/connectivity/types.ts` — connection kinds, lifecycle states,
  risk categories, capability descriptors, and the adapter contract.
  Credentials are referenced **by environment-variable name only**
  (`authEnvRef`); secrets never enter registries, MCAL, or audit records.
- `server/connectivity/registry.ts` — in-memory Connection and Capability
  registries. Connection lifecycle: `discovered -> pending_authorization ->
  connected -> degraded / expired / revoked / failed`, enforced by a
  transition table.
- `server/connectivity/gateway.ts` — the Trusted Execution Gateway, the
  single execution entry point. Pipeline: resolve capability -> connection
  and tenant checks -> owner authentication -> risk policy -> input schema
  validation -> circuit breaker (3 failures, 30s) -> adapter invocation
  (bounded retry for idempotent reads) -> provenance + audit entry.
- `server/connectivity/index.ts` — wiring and built-in connections.

## Adapters (Phase 1)

| Adapter | State | Notes |
| --- | --- | --- |
| REST | Implemented | fetch-based, timeouts, 1MB response cap, Bearer token via env ref, **SSRF guard**: only public http(s), DNS results checked against private ranges, redirects not followed. |
| Scoped SQL | Implemented, live | Fixed parameterized templates over the MCAL SQLite tenant store (`mcal.get_tenant_state`, `mcal.search_memory`, `mcal.list_tenants`). Callers never supply raw SQL. |
| Webhook | Implemented | HMAC-SHA256 verification (`x-triunity-signature` header, secret in `WEBHOOK_SIGNING_SECRET`). Inbound-only. Note: signatures are verified over the re-serialized JSON body in this increment; raw-body capture is the production refinement. |
| Polling | Implemented | Runs a declared REST capability on an interval (min 10s), tracks consecutive failures, reports degradation after 3. |
| Local agent | Interface only | File/command capabilities are declared but classified `prohibited`; `invoke()` refuses. Pairing a real agent requires an approved trust policy (Phase 6). |
| GraphQL / OpenAPI / WebSocket / MCP | Not implemented | Kinds exist in the type system; the gateway reports "no adapter registered" honestly. OpenAPI adapter synthesis is Phase 2 (ACS). |

## Risk policy (Phase 3 read-only increment)

- `read_only` — executable through the gateway.
- `reversible_write`, `consequential_write` — **denied** until the owner
  approval workflow lands in a later increment. New connectors default to
  read-only capabilities.
- `prohibited` — always denied.
- Every execution (allowed, denied, error) appends an audit entry:
  actor, tenant, capability, risk category, decision, latency.
  Audit is in-memory (last 500) in this increment; durable audit storage
  is a later hardening step.

## HTTP routes

| Route | Auth | Purpose |
| --- | --- | --- |
| `GET /api/connectivity/connections` | public | List connections for a tenant |
| `GET /api/connectivity/capabilities` | public | List capabilities |
| `POST /api/connectivity/connections` | owner | Register a connection (starts `discovered`) |
| `POST /api/connectivity/connections/:id/health` | owner | Run adapter health check, update lifecycle |
| `POST /api/connectivity/connections/:id/discover` | owner | Run adapter discovery, register capabilities |
| `POST /api/connectivity/execute` | owner | Execute a capability through the gateway |
| `GET /api/connectivity/audit` | owner | Recent gateway audit entries |
| `POST /api/connectivity/webhooks/:connectionId` | HMAC | Inbound webhook receiver |

Owner authentication is the Phase 0 session login
(`BASE_OWNER_PASSWORD` / `BASE_SESSION_SECRET`, see `.env.example`).

## Not yet built (later phases of the V2.0 spec)

- Phase 2: OpenAPI importer + adapter synthesis (ACS) and Connector Studio.
- Phase 4: MCAL Capability Knowledge Registry and real embedding retrieval.
- Phase 5: Euler Governor / Parabolic Bridge prioritization of results
  (relevance/freshness/confidence) — never of authorization.
- Phase 6: credentialed native integrations (GitHub, Google, Postgres)
  executed and verified live; local-agent pairing and trust policy.
- Phase 7: finance feed consolidation into UICL with LIVE / DELAYED /
  CACHED / SIMULATED / UNAVAILABLE labeling.
- Phase 8: ablation engine refactor with measured (not hardcoded) metrics.
- Phase 9: workflow orchestration. Phase 10: Connectivity Center UI,
  including the owner login surface the gated routes expect.

## Tests

`npm test` runs the MCAL suite and `tests/connectivity.test.ts`
(registry lifecycle, gateway policy denials, SSRF guard, webhook
signatures, schema validation).
