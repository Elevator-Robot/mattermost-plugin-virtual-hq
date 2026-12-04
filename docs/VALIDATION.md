# Validation record

This file distinguishes automated/simulated coverage from live verification.
Final deployment observations are recorded in `dist/deployment-*.json` and the
completion report; credentials never belong in those files.

## Current results · 2026-12-03

- Passed: **18 Go tests** with the race detector; `go vet`.
- Passed: **2 TypeScript unit tests**, **8 Python deployment/transport tests**,
  **3 local-preview transport tests**, and **9 Chromium integration scenarios**
  using the real Phaser renderer.
- Passed: TypeScript checking, manifest compatibility and source checks.
- Passed: `npm audit --audit-level=low` and
  `go run golang.org/x/vuln/cmd/govulncheck@v1.10.0 ./server/...`:
  **no vulnerabilities found** after patching the transitive dependencies.
- Visually reviewed: `dist/office-desktop.png`, `dist/office-mobile.png`,
  the office atlas, and the furniture/elevator browser scenario.
- Built: Linux amd64/arm64 bundle with locally retained dependency licenses.
- Initial REST installation was correctly blocked by Mattermost's host-only
  upload policy. Authorized host installation subsequently activated v1.0.0
  without changing uploads/signatures, existing plugins, or restarting Mattermost.
- Live checks then found a Gob serialization failure and a reserved asset route.
  Both are corrected in v1.0.1. A **real plugin subprocess** now exercises the
  SDK's Gob/RPC boundary through join, roster broadcast, movement, and subsequent
  identity/administrator requests. A separate test checks asset routing.
- v1.0.1 live API and embedded browser smoke both passed, including real
  WebSocket movement and native DM navigation. All local assets returned 200 and
  no HQ API errors or JavaScript exceptions were observed.
- A further two-user desk-seating regression reproduced an independent-home-seat
  lease bug; v1.0.2 corrects it without relaxing shared-seat occupancy checks.
- v1.0.2 live API and embedded Chromium checks passed, including an explicit
  client-engine version check, real movement events, character save, protected
  administration, native DM navigation, local artwork loading, and visual review.
  Server/database/filestore stayed healthy; seven existing active plugins and
  upload/signature policies were unchanged.
- A clean staged-source checkout passed `make setup`, `make dist`, and
  `make test` without production credentials or workstation-specific tooling.
- Host-specific live observations remain in the operator's ignored
  `docs/DEPLOYMENT.md` and `dist/`, not in public Git history or release archives.

## Automated

- `go test -race -cover ./server/...`: layout reachability/expansion, collision,
  speed normalization, automatic pathfinding/desk return, disconnect handling,
  persistence, identity, guest/bot/unauthenticated denial, CSRF, rate limits,
  strict JSON, admin protection, private channel redaction, settings conflicts,
  ephemeral speech, proximity and multi-user WebSocket recipient scoping/deltas.
- A real SDK plugin subprocess verifies the RPC channel remains usable after
  full roster and movement-delta publication; custom structs never cross an
  unregistered interface boundary.
- `go vet ./server/...`.
- `python3 -m unittest discover -s tests -p '*_test.py'`.
- `npm run typecheck`.
- `npm run test:unit`: frontend/server collision conventions and directions.
- `npm run test:browser`: real Phaser canvas/asset rendering in Chromium with
  simulated Mattermost transport; controls, movement intents, customization,
  temporary speech, remote state, direct navigation, admin settings, cleanup,
  responsive sizing, focus/escape, and reconnect.
- Furniture/elevator coverage clicks actual pixel-sprite hit targets, verifies
  coffee/seating intents, and compares rendered pixels during door animation.
- The visual-update regression checks textured flooring at all four viewport
  corners after zooming/resizing, absence of canvas desk numbers, number-free
  people/profile/desk cards, and preserved desk click targets.
- `npm audit --audit-level=low`; runtime and build dependencies are lockfile pinned.
- Go vulnerability scan and package/license inspection before deployment.

## 1.0.3 visual update

- Original artwork adds wall/task lamps, patterned textiles, linen curtains,
  upholstered seating, dusk windows, and static light pools.
- Oak flooring covers the full map and visible camera margins; presentation
  does not change saved layouts, collision, assignments, or room associations.
- Desk identifiers remain internal/admin-only. No mood labels or descriptions
  were added to the UI.
- Reviewed the actual local Phaser desktop and responsive-browser screenshots
  in `dist/office-atmosphere.png` and `dist/office-mobile.png`.
- The plugin-only v1.0.3 deployment verified 21 extracted files and all generated
  client files, with unchanged original plugin processes, data and policies.
  Final live API and embedded Chromium checks passed: client engine v1.0.3,
  textured floor coverage at all viewport corners, number-free people UI, actual
  movement events, customization, protected administration, native DM navigation,
  and no HQ API errors or JavaScript exceptions. The actual live screenshot was
  reviewed. Health and original plugin/policy comparisons passed; the previous
  installed archive is preserved unchanged.
- The standalone localhost preview uses synthetic data only. Actual Chromium
  smoke verified rendering, movement updates, appearance saving, desk return,
  and zero external network requests; `dist/office-local-preview.png` was reviewed.
- Preview transport tests verify loopback binding, demo-only identity, same-origin
  request enforcement, DNS-rebinding protection, disconnected native DMs, invalid
  input rejection, and in-memory appearance/home-seat behavior.

## 1.0.4 camera update

- Default view is 2× zoom with the local player's rendered position centered
  every frame. Camera movement adds no lag, idle bobbing, or extra animation.
- Two renderer-level Chromium regressions cover desktop and responsive/reduced
  motion: predicted input, incoming movement, layout rebuild, retained zoom,
  overview, manual pan, follow resumption, and viewport resizing.
- The actual localhost demo was also verified with movement from its in-memory
  simulation. Desktop/mobile screenshots were visually reviewed.
- All 40 tests, type checking, `go vet`, and dependency scans passed.
- The header is The Office, with a browser regression for the displayed title.
- These build-time checks cover the local preview. Host-specific deployment and
  final live results are recorded separately in ignored `docs/DEPLOYMENT.md`;
  previously installed release archives are preserved unchanged.

## 1.0.5 camera refinement

- The requested two additional zoom steps change the default from 2× to 2.4×.
  Overview, manual pan, resumed follow, and zoom controls are unchanged.
- Camera regressions expect 2.4× on entry and 2.6× after one zoom-in step,
  including desktop and responsive/reduced-motion coverage.
- The earlier 1.0.4 archive is retained unchanged, not overwritten.

## Live checks and honest boundaries

Live tests are opt-in and never run in CI. The API smoke accepts `--team` and
the explicit stdin/session-adapter authentication described in OPERATIONS.md.
It assumes the unmodified starter layout and temporarily changes/restores only
the authenticated user's appearance.

`tests/live-smoke.mjs` and `tests/live-inspect.mjs` accept authentication JSON
only over stdin with `url`, `token`, optional `csrf`, `userID`, `teamName`, and
`channelName`. The smoke also accepts optional `inactivityMinutes` (default 5)
and `dmUsername`; without an explicit DM target it only exits the office.
Native DM navigation may create a direct channel, but never sends a message.
Use these only on servers and identities for which you have explicit consent.

Verify the active bundle version, roster, unique assignments, and snapshots.
Ensure anonymous access is denied and writes are protected. Check presence,
real movement events, departure return, rendering, and customization.
Recheck server health and the previously installed plugins afterward.

Multi-user server behavior is exercised with two independent authenticated test
identities in the in-memory API integration suite. Do not impersonate existing
employees or create production users merely to produce a live two-human demo.
A real simultaneous session with two company members and an actual media call
must be marked unverified unless performed with their consent.
