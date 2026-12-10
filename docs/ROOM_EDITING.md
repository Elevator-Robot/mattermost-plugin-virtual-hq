# Editing room blocks

System administrators: **Office menu → Building mode**.

## Place a room

- Choose a floor and a catalog preset.
- For offices, set **Desks in office** (1–24). The footprint sizes to that content.
- Drag the catalog block onto the grid. It snaps to whole tiles and the nearest
  hallway side. A green outline means valid; striped red means blocked.
- **Add a room** and the visual room cards show highlighted **Place here** spots.
  Tap a spot to preview the room, then select **Place room**. A dashed spine
  preview shows any hallway growth needed for that placement.
- Drop to save. On touch or with a keyboard, select the preset, tap a grid square
  or use **Connection shortcuts**, then select **Place room**.

## Select, move, rotate, resize

- Select an existing room block; its outline turns blue.
- Drag it to move the whole room, including its contents and desk ownership.
- **Rotate room / R** turns its footprint 90°. Furniture reflows upright instead
  of stretching or rotating the pixel sprites. The doorway stays against the hall.
- Drag the outer corner handle to resize, or enter exact **Room width/length**.
- **Fit to contents** removes extra space. Too-small dimensions cannot be saved.
- Pointer drops save valid edits; field/keyboard changes remain previews until
  **Apply room changes / Enter**. **Cancel changes / Escape** discards the preview.
- With the grid focused, arrows nudge along the hallway or change its side.

Invalid drops never save. The status text explains overlaps, insufficient walking
clearance, hallway length, floor capacity and assigned desks that cannot be removed.
The hallway spine grows automatically when a room needs more length and shrinks
when the last room is removed, moved or resized. It stops exactly at the furthest
room wall. There is no manual hallway-extension action.

## Clean up existing gaps

**Pack rooms without gaps** compacts each side of the selected floor. This is an
explicit, confirmed change—not an automatic layout migration. Desk IDs and room
channel links remain stable. Affected characters return safely to their desks.

Reception and elevator are fixed. Required shared facilities may be moved/resized,
but not removed. Reassign occupied workstations before shrinking their office below
its assigned desk count or removing it. Existing layout edits remain revision
checked and server validated.

Building mode edits **rooms as whole blocks**. For furniture groups and room
finishes, use the separate in-world [Furnish office studio](FURNISHING.md).

Select a room and use **Link chat channel** to explicitly choose an existing chat
channel by name. New rooms have no default chat association. See [room chat](ROOM_CHAT.md).
