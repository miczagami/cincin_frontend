# Deploys, live games and rate limits

Ticket: [#26](https://github.com/miczagami/cincin_frontend/issues/26). Map: [#5](https://github.com/miczagami/cincin_frontend/issues/5). Related: [#8 soft launch](https://github.com/miczagami/cincin_frontend/issues/8), [runbook review G3/G4](https://github.com/miczagami/cincin_frontend/blob/claude/sharp-gauss-5tdzpq/research/sevalla-runbook-review.md), [config checklist Q4](https://github.com/miczagami/cincin_frontend/blob/claude/sharp-gauss-5tdzpq/research/production-config-checklist.md).

Researched 2026-12-02/03 against `cincin_backend@74cbbbf` (= `origin/main`), `cincin_frontend@7e3aa7a`, and installed packages `socket.io@4.8.3`, `express-rate-limit@8.3.0`. Sevalla facts come from `docs.sevalla.com` (read directly this time) and a read-only look at the `cincin_backend` application through the Sevalla API. Socket.IO's site was blocked by the network allowlist, so its docs were read from their source repository (`socketio/socket.io-website`) and the installed package code.

Labels: **Fact** = read in code or a primary source. **Inference** = reasoned from facts, not tested. **Rec** = recommendation.

## Answer

1. **A deploy loses every running multi-device game, and nothing ever finishes or cleans up those games.** After the restart, players can't rejoin (`409 Game already in progress`). No round timer is running, so the round never reveals. The game stays `IN_PROGRESS` until the host taps End Game. Lobbies and pass-the-phone games survive, apart from a few failed requests.
2. **Sevalla can't give a long graceful drain.** It waits 5 s, sends `SIGTERM`, and kills the instance 30 s after shutdown begins. The docs mention no setting to change this. A "wait for live games to finish" drain therefore has to happen *before* the deploy is triggered, not inside `SIGTERM`.
3. **Socket.IO connection-state recovery doesn't help with deploys as the code is set up today.** The built-in adapter keeps recovery sessions in process memory. It would only help across a restart with the Redis Streams adapter, and even then the server's round and reconnect timers would still be lost.
4. **Nearly everything needed to resume a game after a restart is already in Postgres** (`roundStartedAt`, `roundTimerSecs`, `round.endedAt`, player `status`/`disconnectedAt`). Resuming on one instance needs no Redis. Redis is only needed to run more than one instance.
5. **The proxy-IP problem is real but already handled:** `CLIENT_IP_HEADER=cf-connecting-ip` is the correct fix, per Sevalla's own docs. The **shared-IP problem is also real and is worse than the ticket says.** By code-path estimate, a single phone playing pass-the-phone can reach 100 requests in 15 minutes. Age-verification polling uses up the 20 auth requests in about a minute.

**Rec for launch:**
- **Soft launch:** deploy by hand in a quiet window, after a live-game check. Add probes and the Dockerfile build so deploys are zero-downtime for REST. Switch authenticated routes to per-user rate limits.
- **Before public launch:** build Postgres-based resume after restart, which also covers crashes.
- **Later:** add Redis only when scaling past one instance.

## What a deploy loses today

### In-process state (Fact)

| State | Where | What a restart does |
|---|---|---|
| Socket.IO rooms (`game:<id>`) and socket ids | built-in in-memory adapter; `io` options set no adapter and no `connectionStateRecovery` (`src/config/socketServer.js:46-54`) | Gone. Clients reconnect with new sockets that are in no room. |
| `disconnectTimers` (2-min reconnect windows) | `socketServer.js:28`, armed at `:687-712` | Gone. A player who was inside a reconnect window is never frozen. If the host was the one disconnected, the game is never ended with `HOST_DISCONNECTED`. |
| Round timers | bare `setTimeout` in `beginRound`, `socketServer.js:336-340` | Gone. The open round never times out, so it never auto-skips or reveals. |
| Next-round timer (3 s after a reveal) | `socketServer.js:575` | Gone. If the deploy hits in that gap, no next round ever starts. |
| `gamesToldEndFailed` | `socketServer.js:34` | Gone. Returning players aren't told that a server end failed. Minor. |
| `endsRunning` (per-game end mutex) | `src/services/gameService.js:1023` | Gone. Harmless: the end itself is a conditional `updateMany … where status: "IN_PROGRESS"` inside a transaction (`gameService.js:1136-1140`), so a killed end rolls back. |
| `gameRooms` | `socketServer.js:24` | Dead code: only ever `.delete`d (`:637`), never written. |
| Rate-limit counters | express-rate-limit default `MemoryStore` (`src/app.js:32-49`) | Reset to zero on every deploy. The docs say so: "all rate limits in the default MemoryStore are reset when the node.js process is restarted" [E1]. |
| Cron schedules | `node-cron` in-process (`src/jobs/cronScheduler.js:95-108`), behind `CRON_ENABLED` | Re-registered at boot. A job is only missed if its minute falls inside the restart gap. All jobs run at minute 0 (hourly, or daily/weekly/monthly at 06–10 UTC). |
| Redis | `src/config/redis.js` | **Nothing is lost, because nothing uses it.** `getRedisClient()` is imported but never called, so `/health` always reports `redis: disconnected`. |

### The shutdown path (Fact)

`src/server.js:47-56` handles `SIGTERM` by calling `io.close()` and then `httpServer.close()`. When it's done it flushes Sentry for up to 2 s and calls `process.exit(0)`.

`io.close()` closes every socket with reason `"server shutting down"` (`node_modules/socket.io/dist/index.js:489-496`). That fires each socket's `disconnect` handler, which starts `handleDisconnect` (`socketServer.js:648-714`). The handler writes `status: DISCONNECTED` for the player, emits to a room that is already closing, and arms a 2-minute timer. These are async database writes racing `process.exit`. So after a deploy, some players in a game are recorded as `DISCONNECTED` and others are still `ACTIVE`, depending on timing.

### After the new instance starts: multi-device / remote games (Fact, traced through code)

1. **The client reconnects.** `socketService.js:37-46` allows 10 attempts, with delays from 1 s up to a 5 s maximum. After a reconnect, `useMultiDeviceGame.js:34-43` emits `game:join`.
2. **The rejoin is refused.** `handleJoinRoom` (`socketServer.js:184-238`) finds no `disconnectTimers` entry, so the game isn't treated as a reconnect. Because the game is `IN_PROGRESS`, the server throws `409 "Game already in progress"`.
3. **The client hides the refusal.** It catches the error and calls `refresh()`, which does a REST `GET /state` (`useMultiDeviceGame.js:35-39`). The "Connection lost. Reconnecting..." banner clears on connect (`GamePlayPage.jsx:176-181`), so the screen looks normal.
4. **The game stalls.** The local countdown reaches 0 and does nothing in multi-device mode: `if (isMultiDevice) return;` (`GamePlayPage.jsx:79`). No `round-reveal` or `round-start` ever arrives, because no socket is in the room and no server timer is running. Guesses sent over the socket are still accepted (`handleGuess` doesn't check room membership). If every active player submits, a reveal is emitted to an empty room. **Inference:** players see a timer stuck at 0 or "waiting for others" indefinitely.
5. **Only the host can end it.** REST `POST /games/:id/end` (`gameService.hostEndGame`) still works, and the End Game button calls it (`gameStore.js:291-295`). The other players aren't told, because the room is empty.
6. **Nothing cleans up afterwards.** Nothing sweeps stale `IN_PROGRESS` games: `EXPIRED` is never set anywhere in `src/` outside cellar-club seasons. If the host leaves, the game stays `IN_PROGRESS` forever.

If the deploy takes longer than the client's reconnect budget (about 20–60 s, **Inference** from the backoff settings plus socket.io-client's default 0.5 jitter), the client stops retrying and the "Reconnecting..." banner stays up until the page is reloaded.

**Lobbies survive.** A `LOBBY` game takes the new-join path (`socketServer.js:210-233`), so players rejoin normally.

### Pass-the-phone games (Fact)

Pass-the-phone games are REST-only. Guess, advance, auto-skip, opt-out and end are all REST routes (`src/routes/games.js:128-198`). The turn timer runs on the client (`GamePlayPage.jsx:74-84`), and all game state lives in Postgres (`currentTurnOrder`, rounds, guesses).

A restart costs at most the requests that land during the swap. A failed submit shows an error, and the player can retry. **They are not dropped.**

### What Sevalla does during a deploy (Fact)

**Rollout** [S1]: Sevalla "starts new instances, sends them traffic once they're ready, and only then stops old instances". This is zero-downtime **only with a readiness probe**. Without one, "an instance counts as ready as soon as its container starts", so brief errors are possible.

**Stopping** [S2]: "Sevalla waits 5 seconds, sends `SIGTERM`, and stops the instance if it's still running 30 seconds after the shutdown began." The docs mention no setting for this. Start commands run through `/bin/sh -l -c` don't pass `SIGTERM` on.

**Deploy controls** [S1]:
- Auto-deploy is per application and deploys every push to the default branch.
- Manual deploys can target a branch or a commit SHA.
- A deploy hook is a secret URL that deploys the default branch, usable "from CI, a scheduled job". There is **no built-in scheduler**.
- Rollback reuses the previous image.

Pipelines promote an image from one application to another with the build skipped [S3]. The go-live checklist recommends reaching production through a staging application [S4].

**The live `cincin_backend` application** (Sevalla API, read 2026-12-03):
- `auto_deploy: false`
- `build_type: nixpacks` (the runbook says Dockerfile)
- web size `h1` (300 MB, 0.3 CPU), 1 instance
- **`readiness_probe: {}` and `liveness_probe: {}` (none)**
- no pre-deploy job
- only the `*.sevalla.app` domain
- one deployment so far: manual, 2026-12-02, about 2 minutes from start to finish

So today's deploys aren't zero-downtime even for REST. The runbook's step-5 probes and job haven't been applied yet. **Inference:** this is the pre-cutover app.

## Options

Effort is rough developer-days including tests. The pre-launch period has heavy merge traffic: several PRs a day.

| Option | Effort | Protects | Risks / limits | Cost |
|---|---|---|---|---|
| **A. Auto-deploy, accept drops** | 0 | Nothing. Every merge to `main` kills live multi-device games and leaves them stuck (see above). | Players hit frozen games with no explanation. Orphaned `IN_PROGRESS` rows build up. Bad in a soft launch where every session matters. | $0 |
| **B. Manual deploys in a quiet window, gated by a live-game check** | ~0.5 day: a runbook step plus a saved query. Optional "update soon" banner: +1–2 days (a socket broadcast or a `/api/status` flag, plus a banner). | Games, as long as the deployer checks and nobody is playing. | Relies on discipline. Hotfixes still drop games. The "quiet window" for a social tasting game is a guess (**Inference:** weekday mornings AEDT, not evenings or weekends). Scheduling needs an external cron calling the deploy hook, e.g. GitHub Actions [S1]. Doesn't fix crash or OOM restarts on a 300 MB H1. | $0 |
| **C. Drain before deploying** | ~1–2 days: an admin-only endpoint sets an in-memory "draining" flag. While it's set, new multi-device `start`s are refused ("CinCin is updating, try again in a few minutes"). The endpoint reports live-game count. The deployer waits for 0, then deploys; the restart clears the flag. | Every game in progress when the drain starts. | **It can't run inside `SIGTERM`**, because Sevalla allows 30 s [S2]. A game can last up to 20 rounds × (300 s + 3 s) ≈ **101 min** at the limits (`config/index.js` game limits), or about 21 min at the defaults. So a drain needs a cap, then option B's behaviour. An env-var flag doesn't work, because env changes only apply at the next deploy [S5]. | $0 |
| **D1. Resume after restart from Postgres** | ~3–5 days, backend plus a little frontend. (1) `handleJoinRoom` accepts any player of an `IN_PROGRESS` game based on their database row, not the `disconnectTimers` Map. (2) At boot, scan `IN_PROGRESS` multi-device games and re-arm round deadlines (`roundStartedAt + roundTimerSecs`), next-round starts for revealed rounds, and reconnect deadlines (`disconnectedAt + 2 min`). Overdue ones fire at once. (3) On `SIGTERM`, stop treating shutdown as players disconnecting. (4) The client keeps its countdown from the server deadline. | Deploys, **and crashes or OOM restarts**. Games pause for the restart (seconds with probes) and continue. | During the 5–30 s rolling overlap, old and new instances can both fire a timer. Existing guards cover reveal (`round.endedAt`), round (`currentRound`) and end (the conditional update). New code must stay idempotent. Doesn't allow more than one instance. Needs integration tests (there's already `tests/integration/hostDisconnect.test.js` to build on). | $0 |
| **D2. Room and timer state in Redis** | ~1.5–3 weeks. Covers D1's work, plus the Redis Streams adapter, timers as Redis-backed delayed jobs, per-game locks, moving cron to a Sevalla Cron job process, and the Redis client that is wired up but never used. | Same as D1, **and unblocks more than one instance** (runbook "Why one instance"). | More moving parts. Redis must not be shared or exposed [I2]. The Sevalla docs don't say whether Redis/Valkey data survives a restart (**unverified**). | Sevalla DB1 $5/mo (0.25 GB) [S6] |
| **E. Socket.IO connection-state recovery** | ~0.5 day for config and client handling of `socket.recovered`. | **Brief network blips only** (Wi-Fi drop, phone sleep): the socket gets back its rooms and missed events. | With the built-in adapter, sessions live in process memory (`persistSession`, `socket.io-adapter`), so **a restart loses them**. "Recovery will not always be successful", so you "still need to handle the case where the states of the client and the server must be synchronized" [I1]. The plain Redis adapter doesn't support it; the Redis Streams adapter stores sessions in Redis [I1][I2]. Even then server timers are lost, so it complements D, it doesn't replace it. | $0 (or within D2) |

**Do regardless of the option chosen:**
- Apply the runbook's probes. A readiness probe on `/health` and a liveness probe on `/health/live` are what make Sevalla's rollout overlap work [S1].
- Apply the runbook's Dockerfile build and pre-deploy job.

Without the readiness probe, every deploy also causes a short REST outage, and sockets reconnect into a container that isn't listening yet.

## Rate limits

### Is the proxy-IP issue real? Yes, and the existing fix is the right one (Fact)

Sevalla's ingress "connect[s] from addresses in the location's pod network, `10.244.0.0/16`". The docs say not to use the TCP address as the visitor's IP: "it's Sevalla's ingress". For Express they say to read `CF-Connecting-IP`. They also note that trusting all hops (`trust proxy: true`) returns a value the visitor sets, and that trusting `10.244.0.0/16` returns Cloudflare's address [S7].

Cloudflare "refuses requests that already carry the header, with `error code: 1000`, so a client can't forge it" [S8].

The code:
- sets no `trust proxy`;
- keys both limiters on `CLIENT_IP_HEADER` when it's set, or on `req.ip` otherwise (`src/app.js:24-28`, `src/config/index.js:43-46`);
- passes the result through `ipKeyGenerator`, which groups IPv6 addresses by /56 (`express-rate-limit` default [E1]).

So:
- **without** `CLIENT_IP_HEADER`, every user shares one bucket (100 requests and 20 auth per 15 min), which means a global lockout;
- **with** `CLIENT_IP_HEADER=cf-connecting-ip`, the key is the real client IP.

`trust proxy` is the wrong tool here, because it would yield Cloudflare's IP.

**Unverified:** whether the variable is set on the Sevalla app. Listing the app's environment-variable keys was denied in this session. The runbook's two-network `RateLimit-Remaining` check (step 7) answers it.

### Is the shared-IP problem real? Yes (Inference from code paths, to be measured)

Limits: `/api/*` allows 100 per 15 min, and `/api/auth/*` allows 20 per 15 min on top (`app.js:32-49`, `config/index.js:49-52`). Socket.IO traffic (`/socket.io`) isn't limited.

**Multi-device**, per player per round:
- **Requests:** about 2–4 `GET /api/scan/taxonomy/search`, one per typing pause over 300 ms (`GamePlayPage.jsx:106-110`, `gameStore.js:316`). Add a `GET /state` for every join, leave or opt-out event.
- **Group on one venue Wi-Fi:** 6 players × ~3 requests × ~15 rounds in 15 min ≈ **250+ requests from one IP**, so the group is throttled mid-game.

**Pass-the-phone**, on one device:
- **Requests per turn:** taxonomy searches (2–4), `POST guess` + `GET state`, then `POST advance` + `GET state` (`gameStore.js:226-285`). That's about 7 per turn.
- **One phone:** with 45–60 s turns, that's about 100–140 requests in 15 minutes, **so even one phone can be throttled**.
- **Effect:** a throttled `POST guess` or `POST advance` blocks the game for up to 15 minutes.

**Auth limiter (20 per 15 min)** covers all of `/api/auth/*`, including:
- `POST /auth/refresh`;
- the age-verify routes (`app.use("/api/auth/", authLimiter)` sits above `/api/auth/age-verify`).

`AgeVerifyPage.jsx:40-44` polls `/auth/age-verify/status` **every 3 s**, so one user uses up their auth budget in about a minute of verification. On shared Wi-Fi, a group's token refreshes and logins share the same 20.

**Unverified:** Australian mobile carriers' use of IPv4 CGNAT, which would make one IP hold many strangers. No primary source was checked.

### Per-IP vs per-user

| Option | What it means | Pros | Cons |
|---|---|---|---|
| **Keep per-IP, raise limits** | e.g. `RATE_LIMIT_MAX=1000`, `AUTH_RATE_LIMIT_MAX=100` (env vars, no code) | Zero code | Weakens brute-force protection on login. Still unfair on CGNAT or venue Wi-Fi. |
| **Per-user for signed-in requests, per-IP for credentials** (rec) | `keyGenerator` reads the Bearer token and checks its signature with `jwt.verify`, without the database session lookup. Signed-in requests are keyed `user:<id>`; anything else falls back to `ipKeyGenerator(clientIp)`. Same pattern as the docs' "username, or API key" [E1]. | Each player gets their own budget regardless of network. Brute-force limits on `login`/`signup`/`social`/`password-reset`/`verify-email` stay per-IP. | ~1 day with tests. The limiter has to run the token check. An attacker with a valid account gets a per-user budget, so keep a looser per-IP backstop. |
| **Per-user only** | Same, with no IP backstop | Simplest mental model | Unauthenticated abuse is only limited by the strict auth limiter |

The recommended shape:
- **Signed-in `/api/*`:** a per-user limit of about 600 per 15 min. Size it from real traffic in the rehearsal.
- **All `/api/*`:** a per-IP backstop of about 2,000 per 15 min.
- **Credential endpoints only:** the 20-per-15-min per-IP limiter.
- **Moved out of the credential limiter:** `/auth/refresh` and `/auth/age-verify/status`, which go under the per-user limit instead.

Two cheaper client-side fixes would reduce load anyway:
- cache taxonomy results;
- slow the age-verify poll to 5–10 s, or stop once the webhook result arrives (#12 already makes the webhook the source of truth).

The `MemoryStore` is fine on one instance. More than one instance needs a shared store (Redis), which is part of D2.

## Recommendation (Rec)

**Soft launch:**
- Keep auto-deploy **off**. It's already off on the Sevalla app.
- Deploy by hand in a weekday-morning AEDT window.
- Before each deploy, check for live multi-device games, e.g. `SELECT count(*) FROM games WHERE status='IN_PROGRESS' AND "multiplayerType"<>'PASS_THE_PHONE' AND "roundStartedAt" > now() - interval '30 minutes'`.
- Skip the in-app banner. An invite-only group can be told directly.
- Apply the runbook's probes, Dockerfile build and pre-deploy job, so REST stays up through deploys.
- Ship per-user rate limits, and move `refresh`/`age-verify/status` out of the auth limiter.

**Before the public launch:** build **D1 (Postgres resume)**. It turns deploys and crashes into a few-second pause and removes the stuck-forever games. Add E (recovery) only if blips show up in Sentry.

**When the single instance runs out:** do D2 (Redis).

## Decisions for the owner

1. **Deploy policy for the soft launch?**
   a) Auto-deploy on every push, accept dropped games
   b) **Manual deploys in a quiet window after a live-game check (rec)**
   c) b plus an in-app "update in a few minutes" notice and a drain switch that stops new games
   d) Don't soft-launch until games survive restarts
2. **When should games survive a restart?**
   a) Not planned; accept drops and crashes
   b) **Postgres-based resume before the public launch (rec)**
   c) Postgres-based resume before the soft launch
   d) Go straight to Redis (resume plus multiple instances)
3. **How should signed-in requests be rate-limited?**
   a) Per-IP as now, with higher env limits
   b) **Per user, with per-IP kept for login/signup/reset and a loose per-IP backstop (rec)**
   c) Per user only
4. **What happens to a game the server can't resume (a crash before D1, or a host who never returns)?**
   a) Leave it `IN_PROGRESS` (today)
   b) **An hourly sweep ends multi-device games idle for more than 30 min, as `EXPIRED` with no results (rec)**
   c) The sweep ends them as `COMPLETED` with scores so far

## Open questions that could change this

- **Real request volume per game.** Measure it in the runbook rehearsal (G1) before choosing numeric limits.
- **Whether `CLIENT_IP_HEADER` is set on the Sevalla app.** Env-var listing was denied here.
- **Whether Sevalla's 30 s stop limit is configurable.** The docs describe it as fixed; support could confirm. A longer limit still wouldn't cover a 20-minute game.
- **The quiet window.** There is no usage data yet. The soft launch (#8) produces it.

## Sources

Code:
- `cincin_backend@74cbbbf`: `src/server.js`, `src/app.js`, `src/config/{index,socketServer,redis}.js`, `src/services/gameService.js`, `src/routes/{games,auth,ageVerify}.js`, `src/jobs/cronScheduler.js`, `prisma/schema.prisma`, `documentation/DEPLOYMENT-SEVALLA.md` (step 2.1, step 9, "Why one instance"), `node_modules/socket.io/dist/{index,socket}.js`, `node_modules/express-rate-limit/dist/index.cjs`
- `cincin_frontend@7e3aa7a`: `src/services/socketService.js`, `src/hooks/useMultiDeviceGame.js`, `src/pages/game/GamePlayPage.jsx`, `src/context/gameStore.js`, `src/pages/auth/AgeVerifyPage.jsx`

Sevalla (docs.sevalla.com, read 2026-12-03):
- [S1] Deployments: https://docs.sevalla.com/applications/deployments
- [S2] Processes, "How processes run" and health checks: https://docs.sevalla.com/applications/processes; also the Actix guide's shutdown section: https://docs.sevalla.com/guides/rust/actix-web
- [S3] Pipelines: https://docs.sevalla.com/pipelines/overview
- [S4] Go-live checklist: https://docs.sevalla.com/applications/go-live-checklist
- [S5] Environment variables: https://docs.sevalla.com/applications/environment-variables
- [S6] Databases overview (sizes and prices): https://docs.sevalla.com/databases/overview
- [S7] Request headers: https://docs.sevalla.com/applications/http-headers
- [S8] chi guide, "Get the visitor IP address": https://docs.sevalla.com/guides/go/chi
- Sevalla API (read-only): application `cincin_backend` settings and deployment list, 2026-12-03

Socket.IO (docs source, `socketio/socket.io-website@main`):
- [I1] Connection state recovery: `docs/categories/01-Documentation/connection-state-recovery.md` (https://socket.io/docs/v4/connection-state-recovery)
- [I2] Redis Streams adapter: `docs/categories/05-Adapters/adapter-redis-streams.md` (https://socket.io/docs/v4/redis-streams-adapter/)

express-rate-limit (docs source, `express-rate-limit/express-rate-limit@main`):
- [E1] Configuration (`windowMs` MemoryStore note, `keyGenerator`, `ipv6Subnet`): `docs/reference/configuration.mdx` (https://express-rate-limit.mintlify.app/reference/configuration)
- [E2] Troubleshooting proxy issues: `docs/guides/troubleshooting-proxy-issues.mdx`
