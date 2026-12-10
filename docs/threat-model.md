# Threat model

The public site computes a bullpen card from stored MLB stats. It has no accounts and no LLM.

## Assets

- The Postgres database of games, appearances, and reports.
- `ADMIN_TOKEN`, `DATABASE_URL`, `VERCEL_TOKEN`, and `NEON_API_KEY`. None of these are in the client bundle.
- The ingest cache on disk. It is gitignored.

## Actors

- A visitor with a browser.
- The owner, who holds `ADMIN_TOKEN`.
- The MLB Stats API, which this repo reads and does not write.

## Trust boundaries

- The browser is untrusted. Middleware rate-limits each visitor in process memory. The counters are per process, not global: each Vercel isolate and each Node process has its own map. On Vercel the key is the first address in `x-vercel-forwarded-for`, then `x-forwarded-for`. Vercel overwrites both headers before the app runs. Outside Vercel the key is the socket address copied from the connection. `x-real-ip` is not the visitor key. `POST /api/report`, `POST /api/event`, and `POST /api/client-error` use that same key. `DUGOUT_TEST_ROUTES=1` raises that cap so the Playwright server, which shares one socket, can finish the suite. Production does not set the flag. The key is not written to the database or to logs.
- `/ops` and `/admin/reports` require `ADMIN_TOKEN`. Everyone else gets 404.
- `LIVE_POLL` is unset, so the server does not poll MLB unless the owner sets it later.

## Public endpoints

| Path | What crosses the boundary | Mitigation | Not mitigated |
| --- | --- | --- | --- |
| `GET /board`, `/how`, `/matchup`, and the other pages | A date query and the computed HTML | Date check, row cap of 1000, statement timeout 3s, per-visitor limit | A visitor can still request many distinct dates under the limit |
| `POST /api/report` | `cellPath` and a note of at most 500 characters | Origin check, body cap, email redaction, existing hourly caps | The note is free text up to that cap |
| `POST /api/client-error` | A message of at most 200 characters | Same caps, emails and digits removed, source `client` | A client can send a beacon until the rate limit |
| `POST /api/event` | An allowlisted name and props | `DNT` and `Sec-GPC` store nothing | Counts are per process, not global |
| `GET /ops` | The admin token | Constant-time compare, 404 otherwise | A stolen token reads the ops page |

A canceled query is JSON `503` `{"error":"statement timeout","requestId":"..."}` on every page and route handler. The mark is on that response, so a client abort cannot make the next request with the same id return 503. The request id is the same id returned on the response. It is not an IP.

## Scanning

CI runs gitleaks on the git history and `pnpm audit --prod --audit-level high`. `tests/security/fake-key.fixture` is the only allowlisted path. A commit that adds a new AWS-shaped key fails gitleaks. Dependabot opens weekly update PRs.
