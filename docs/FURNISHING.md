# Furnish & decorate · 1.4.0

Select **Furnish office** in the toolbar (or **Office menu → Furnish & decorate**).
The studio floats over the actual office. Shared editing is administrator-only,
matching Building mode; other members continue using the office normally.

## Move complete furniture

- Grab furniture directly in the office and drag it to another clear space.
  The outline previews the **whole group**; a red outline cannot be saved.
- A desk includes its monitor, keyboard, mug, lamp and chair. Desktop details
  are part of the desk artwork and cannot accidentally be left behind.
- A meeting table and its meeting chairs move as a single set.
- Sofas, coffee stations, plants and other movable furniture can move between
  rooms on the same floor. Walls, elevators, windows and the robot stay fixed.
- Drop a valid group to save. To position precisely, select it, use arrow keys
  or the nudge buttons, then **Place furniture** / **Enter**.
- **Escape** or **Cancel preview** discards a pending placement. Release outside
  the canvas or cancel a touch gesture to discard that drag.
- The expandable selection strip provides a keyboard/touch alternative to
  clicking the furniture. It shows desk owners without changing assignments.

Furniture snaps to half-tile positions; complete desks snap to whole tiles.
Space/right/middle drag pans the camera; scroll and camera buttons zoom.
Character movement and normal click-to-walk are suppressed in furnishing mode.

## Add furniture visually

Choose **Add furniture**. Drag an illustrated card into the office, or tap a card
then tap the desired space and select **Place furniture**. The initial catalog
includes plants, lamps, sofas, coffee stations/tables, bookcases, whiteboards and
chairs. **Remove added furniture** removes only an explicitly added item.
Original furniture and owned workstations cannot be deleted through this tool.

## Room finishes

Choose **Floors** or **Walls**, select a textured swatch, then click/tap a room.
The actual room previews that material before anything is persisted.
**Apply finish** saves only that room's selected finish; **Cancel preview**
restores its saved appearance. Shared walls show each room's own facing half.

- Floors: oak planks, ivory tile, sage stone, linen carpet.
- Walls: sage plaster, cream plaster, terracotta brick, blue stone.

Existing rooms retain oak floors and sage walls until explicitly changed.
All materials are original bundled artwork; no external images are fetched.

## Safety and persistence

Every operation is administrator-authorized and revision/CAS checked. Conflicts
clear the preview and reload authoritative state; writes are never replayed
automatically. Errors are shown in the studio.

The server checks complete-group bounds/overlaps, fixed architecture, doorways,
collision, and reachability of desks and seats before changing anything.
A green client preview is preliminary; the server may reject an inaccessible
placement. Failed saves never partially move a desk or consume item identifiers.
Seated characters are returned safely when their furniture is moved.

Stable workstation IDs and ownership never change when a desk moves. Room-local
placements follow their destination room when it moves. Decorated rooms/floors
become user-managed so membership reconciliation cannot discard the design.
Resizes/removals that would strand customized furniture are rejected, not reset.

Schema 5 adds `design` to the existing atomic `building/<team_id>` record:
per-room finishes, grouped placements, added furniture and monotonic item IDs.
Schema-2/3/4 records load without moving contents or rewriting recovery bytes;
schema 5 is persisted by the next edit/provisioning change.
Back up the old database/KV and bundle before upgrading. Do not run older
binaries against edited schema-5 data. If rollback is needed, disable HQ and
retain its data until a compatible restore has been planned.
