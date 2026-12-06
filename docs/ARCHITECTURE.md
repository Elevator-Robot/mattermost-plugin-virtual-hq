# Architecture and privacy boundaries

## Independent distribution

HQ is a standalone Mattermost plugin, not a server fork, monorepo module, or
extension of another custom plugin. Its stable manifest ID owns a separate Go
plugin process, webapp registration, `/plugins/com.elevatorrobot.virtual-hq`
routes, custom event prefix, and plugin-isolated KV namespace. Releases contain
their own Linux binaries, frontend, artwork, licenses, and checksum.

The only required runtime host is a supported single-node Mattermost server.
Build/test tooling does not require access to a particular organization, desktop
credential helper, AWS account, or live server. Administrative scripts are
optional operator tools and are never executed by CI or bundled as server
dependencies. Native Mattermost DMs work without any other custom plugin;
Calls entry points are optional and honor the independently installed Calls policy.

## Runtime

`server/` is a Mattermost Go plugin using the public v0.6 SDK. It uses the
Mattermost-authenticated `Mattermost-User-ID` header, not client-supplied user IDs,
to authorize every request. Only members of an enabled eligible team who can
view team members may enter. All roster values are explicitly selected public
fields. Guest/bot/deactivated accounts are excluded.

Each eligible team has its own in-memory authoritative office. The Go process
ticks at 10 Hz, normalizes directional **intents**, resolves wall/furniture
collision, and advances BFS paths. The client never submits authoritative
coordinates. Click destinations, seating, coffee, emoji, floor changes, and desk
operations are validated server-side. Movement expires after 450 ms without
input. Disconnect detection is 35 seconds; inactivity defaults to 300 seconds.

Preferences/configuration and versioned modular layouts/desk ownership are persisted. Positions and
ephemeral speech never reach KV. A mutex serializes local world/assignment
changes; configuration updates use KV compare-and-set. Modular layout and
occupant ownership commit together in one CAS record; stale edits reload the
authoritative record. See [module boundaries and migration](MODULAR_OFFICE.md).
The plugin refuses clustered activation rather than running competing authorities.

Custom Mattermost events go only to current office viewers, addressed per user
with team metadata; team membership is enforced by this plugin. Payloads are
normalized to the SDK's registered Gob types before the RPC boundary. Full
sanitized rosters are sent on membership/appearance/status changes;
ordinary movement sends only changed position fields. Unchanged ticks send
nothing. Membership-removal hooks revoke recipients immediately. Roster refreshes
every minute even without viewers for modular offices; Mattermost presence refreshes every 15 seconds.
Heartbeats do not update inactivity. No idle timing is returned to users/admins.

## Webapp

`webapp/src/index.tsx` registers supported root, main-menu, channel-header, WebSocket
and reconnect extension points against Mattermost 11.7.12's registry. The office
is a large modal workspace rather than an internal, unstable Product API.
React comes from the host. `engine.js` and sprite assets load only on entry.
The Phaser canvas runs at 30 fps, with prediction for local directional input,
server reconciliation and smooth remote interpolation. Click-to-walk is
server-side. Offscreen rendering sleeps; unmount removes keyboard/pointer/resize,
visibility and bus listeners, timers, and the game instance.

DOM controls provide all room/person actions without precise canvas clicking.
The dialog traps focus, restores it on exit, supports reduced motion, names,
touch controls, responsive layouts, keyboard navigation and zoom. Ordinary
Mattermost shortcuts are not captured outside the focused game canvas.

DMs use Mattermost's normal direct-channel API and browser history. Calls are an
explicit handoff through the installed Calls plugin's supported `join_call`
channel URL, never a custom media stack. The target channel's policy still
applies. Presence is read only and never changed by office actions.

Room-channel IDs/names are resolved separately for each viewer after checking
membership and read permission. They are never placed in shared WebSocket events.
Office speech is plain text, rendered without HTML, expires in six seconds,
and is not a Mattermost post. No external requests/telemetry exist at runtime.

## Assets

`scripts/art.py` creates a deterministic atlas of original furniture, shaded
floor/wall textures, plants, windows, and company robot; a palette-coded sheet
has 48 hair/clothing/accessory variants × four directions × six animation frames.
Clients recolor skin/hair/clothing using shaded ramps. Artwork and server-default
layout are versioned source, not external dependencies.
