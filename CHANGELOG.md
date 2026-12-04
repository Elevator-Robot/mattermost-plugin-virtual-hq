# Changelog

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
