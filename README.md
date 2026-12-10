# Elevator Robot · Virtual Headquarters

[![CI](https://github.com/Elevator-Robot/mattermost-plugin-virtual-hq/actions/workflows/ci.yml/badge.svg)](https://github.com/Elevator-Robot/mattermost-plugin-virtual-hq/actions/workflows/ci.yml)

A real, multiplayer pixel-art office inside Mattermost. Phaser 3 + React /
TypeScript + Go. No external runtime services, databases, analytics, microphones,
or cameras. MIT licensed, including all original artwork.
Community-maintained; not an official Mattermost product or Marketplace-approved plugin.

## Independent plugin

This repository builds one separately installable plugin:
`com.elevatorrobot.virtual-hq`. It has its own Go process, webapp bundle,
namespaced APIs/events, plugin KV data, tests, and versioned archive/checksum.
It does not fork Mattermost, patch the server/webapp, or depend on the other
Elevator Robot plugins. React and authentication come from the Mattermost host.
Calls is an optional, explicit handoff—not a runtime requirement.

Install, upgrade, or disable HQ independently without restarting Mattermost or
reloading other plugins. Host credentials, production configuration, deployment
records, and live screenshots are not distributed with the public source.
See [installation and rollback](docs/OPERATIONS.md).

## Enter the workshop

Reload Mattermost after installation. On this Mattermost 11.7 server, select the
robot in the **right-hand Apps bar** (hover: **Enter Elevator Robot headquarters**).
If the Apps bar is disabled, the icon appears in the channel header instead.
You can also select **Elevator Robot · Virtual HQ** from the main menu.
The large embedded office leaves normal Mattermost functionality untouched when
closed. **Exit office** returns to the conversation you were viewing.

- WASD / arrows when the canvas is focused; click/tap empty floor to pathfind.
- Click a person, room, desk/chair or object; **E** cycles nearby interactive
  targets, including colleagues. Arrows and Enter choose wheel actions.
- Scroll / ± to zoom; middle/right drag or Space + drag to pan.
- The camera starts at 2.4× zoom and follows your character.
- **◎** resumes player follow; **Office Map** fits the whole floor.
- Manual panning pauses follow; zoom controls keep following enabled.
- Touch directional controls and accessible people/room lists are provided.
- **Return to Desk** walks home and sits. Default inactivity: five minutes.
- Leaving, hiding the tab, navigating away, or a 35-second missed heartbeat
  returns the character home. Presence is always Mattermost's own status.

See [operations](docs/OPERATIONS.md), [architecture](docs/ARCHITECTURE.md),
[security](SECURITY.md), [licenses](THIRD_PARTY_NOTICES.md), and
[validation](docs/VALIDATION.md). Development/release guidance is in
[CONTRIBUTING.md](CONTRIBUTING.md).

## Features

- Modular reception/elevator and central hallway on every new floor, with private,
  shared/open offices, meeting rooms, breakrooms, and customizable empty rooms.
- Automatic team-member onboarding/offboarding, hallway/floor growth, safe empty
  generated-room cleanup, and preserved manual rooms and workstation ownership.
- Administrator blueprint building mode, placement previews, naming, room
  replacement, hallway/floor expansion and workstation assignment.
- Whole-room grid selection, drag-and-drop, rotation and resizing; explicit office
  desk counts and content-sized footprints. See [room editing](docs/ROOM_EDITING.md).
- Automatically fitted hallway spine and visual room placement spots, one oak
  flooring style, and clean room labels without the scene-caption overlay.
- Explicit searchable [room chat links](docs/ROOM_CHAT.md); rooms start unlinked.
- In-world [furnishing and decoration](docs/FURNISHING.md): drag complete desks
  and furniture sets, add illustrated furniture, and preview room finishes.
- Persistent, automatic, unique desks for active non-bot, non-guest team members.
- Six skin tones, four hairstyles, six hair colors, three clothing styles,
  eight clothing colors, glasses, headphones, and caps.
- Directional walking, idle, sitting, authoritative collision, click-to-walk,
  remote interpolation, WebSocket updates, reconnect and stale-session handling.
- Characters stay at their desks when the office is closed. Online, away, DND,
  and offline rendering uses Mattermost statuses—not office inactivity.
- Contextual DM/profile cards, explicit Calls links, occupied seats, coffee,
  temporary waves/emoji, and six-second non-persistent office speech.
- Channel-associated rooms only reveal links to authorized channel members.
- System-admin-only eligibility, inactivity, interactions, wardrobe, room links,
  persistent desk swaps, expansion rules, and legacy JSON layout editing/export.

See [modular office architecture, migration, configuration and limits](docs/MODULAR_OFFICE.md).

## Build

Go 1.26.11+, Node 24+, npm, Python 3 with Pillow, make, tar, Chromium:

```sh
make setup
make test
make security
make dist
```

For the Go version installed on this workstation:

```sh
mise exec go@1.26.4 -- env GOTOOLCHAIN=go1.26.11 make test
mise exec go@1.26.4 -- env GOTOOLCHAIN=go1.26.11 make dist
```

The archive and SHA-256 file are in `dist/`. React comes from Mattermost; Phaser
and artwork load only on entering the office. The package contains Linux amd64
and arm64 binaries and all runtime license notices.
For artwork generation, install Pillow 13.0.0 in your Python environment. Set
`CHROMIUM_PATH` for a system browser, or run `npx playwright install chromium`.
Offline tests/builds need no live Mattermost credentials or workstation-specific
tools. GitHub Actions validates this repository independently; only version tags
publish release bundles, and no workflow deploys to a live server.

## Local visual preview

After `make setup`, `npm run assets`, and `npm run build`:

```sh
npm run preview
```

Open **http://127.0.0.1:8463**. The preview uses the real plugin frontend,
modular generation, administrator building commands, movement, and in-memory KV
with synthetic teammates. **Demo employees** selects 1, 4, 5, 20, 50, 100 or 500
employees to test automatic room/hallway/floor growth and offboarding.
**Building mode** allows normal placement/customization. **Restart office**
reloads the authority from its retained in-memory KV to test layout persistence.
Nothing connects to production Mattermost or persists after stopping the process.
Native DMs, Calls, and independent real-user sessions are not connected.
The host is test-only code, never included in the production plugin binary.
On the recorded workstation, run:
`mise exec go@1.26.4 -- env GOTOOLCHAIN=go1.26.11 npm run preview`.
The older static Node sandbox remains available as `npm run preview:legacy`.
The listener is loopback-only; set `PREVIEW_PORT` to choose another local port.
Stop it with Ctrl+C.

## Compatibility and limits

Target: Mattermost **11.7+**, single application node, web and desktop clients.
Native Mattermost mobile clients do not execute webapp plugins; mobile browsers
are supported. Modular floors default to **32 workstations and 6 hallway bays**;
the building grows additional floors without a hardcoded total employee limit.
Synthetic organizations up to **500 employees** are covered by tests, not a
certification of 500 concurrent production clients. Custom static offices migrate
as preserved legacy wings; standard offices migrate with existing desk IDs.
Guests and bots are deliberately excluded to avoid exposing a team-wide roster
to restricted guest accounts. No attendance reports, location histories,
productivity scores, recordings, or microphone/camera auto-activation.

Calls use the installed plugin's explicit channel/DM flow. They may be unavailable
under Calls test mode or channel policy; entering a conference room never starts
one. Cross-floor automatic return goes through the home floor's elevator spawn.
New offices begin on one floor and grow as needed. The accessible profile card uses Mattermost
identity; native profile editing remains in Mattermost.
