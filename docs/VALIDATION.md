# Validation record

This file distinguishes automated/simulated coverage from live verification.
Final deployment observations are recorded in `dist/deployment-*.json` and the
completion report; credentials never belong in those files.

## Current results · 1.4.0 · 2026-12-10 · local only

- `npm test` passed: type checking, 23 TypeScript unit tests, 5 static-preview
  tests and 32 Chromium scenarios, including real mobile-viewport/touch finishes.
- `python3 -m unittest discover -s tests -p '*_test.py'` passed all 17 tests,
  including all 47 connected shapes for each wall finish. `npm audit --audit-level=low`
  found no vulnerabilities.
- `mise exec go@1.26.4 -- env GOTOOLCHAIN=go1.26.11 go test -race ./server/... ./internal/...`
  and the equivalent `go vet ./server/... ./internal/...` passed.
- Using `PREVIEW_ORIGIN=http://127.0.0.1:18873`, all three actual Go/browser
  smoke scripts passed: `tests/room-block-preview-smoke.mjs`,
  `tests/modular-preview-smoke.mjs`, and `tests/furnishing-preview-smoke.mjs`.
- The furnishing smoke drags actual grouped workstation sprites, previews/applies
  floor and wall finishes, drops an illustrated furniture card, nudges by keyboard,
  rejects an invalid drop, and verifies restart persistence with unchanged owners.
- Backend tests cover administrator authorization, schema-4 migration without
  rewriting recovery bytes, grouped seats/owners, room-local relocation,
  atomic storage failures, stale versions and winning-writer CAS recovery.
- Opened and reviewed `dist/furnishing-floor-preview.png`,
  `dist/furnishing-office.png` and `dist/furnishing-touch.png`. These are synthetic
  local previews, not production-browser verification.
- No live furniture or finish edits were made as part of these tests.

## Production deployment · 1.4.0 · 2026-12-10

- Installed and independently verified active 1.4.0 on Bender. Mattermost remains
  11.7.12; only HQ was reloaded, with no server/container restart.
- Archive SHA-256:
  `e130e9d0f871a742357c386da0a8d68ada33cc11f90e2c1b30ad57146c7444ea`.
  Installed/generated/served files matched the approved package.
- All five HQ KV records remained byte-identical, with schema 4/revision 59 still
  persisted and schema 5 loaded compatibly in memory. Layouts, workstation owners,
  avatars, settings, channel links and other plugins were preserved.
- Server, database and filestore health were independently confirmed OK.
- Verified root-only backups:
  `/opt/bender/backups/virtual-hq/20261210T141637Z`. The database dump decoded
  offline and all HQ recovery records matched; an actual restore was not performed.
- Evidence is retained in ignored `dist/deployment-1.4.0-*.json` files.
  No production furnishing writes or write-requiring UI tests were performed.

## Historical local results · 1.3.0 · 2026-12-07

- Passed `npm run typecheck`, `npm run test:unit` (20 tests),
  `npm run test:browser` (28 scenarios), and
  `python3 -m unittest discover -s tests -p '*_test.py'` (16 tests).
- Passed Go race tests and vet with
  `mise exec go@1.26.4 -- env GOTOOLCHAIN=go1.26.11 go test -race ./server/... ./internal/...`
  and the equivalent `go vet ./server/... ./internal/...`.
- Both real-authority smoke scripts passed using
  `PREVIEW_ORIGIN=http://127.0.0.1:18871`: `tests/room-block-preview-smoke.mjs`
  and `tests/modular-preview-smoke.mjs`. These use synthetic local data only.
- Coverage includes explicit link/unlink, membership/privacy, stale writes,
  storage failures, automatic spine growth/shrink, visual placement and
  rear-facing jacket frames. Linking never posts messages or joins channels.
- Reviewed the actual preview screenshots for oak flooring, dark unboxed room
  labels, removed caption and fitted spine, plus a before/after jacket contact sheet.
- These checks preceded the separately authorized 1.3.0 installation.
  Its live plugin version and server/database/filestore health were verified
  after installation on 2026-12-08; visual browser checks were not performed.

## Historical local results · 1.2.0 · 2026-12-06

- `npm test` covers type checking, 20 TypeScript tests, 5 static-preview tests
  and 24 Chromium scenarios, including desktop pointer movement/corner resizing
  and touch grid placement. Python artwork/deployment tests (15), race-enabled
  Go tests and `go vet` pass.
- `PREVIEW_ORIGIN=http://127.0.0.1:18764 node tests/room-block-preview-smoke.mjs`
  passed against the real local Go authority: native catalog drag/drop retains the
  selected desk count; rotation, resize and movement persist; overlap/stale edits
  are rejected; packing retains ownership and survives an in-memory KV restart.
- The existing real modular-preview smoke also passes growth to 50 employees,
  offboarding, manual placement/restart persistence, walking, coffee, room chat
  and colleague interactions. No production messages or layout changes are involved.
- Go regressions cover content-sized desk layouts on both hallway sides, supported
  footprint orientations, assigned non-prefix desk retention during shrink,
  transactional failures, and schema-2 read/migration without moving old rooms.
- Opened and reviewed `dist/room-block-editor.png`,
  `dist/room-block-packed-office.png` and `dist/room-block-touch.png`. The desktop
  editor keeps catalog and grid together; the packed floor no longer outlines
  unbuilt space as giant empty rooms. This is local visual review, not live-server
  verification.
- A one-iteration `BenchmarkReconcile500` measured approximately 32 ms and 38 MB
  on this workstation. This is synthetic building generation, not a client-load
  benchmark.
- At the time of this local validation, production was still at 1.1.0.
  Version 1.2.0 was subsequently deployed separately.

## Historical deployment · 1.1.0 · 2026-12-06

- Fixed the menu-to-tools focus race by focusing the rendered panel in a layout
  effect rather than a delayed animation-frame callback. The touch regression
  verifies Help focus, panel dismissal, and then office dismissal with Escape.
- Passed `npm run typecheck`, `npm run test:unit`, `npm run test:preview`,
  `npm run test:browser` (all 21 scenarios), Python artwork/deployment tests,
  Go tests with the race detector, `go vet`, and `npm audit --audit-level=low`.
- Built and deployed the approved 1.1.0 package after verified database/plugin-KV
  and previous archive/tree backups. Verified active version, installed hashes,
  healthy office API, retained legacy desk assignments/KV, and unchanged other
  plugins, server policies and container start times. No Mattermost restart.
- Modular rollback remains disabling HQ while retaining KV; a pre-modular binary
  downgrade requires a compatible data-restore plan.

### Post-restart verification · 2026-12-05

- Re-ran `mise exec go@1.26.4 -- env GOTOOLCHAIN=go1.26.11 make test security`:
  race-enabled Go tests, vet, 15 Python checks, 17 TypeScript tests, 5 preview
  tests and 21 Chromium scenarios all passed; no dependency vulnerabilities.
- Built the installable Linux amd64/arm64 plugin using
  `mise exec go@1.26.4 -- env GOTOOLCHAIN=go1.26.11 make dist`. Verified the
  generated archive with `sha256sum -c`; earlier release archives were not changed.
- Ran `PREVIEW_ORIGIN=http://127.0.0.1:8464 node tests/modular-preview-smoke.mjs`
  against an isolated real Go preview, leaving the user's port 8463 session alone.
  Growth, offboarding, manual placement, restart persistence, room chat, walking
  and E-key interaction passed with no browser errors. Opened the resulting
  `dist/preview-modular-live.png`, `dist/preview-room-chat.png` and the browser
  building-mode screenshot for qualitative review.
- Scanned all 60 changed/new source files with redacted Gitleaks output: no leaks.
  `git diff --check` passed. No deployment, commit or push was performed.
- Re-ran `BenchmarkReconcile500`: approximately **12.8 ms/op** and **24.9 MB/op**
  on this workstation. This measures synthetic building generation, not
  simultaneous client throughput or production network latency.

### Implementation validation

- `mise exec go@1.26.4 -- env GOTOOLCHAIN=go1.26.11 make test` passed:
  **53 ordinary top-level Go tests** with the race detector (plus their subtests;
  the explicit long-running preview-host test is skipped unless requested),
  **17 TypeScript tests**, **15 Python tests**, **5 preview tests**, and
  **21 real-Phaser Chromium scenarios**. Type checking and `go vet` passed.
- `mise exec go@1.26.4 -- env GOTOOLCHAIN=go1.26.11 make security` passed:
  npm audit and Go vulnerability scanning found no vulnerabilities.
- Modular generation/reachability covers 1, 4, 5, 20, 50, 100 and 500 occupants;
  a separate server test provisions 500 real-shaped, paginated synthetic users.
- Coverage includes all catalog orientations, shared seating/coffee, elevator
  travel, atomic persistence/restarts, simultaneous duplicate membership hooks,
  stale CAS recovery, partial roster/storage failures, custom/sparse migrations,
  protected/manual/occupied space, movement continuity and visitor-safe cleanup.
- The checked-in browser fixture is generated from the actual Go compiler;
  frontend collision is compared cell-for-cell against Go's projection.
- Browser coverage includes E-key colleague actions/typing safety and blueprint
  placement/revision commands. The new modular screenshot
  `dist/office-modular-building.png` was opened and visually reviewed. An initial
  collision-only-void rendering defect was fixed before the final review.
- Local `BenchmarkReconcile500` measured approximately **19.4 ms** for generating
  a synthetic 500-person building on this workstation; this is not a production
  concurrency or network latency benchmark.
- At initial implementation validation, v1.1.0 was **not yet deployed** and
  production v1.0.6 was verified separately. Deployment verification is recorded
  above; no 500-client load test is claimed.
  See [modular-office limits and migration](MODULAR_OFFICE.md).
- The normal local preview now uses the real plugin and modular generator with
  synthetic membership and in-memory KV. `node tests/modular-preview-smoke.mjs`
  passed actual-browser/backend checks for 50-person growth, offboarding, building
  placement, restart persistence, authoritative walking and E-key colleague
  interaction, with no browser errors. This is separate from mocked transport
  tests. The local preview screenshot was opened for visual review.
- This integration exposed two issues missed by the initial isolated tests:
  over-protected empty hallway tails and cramped occupied workspaces. Hallway
  protection now retains only occupied routes; schema 2 uses 14×10 rooms with
  wider desk aisles. Fully occupied shared/open rooms on both sides have explicit
  route-to-elevator regressions.
- Seated characters now have directional bent-leg poses, chair-aligned offsets,
  hidden ground shadows and a foreground backrest. Artwork/unit/browser tests
  verify the seated frame and foreground draw order; `dist/office-seated.png`
  was opened for visual review.
- Character customization, people, map and building mode remain in **Office menu**
  and open in a separate tools window. The right panel now always shows current
  room chat, following physical location rather than selected objects. Browser
  checks cover channel switching, explicit sends, clearing old transcripts/drafts,
  keyboard menu navigation, focus recovery and touch layout. Native channel
  permissions and CSRF headers are used; no automatic membership or channel creation.
- North-facing chairs now have tall, near-side foreground backrests covering
  seated characters' backs. The updated seated screenshot and
  `dist/preview-room-chat.png` were opened for visual review. The real local-preview
  smoke also exercised synthetic room chat; no production message was sent.
- Purpose-sized rooms now fit inside stable bay envelopes: private/empty 8×7,
  shared 10×10, meeting/break 10×8, open workspace 14×10. Compiler regressions
  cover both sides and mirrored furnishings, occupied-desk escape routes and
  collision-blocked unused margins. The hallway uses oak and a carpet runner.
  The updated real-preview smoke passed and its screenshot was visually reviewed.
- Furniture collision now uses shared, artwork-aligned ground footprints instead
  of oversized logical placement rectangles. Go and TypeScript share
  `internal/geometry/furniture.json`; Python verifies profiles against the atlas.
  Round-foot and swept-route regressions cover corner clearance and shallow
  obstacles. Architecture and player separation remain solid. The real-preview
  smoke reached previously blocked empty floor above the coffee cabinet.
- Modular camera bounds now trim unused left/right bay envelopes per floor.
  Unbuilt space and viewport overflow use continuous wall material; unused
  corridor connections have visible closing walls instead of dark drop-offs.
  Regression coverage fits, pans and resizes desktop, ultrawide and mobile views.
  `dist/office-closed-exterior.png` was opened for visual review.
- Chair bases now have short lifts and separate caster wheels rather than long
  horizontal bars. Occupied north-facing chairs use base → character → backrest,
  without the duplicate assembled chair behind the character. Small seated-arrival
  interpolation residuals settle on the exact seat. Artwork and browser checks
  verify composition/draw order and standing/walking occlusion.
  The updated `dist/office-seated.png` was opened for visual review.
- Follow-up seating review found that correct draw order alone still left the
  upper torso above the backrest. North-facing seated sprites now sit six pixels
  deeper in the chair. A rendered-pixel assertion checks that the actual upper
  back is covered by chair pixels, in addition to draw-order checks. The new
  screenshot was visually reviewed; `npm test` passed all 21 browser scenarios.
- Empty north-facing chairs now retain separate bases and backrests too. The
  backrest sorts at its fixed near-side floor position, not only above a seated
  occupant. Browser draw-order/pixel checks verify walkers behind it are covered,
  while walkers in front draw above it. Both standing/foreground screenshots
  were opened for visual review; all 21 browser scenarios passed.

## Historical results · 2026-12-03

- Passed: **22 Go tests** with the race detector; `go vet`.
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

## 1.0.6 compact office

- Starter geometry is 28×24 tiles (68% less floor area) with four desks, burgundy
  woven carpet, wine-red rugs, and a workstation runner.
- Server tests cover routes to all desks/shared interactions, exact growth to
  membership count, legacy identifier/position persistence across restart,
  preservation of administrator layouts, and safe handling of migration-write
  failure.
- Preview and browser fixtures share the actual starter geometry. Browser
  assertions check four desks, the reduced footprint, and rendered burgundy
  carpet pixels, alongside existing movement, furniture and camera regressions.
- This version is a local preview until separately deployed and live-verified.
  Earlier release artifacts and the production installation are preserved.
- Connected wall artwork has 47 topology-aware variants, with unit/image tests
  for continuous runs, matching corners, deduplicated joins and clear doorways.
- Three screenshot-based iterations replaced striped walls, redundant inter-room
  passages and the outer circulation ring with shared partitions. Actual
  overview, wall close-up, workspace and mobile images in
  `dist/visual-review/walls-pass-3/` were opened and qualitatively reviewed.
- Camera bounds take priority over player centering near walls. Minimum zoom uses
  the larger viewport/map ratio, so differing aspect ratios crop the map rather
  than expose exterior space. Browser regressions exercise corner movement,
  repeated button/wheel zoom-out, panning and resizing on desktop and touch.
- Removed sidebar/reception copy is absent from current source and tests, with
  unused banner/card CSS removed. Earlier archives/history remain unchanged.
- Clicking the current character opens its action wheel directly. The separate
  self-selection button is removed; desktop-click and touch-tap regressions cover
  direct selection, reactions and restored movement focus.
- Map target clicks choose reachable adjacent tiles and defer the target panel
  until authoritative and rendered arrival. Movement keys, another map click,
  or another action cancel the pending interaction; invalid or changed targets
  do not open remotely. Unit/browser tests cover adjacency, blocked destinations,
  deferred opening and manual cancellation. An actual localhost demo click
  walked from the desks to coffee before opening its panel, with no JS errors;
  `dist/visual-review/walk-before-panel.png` was opened and reviewed.
- Hover previews identify all clickable map target types before walking. A real
  Phaser browser regression covers furniture, room signs, desks and characters,
  verifies hover emits no action or panel opening, and checks tooltip bounds,
  pointer-exit cleanup and teardown.
- Context actions now live in an on-map radial wheel rather than a sidebar
  panel. The click's viewport position is retained through the approach, then
  clamped within the map. Profile/room information, people, customization and
  administration remain available separately. Reactions use an emoji submenu;
  opening either menu sends no reaction/call/action automatically.
- Desktop and actual touch-input browser regressions exercise submenu/back,
  reaction dispatch, keyboard focus/arrows, Escape/outside dismissal, resize
  clamping and no click-through into Phaser. Desktop/mobile wheel and emoji
  screenshots were opened and qualitatively reviewed in `dist/office-wheel-*`.
- Same-floor collision uses a 0.56-tile feet-level separation and swept movement
  tests, including final waypoint snaps. Standing, seated and offline avatars
  block movement; different floors do not. Routes account for players and replan
  or wait when a new obstruction appears. Legacy overlaps allow moving apart.
  Server tests cover manual movement, head-on motion, waypoint tunneling,
  rerouting, occupied goals and safe floor-arrival positions. Matching client
  unit tests and an actual preview simulation test cover the same behavior.
- Rounded message/emoji bubbles retain six-second expiration and constant screen
  size, with a border, subtle shadow and character-directed tail. Actual renderer
  screenshots `dist/office-bubble-speech.png` and `dist/office-bubble-reaction.png`
  were opened and reviewed; the browser test verifies text reaches the renderer.
- Keyboard-only coverage verifies C/F1 self selection, entering Customize through
  the wheel, M/O toggles, Enter chat focus, typing guards, Escape to movement and
  continued arrow-key input. Bindings follow WoW's character/map/social/chat
  conventions; existing WASD/arrow movement and E interaction remain unchanged.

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
