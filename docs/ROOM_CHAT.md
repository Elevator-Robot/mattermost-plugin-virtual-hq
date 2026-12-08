# Connecting a room to chat

**Rooms start disconnected.** Room names, room types and membership growth never
automatically select a channel. Existing explicitly saved links are preserved.

System administrators can link a room in any of these places:

- In the current room's chat sidebar, select **Link chat channel**.
- Select a room in **Building mode**, then select **Link chat channel**.
- Open **Room info** from a room's action wheel.
- Choose **Office menu → Room chat links** and select a room by floor/name.

Search by channel name, select an existing public/private channel, review the
selection, and select **Save channel link**. No raw channel IDs are needed.
Nothing changes just by opening the picker or searching.

Only active channels the administrator belongs to and can read in the current
team are offered. Private names/IDs are not disclosed to other viewers. Linking
does not create channels, join anyone, change membership, send a message or start
a call. Each viewer still needs normal channel permission to read and post.

Use **Change chat channel** to select another channel, or **Unlink chat channel**
to disconnect the room. Unlinking leaves every existing message in Mattermost.
The old transcript/composer and unsent draft are removed from the room sidebar.

Links use version-checked, atomic settings updates. Conflicting edits show an
error and require **Reload channel choices**; they are never retried silently.
Saving one link does not overwrite other rooms or unrelated office settings.

The local preview offers synthetic channel choices but starts with no linked
rooms. Its messages and links live only in its in-memory preview state.
