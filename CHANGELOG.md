# Changelog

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
