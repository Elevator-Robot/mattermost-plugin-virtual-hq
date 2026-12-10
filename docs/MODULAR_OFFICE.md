# Modular office and room blocks · 1.4.0

## What changes

Every new floor has a reception at the **end** of a straight central hallway.
The elevator and arrival point align on every modular floor. Meeting and break
facilities flank the first hallway bay; personal/shared/open workspaces grow
along either side. No building-wide employee ceiling is configured.

Eligible active human Mattermost team membership is authoritative. Joining
provisions a character and desk; a missing desk grows an office, hallway, then
another floor. Leaving/deactivation releases ownership. Offline presence and
office disconnection **never** release a desk.

Membership hooks reconcile immediately. A complete paginated roster is also
reconciled every minute, even with no office viewers. Failed or partial roster
fetches make no provisioning changes. Duplicate hooks are no-ops; a process
mutex serializes simultaneous hooks/admin requests.

Empty generated offices and unused hallway tails/upper floors are reclaimed.
Assigned desks, manually placed/renamed rooms, shared facilities, and floors
containing active visitors are preserved. Existing employees are not packed into
different rooms simply to compact the building.

## Building mode

Rooms are whole, grid-snapped blocks. New and edited offices accept **1–24 desks**
and derive a minimum footprint from their contents and walking clearance. The
private/shared/open catalog entries are starting presets, not fixed desk counts.
Meeting rooms, breakrooms and empty rooms have purpose-sized content layouts.
Administrators can enlarge a footprint, rotate it in quarter turns, or fit it back
to its contents. Furniture reflows upright at its original sprite scale: this is
architectural footprint rotation, not rotation/stretching of individual sprites.

Rooms must connect directly to a hallway side, fit its length and floor capacity,
and not overlap other room interiors. They may share an outer wall. New automatic
growth uses actual free room footprints rather than fixed-height bay placeholders.
Existing saved rooms do not move on upgrade. **Pack rooms without gaps** explicitly
compacts each side while preserving room/channel identities and workstation IDs.
Unbuilt space stays solid, but is no longer outlined as an enormous empty room.

Furniture collision follows the visible floor footprint, not transparent sprite
padding or the entire placement rectangle. The server and browser share pixel
profiles in `internal/geometry/furniture.json`, scaled and bottom-anchored like
the renderer. Tall foliage and lampshades can overlap characters standing behind
their bases; pots, cabinets, tables, desks and architecture remain solid. Paths
check swept foot clearance so thin footprints cannot be crossed between grid nodes.

System administrators can select **Office menu → Building mode**:

1. Choose a blueprint floor, catalog room and (for offices) desk count.
2. Drag the room onto an unoccupied grid square along the hallway. Green means it
   fits; a striped red footprint explains why placement is blocked. Drop to save,
   or click/tap a square and select **Place room**.
3. Select an existing room to drag it as one block. Drag its outer corner to resize;
   use **Rotate room**, width/length fields or **Fit to contents** for precise edits.
4. With the grid focused, **R** rotates, arrows move a pending block, **Enter**
   applies, and **Escape** cancels. Form fields never trigger editor shortcuts.
5. Required meeting/break facilities can move and resize, but cannot be removed or
   replaced. Reception/elevator remain fixed. Removing occupied offices is refused;
   shrinking may remove only unassigned desks.

The same interface adds/renames floors, assigns/swaps employee workstations,
mirrors room furniture, and edits automatic expansion rules. The hallway spine
grows and shrinks automatically to the furthest room, with no manual extension.
Visual room cards and highlighted placement spots preview rooms and spine growth.
The reception/elevator and initial shared facilities cannot be removed.
Buttons/inputs are keyboard accessible; building mode does not capture typing.
Stale edits are rejected and the latest snapshot is loaded rather than overwriting
another administrator's or automatic expansion's work.

Footprints are bounded to 7–14 tiles across the hallway and 7–35 along it. A tall
office may not fit when turned across the hallway; it stays a red, unsaved preview.
Edits return affected characters safely to their assigned desks and stop stale
movement paths. Building mode edits whole architectural blocks; furniture groups
and materials use the in-world [furnishing studio](FURNISHING.md).
See [room editing guide](ROOM_EDITING.md).

**E** opens the nearby interaction wheel for people, rooms, desks, chairs and
interactive objects. Press **E** repeatedly to cycle nearby targets; arrows and
Enter choose actions. Your own character is last in the cycle so it cannot
hide a colleague. **C/F1** still opens your own wheel. E is ignored while typing.

## Configuration

Each persisted building owns:

| Option | Default | Supported values |
| --- | --- | --- |
| `floor_capacity` | 32 | 1–128 workstations; at least the selected automatic room's capacity |
| `hallway_bays` | 6 | 2–12 bays, including the shared-facility bay |
| `office_type` | `shared` | `individual` (1 desk), `shared` (4), `open` (6) |

Capacity must fit within `(hallway_bays - 1) × 2 × automatic room capacity`.
The actual floor may fill before the workstation ceiling if manual facilities
consume connection points or a final complete room would exceed capacity; growth
then starts another floor. Lowering limits cannot invalidate existing rooms.
Global office settings' optional `building` object supplies defaults for newly
migrated teams; existing buildings use **Save expansion rules** in building mode.
The normal enabled/eligible-team/inactivity/wardrobe/channel settings remain.

## Persistence and migration

`building/<team_id>` contains a versioned `buildingRecord`: schema/revision,
policy, floors, foundation modules/connections, room instances/orientations,
manual/protected flags, monotonic identifiers, occupant kinds, and assignments.
Custom legacy geometry is included in that same record when needed.
An atomic Mattermost KV compare-and-set commits layout and ownership together.
Storage failures leave the current live state unchanged; CAS conflicts reload
the winning record and reject the stale edit. Periodic reconciliation retries
failed provisioning.

Schema 3 added explicit grid footprints, content-sized desk counts (the saved desk
IDs are authoritative), rotation and stable room/channel IDs. Schema 4 derives
each floor's exact `hall_end` from its rooms. Schema-2/3 records load without
repositioning rooms or rewriting the original record just to read it; excess
hallway tails are trimmed. Schema 5 adds room-local grouped furniture and finishes.
The next edit or provisioning change persists schema 5.
Do not run an older binary against edited schema-5 records; disable HQ while
retaining KV if rollback is needed.

On first use after upgrade:

- Standard automatic layouts become modular buildings. Employee desk IDs,
  avatars, global configuration and room/channel links are retained. Characters
  arrive at the new desks once; old transient coordinates are not migration data.
- Reception/conference/break/engineering/project channel identifiers are retained
  for the corresponding first-floor areas, where those rooms exist.
- Administrator-saved static layouts are kept as an unchanged **legacy wing**,
  including workstation coordinates and outer collision bounds. New capacity
  grows on modular floors. A legacy wing keeps its original elevator placement;
  all newly generated floors use the aligned modular foundation.
- Old `layout/`, `desks/`, `avatar/` and `settings/v1` keys are not deleted or
  rewritten by building migration. They are recovery inputs, not a second
  authoritative source after migration.

Back up Mattermost's database/plugin KV before upgrading. Do not edit KV manually
or uninstall the plugin to migrate. Rollback is **disable HQ and retain KV**.
Returning to a pre-modular binary after new assignments have been made requires
a deliberate restore of a compatible backup, not simply ignoring the new record.
Future catalog changes that affect geometry must bump/migrate the building schema
rather than silently reinterpret saved tiles.

## Module boundaries

- `internal/building/`: deterministic, provider-neutral catalog, room graph,
  foundation, occupants, expansion/pruning and structural validation. No
  Mattermost, UI, network or storage imports.
- `server/building.go`: Mattermost KV/administrator adapter and compatibility
  compiler into the existing room/furniture/collision format.
- `server/main.go`, `events.go`, `world.go`: membership adapter, authoritative
  characters/movement, supported hooks, reconciliation and scoped events.
- `webapp/src/world.ts`, `avatar.ts`: host-independent movement geometry,
  interaction targets and character drawing.
- `engine.ts`: existing Phaser renderer. Asset URLs are injected by the host;
  it no longer imports Mattermost transport or global plugin state.
- `building-model.ts` / `building.tsx`: placement hints and blueprint UI.
  Mattermost transport/credentials remain in `api.ts` and host UI integration.

Human and future agent occupants have an explicit `kind`; the core requires
unique provider IDs (future agents should use an `agent:` namespace). Reconciliation
preserves explicit agent records without requiring Mattermost accounts. Agent
provisioning, visual characters, activity and communications are not implemented.
No standalone application migration or new runtime framework is included.

## Extending rooms

Add a definition to `internal/building/catalog.go`, retaining the common 14×10
side-room footprint (adjacent bays share a wall). Define desks, original bundled
furniture sprites, material, supported orientation and behavior. Registry metadata
includes doorway sockets, collision boundaries, walkable interior and asset names.
The generator does not branch on new room names.

Rotations currently support `0°`; attachment to either side and optional furniture
mirroring supply the supported orientations. Variable-footprint/90° rooms and
free-form exterior building are not supported in this release.

## Validation and limits

Tests cover representative 1, 4, 5, 20, 50, 100 and 500 occupants, all catalog
rooms on both sides/mirrored, real paginated 500-person provisioning, elevator
travel, partial roster failures, storage failure, concurrent duplicate hooks,
CAS recovery, restart persistence, sparse-ID migration, custom-wing preservation,
occupied/manual-room protection and safe floor reclamation.
The browser fixture is generated by Go and checked against the compiler; client
collision is compared cell-for-cell with Go. Chromium tests exercise actual
Phaser rendering, blueprint placement/revisions, E-key colleague actions, typing
safety and existing messaging/character/navigation functionality.

Only the current floor's environment/characters are rendered. Normal movement
uses existing compact deltas; layout changes trigger versioned snapshot reloads.
The single-node server restriction remains. The 500-person tests use synthetic
data: they do **not** certify 500 simultaneously moving production clients,
clustered servers or real multi-user network conditions. No production rollout
is part of this branch's implementation.

## Build and install

For interactive local testing, run `npm run preview` and open
`http://127.0.0.1:8463`. The test-only host runs the actual plugin against synthetic
membership and in-memory KV. Use **Demo employees** to exercise growth/offboarding,
**Office menu → Building mode** to customize, and **Restart office** to verify a KV reload.

The right-hand panel always represents the room your character occupies. It
shows the latest 50 posts from that room's linked Mattermost channel, refreshes
every five seconds while visible, and supports explicitly sending a channel
message. Normal channel permissions apply; entering a room never joins a channel.
Hallways and rooms without an accessible mapping show an explanatory empty state.
Changing rooms clears the old transcript and unsent composer rather than sending
a draft to a different channel. Messages in this panel are stored in Mattermost.

Character customization, people, the map, settings, and help are available from
**Office menu** in a separate tools window; closing tools leaves room chat visible.
Press **Enter** on the office canvas for the separate six-second speech composer.
Local-preview room chat is synthetic and retained only in the preview process.
No production credentials, APIs, or persistent database are used.

```sh
make setup
npm run assets
npm run build
make test
make security
make dist
```

On a workstation using the repository's recorded mise Go installation, prefix
Go/make commands with:
`mise exec go@1.26.4 -- env GOTOOLCHAIN=go1.26.11`.

Install `dist/com.elevatorrobot.virtual-hq-1.1.0.tar.gz` using
[the operations guide](OPERATIONS.md). Verify its `.sha256`, back up the old
archive/tree and plugin KV, disable only HQ, replace only HQ and re-enable it.
Do not change upload/signature policies or restart Mattermost. Reload clients.
AWS-host rollout still requires explicit authorization for that separate operation.
