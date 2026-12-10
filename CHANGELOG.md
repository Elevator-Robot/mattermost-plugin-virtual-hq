# Changelog

## 1.4.0

- Add an in-world furnishing studio with direct whole-group drag/drop, live
  placement outlines, keyboard nudging, touch controls and cancellation.
- Move desks with their desktop items and chair, and meeting tables with chairs,
  while retaining workstation identifiers, owners and seated-player safety.
- Add an illustrated furniture catalog and per-room textured floor/wall swatches
  with explicit preview/apply, including independent shared-wall faces.
- Persist room-local furniture and finishes in schema 5; preserve older geometry
  on read and reject overlaps, blocked doors/seats, stale edits and failed writes.

## 1.3.0

- Add searchable, explicit room-to-channel linking from room chat, room info,
  building mode and Office menu; unlink without changing channel messages.
- Start production and preview rooms disconnected; never create automatic links.
  Preserve existing explicitly saved associations and enforce membership/privacy.
- Grow and shrink the hallway spine to the furthest room automatically, with
  visual placement spots, room thumbnails and a preview of spine growth.
- Remove manual hallway extension and the Workshop / 01 scene caption.
- Use oak flooring everywhere, without red runners or decorative rugs, and show
  room names as dark text without background boxes.
- Fix all rear-facing open-jacket animation frames to show solid jacket backs.
- Read schema-2/3 layouts without moving rooms; trim excess spine and persist
  updated architecture as schema 4 on the next edit.

## 1.2.0

- Edit whole rooms as grid-snapped blocks with pointer/touch movement, catalog
  drag-and-drop, quarter-turn footprint rotation, corner resizing and keyboard controls.
- Choose 1–24 desks per office; reflow contents at original sprite scale and
  reject footprints without enough furniture or walking clearance.
- Preview selected, valid, overlapping and required rooms distinctly; independently
  validate geometry, ownership, floor limits and revisions on the server.
- Grow new offices using real room footprints; explicitly pack existing floors
  without bay gaps while retaining workstation IDs and room/channel identities.
- Preserve schema-2 layouts until edited and persist new block edits as schema 3.
- Keep unbuilt space solid without outlining it as fake, oversized empty rooms.

## 1.1.0

- Generate modular multi-floor offices around aligned reception/elevator and
  hallway foundations, using the existing renderer, movement and original art.
- Add private/shared/open workspaces, meeting/break/empty rooms, and a catalog
  contract for connections, walkability, collision and supported orientations.
- Provision/release workstations from team membership; reconcile missed events,
  grow capacity automatically, and prune only safe generated space.
- Persist layout/ownership together with schema/revision and KV compare-and-set;
  preserve manual rooms, desk IDs, character preferences and custom legacy wings.
- Add administrator blueprint building mode with placement previews, room/floor
  naming, assignment/swaps, mirroring, replacement and expansion controls.
- Make E cycle all nearby clickable map targets, including colleagues, without
  capturing chat typing; retain the action wheel's keyboard navigation.
- Simplify the footer connection status and remove the default attendance tagline.
- Remove the title/header and LIVE badge; retain Exit office in the controls bar.
- Separate host-independent generation/occupants and injected-asset rendering
  from Mattermost adapters; reserve typed non-human occupant identities.
- Cover organizations up to 500 occupants, all room orientations, migration,
  persistence/concurrency failures, collision parity and browser regressions.
- Focus tools immediately after opening them from the office menu so Escape
  reliably closes Help and returns keyboard control on touch layouts.

## 1.0.6

- Reduce the starter office footprint by 68%, from 52×40 to 28×24 tiles.
- Start with four personal desks and grow only when actual membership needs it.
- Add burgundy woven carpeting, wine-red rugs, and a workstation runner.
- Bring the meeting space, reception, lounge and project nook closer together.
- Preserve room/channel identifiers, personal desk ownership, and custom layouts.
- Fit rugs, elevator doors and reception signage to the smaller layout.
- Join wall runs and corners continuously, using shared room/perimeter partitions.
- Keep camera zoom and panning within the office boundary on desktop and touch.
- Simplify the people sidebar and reception signage; remove unused banner styles.
- Open your action wheel by clicking your character, without a separate button.
- Walk to reachable adjacent tiles before opening clicked map targets' panels.
- Preview every clickable map target immediately on hover, without moving.
- Replace contextual side-panel actions and the emoji bar with an on-map radial
  wheel, opened at the clicked spot after arrival, with an emoji submenu.
- Add same-floor player collision to authoritative movement, prediction and the
  preview, with occupied-destination checks and routes around other players.
- Restyle temporary messages and emojis as rounded speech bubbles with tails.
- Add C/F1 for your character wheel, M for the map, O for people and Enter for
  messages, without stealing input while typing.

## 1.0.5

- Make two additional zoom steps the default: 2.4×, with player follow preserved.
- Retain the earlier 1.0.4 archive unchanged; deploy this version instead.

## 1.0.4

- Rename the office header to The Office.
- Start zoomed in and keep the camera centered on the local player's movement.
- Keep overview and manual panning available; centering resumes player follow.
- Retain the selected zoom while following, including after viewport resizing
  and floor/layout changes; reduced motion introduces no extra camera animation.
- Keep floor coverage synchronized with the camera in the same frame.

## 1.0.3

- Extend oak flooring through corridors and all visible camera margins.
- Update the original artwork with woven rugs, linen curtains, dusk windows,
  task lamps, wall sconces, softer upholstery, and static amber light pools.
- Remove visible desk numbers from the office, people list, and profile cards.
  Persistent assignments and administrator desk identifiers are unchanged.
- Keep the atmosphere entirely visual; no new mood labels or promotional copy.

## 1.0.2

- Keep personal desk seating independent between users, while retaining
  exclusive reservations for shared couch/conference seats.
- Give the robot launcher an accessible name in Mattermost's legacy Apps bar.
- Add a two-user regression for simultaneous seating at different home desks.

## 1.0.1

- Normalize WebSocket data to Mattermost's Gob-registered maps, arrays, and
  scalars. This prevents a roster broadcast from breaking the plugin API
  connection and causing misleading identity/permission failures.
- Move authenticated game assets from Mattermost's reserved `/public` route to
  `/game-assets/`; retain the fixed allowlist and nosniff responses.
- Version lazy engine loading and use stable avatar texture keys across REST
  and generic WebSocket object ordering.
- Add a real plugin-subprocess RPC regression that joins, publishes a roster and
  movement, then verifies administrator access still works.

## 1.0.0

- Initial office, character, multiplayer, Mattermost integration, administration,
  original artwork, persistence, packaging and test suites.
