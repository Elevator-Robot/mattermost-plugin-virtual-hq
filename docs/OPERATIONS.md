# Installation, maintenance, upgrades, rollback

## Deployment safety

1. Run tests, dependency audit, and package build. Retain the archive/checksum.
2. Confirm server health, version, single-node topology, installed plugins,
   eligible team, and a current system-administrator session.
3. Record plugin IDs/versions and upload policy, **not** full server configuration.
4. Initial rollback is simply disabling this new plugin; no existing plugin is
   replaced and no Mattermost database schema is changed.
5. Upload through System Console → Plugins → Plugin Management, then enable.
   Do not disable signature enforcement to install this unsigned bundle.
6. Mattermost 11.7 deliberately forbids toggling plugin uploads over REST, even
   for system administrators. `mmctl plugin add` is also blocked while uploads
   are disabled. Use the authorized **host-filesystem route** below instead;
   changing the upload policy is not necessary.
7. Verify activation, original plugins, database/filestore health, and live UI.
   No Mattermost restart is needed.

The optional `python3 scripts/deploy.py install` performs a guarded **first
install**. Supply an explicitly authorized administrator session as JSON on
stdin, produced by your trusted credential/session manager:

```json
{"url":"https://chat.example.com","token":"REPLACE_IN_MEMORY","csrf":""}
```

Do not put real credentials in command arguments, tracked files, shell history,
logs, or examples. `url` must be an HTTPS origin. The client refuses redirects,
checks identity, signatures, clustering and checksum, records selected metadata
in ignored `dist/deployment-before.json`, and refuses overwrites/disabled uploads.
It never modifies upload policy. `status` is read-only; `disable` preserves KV.

As an alternative, explicitly set `MATTERMOST_SESSION_HELPER` to a trusted local
Python adapter exposing `BASE`, `NoRedirect`, `api()` and `session()` (the latter
returns in-memory `MMAUTHTOKEN`/`MMCSRF` values). No adapter is auto-discovered, and
no particular editor, desktop credential store, or production server is needed.
Host operations require separate operator authorization; a Mattermost
administrator session does not grant cloud/SSH access.

Optional room setup takes explicit selections and previews by default:

```sh
python3 scripts/configure_office.py --team your-team --expected-user your-admin \
  --room reception=announcements --room conference=meetings
```

Use the same stdin/adapter authentication. Add `--apply` only after reviewing the
preview; existing conflicting associations are never replaced.

### Verified host-filesystem route with uploads disabled

This is the route used on the installed Mattermost 11.7.12 server:

1. Verify the authorized account, DNS/host identity, runtime/container, persistent
   mounts, configured plugin and local filestore directories, and service UID.
2. Verify the release SHA-256. Reject archive traversal/symlinks and unexpected
   manifest IDs or versions. Refuse an unexpected existing installation.
3. Persist the unchanged archive in the existing local filestore at
   `<FileSettings.Directory>/plugins/com.elevatorrobot.virtual-hq.tar.gz`.
4. Stage the extracted root beside the plugin directory on the same filesystem,
   preserve executable permissions, set the existing Mattermost service
   ownership, and atomically move it to
   `<PluginSettings.Directory>/com.elevatorrobot.virtual-hq`.
5. Run the existing runtime's `mmctl --local plugin list`, then
   `mmctl --local plugin enable com.elevatorrobot.virtual-hq` as the service user.
   Mattermost discovers the directory dynamically and generates its client
   bundle without restarting the server.
6. Verify version/state, persistent archive and extracted file hashes, health,
   unchanged original processes/plugins, unchanged policies, and live UI/API.

Both archive and extracted tree are required: the persistent filestore archive
allows Mattermost's startup synchronization to restore the manual installation.
For an upgrade, back up both copies **outside watched plugin directories**, disable
only HQ, atomically replace its copies, and re-enable only HQ. Never leave an old
archive or discoverable backup manifest in watched directories. Never restart
Mattermost merely to refresh this plugin.

## Rollback

- System Console → Plugins → Plugin Management → **Elevator Robot · Virtual HQ →
  Disable**.
- Or, on the authorized workstation:
  `python3 scripts/deploy.py disable`.
- REST equivalent: authenticated system-admin `POST
  /api/v4/plugins/com.elevatorrobot.virtual-hq/disable`.
- Confirm the plugin is inactive, Mattermost health is OK, and previous plugins
  remain active. Reload clients to remove entry points.
- Keep KV data and the current archive. Do **not** delete plugin data or restore
  an entire production database simply to undo this installation.
- Initial installation does not modify posts, existing channels, user profiles,
  statuses, membership, Calls configuration, or other plugin configuration.

## Configuration

For v1.1.0 modular offices, use **Building mode** for room placement, workstation
assignment and expansion rules. Read [the migration and persistence guide](MODULAR_OFFICE.md)
before upgrading. The static JSON editing/48-member limits described below apply
only to retained legacy-mode offices, not to modular building generation.

System Console has a master **Enable Virtual HQ** switch. In the office,
**Settings → Administration** manages configuration in plugin KV:

- Eligible team IDs (default: the existing `elevator-robot` team if present).
  On any other server, an administrator must select eligible teams explicitly;
  no organization IDs or room/channel associations are baked into the plugin.
- Inactivity 1–60 minutes; default five. Heartbeats do not count as interaction.
- Temporary speech, reactions, and explicit Calls entry points.
- Allowed skin tones, hairstyles, hair/clothing colors, clothing styles, and
  accessories. Each appearance category keeps at least one choice; the
  no-accessory option always remains available. Removed preferences fall back
  safely without deleting the user's saved preferences.
- Room/channel associations, with same-team validation and per-viewer membership
  checks. Use reception for announcements, conference for a meeting channel,
  project for a project channel.
- Persistent desk assignments; selecting an occupied desk swaps the two owners.
- **Furnish office** provides in-world grouped furniture dragging and room finish
  swatches. See [furnishing and decoration](FURNISHING.md); schema-5 data requires
  a compatible rollback plan, not an older plugin binary.
- Export and replace JSON layouts. Saving requires confirmation, optimistic
  version matching, bounded dimensions, valid object types, and reachable desks.
  Characters return to home positions after a layout change. Custom layouts turn
  off starter-layout automatic expansion; add new desks before new users join.

## Persistence and backups

Use normal Mattermost database backups: plugin KV is stored there. Keys are
`settings/v1`, `desks/<team_id>`, `layout/<team_id>`, `avatar/<user_id>`, and
the authoritative modular `building/<team_id>` record.
Movement, speech, IP addresses, timing, and office-session history are not stored.
In-memory positions reset to assigned desks after plugin/server restart.

For upgrades, export settings and each layout, back up plugin KV through the
normal database backup, retain the previous bundle, review schema compatibility,
and test on staging. The installation helper intentionally refuses upgrades.
Use System Console where uploads are already permitted; otherwise use the
authorized host-filesystem route. Disable only HQ for replacement; do not
uninstall or delete data. Roll back only to a schema-compatible bundle. v1 uses
persistence schema v1. Do not reactivate the known-broken v1.0.0 build; disabling
HQ is the safe fallback if a later build fails.

## Layout extension

`server/default-office.json` defines rooms, furniture, floor names/spawns, and
two-column desk expansion rules. `scripts/art.py` generates the original sprites
and animation sheet. No editor is required.

For custom layout additions, retain all assigned desk IDs, add walkable seat
positions `(desk.x + 1.5, desk.y + 2.5)`, place solids away from entrances, and add
floor IDs to rooms, objects and desks. Each floor needs a valid spawn and an
elevator object reachable from its desks. The floor selector derives from JSON.
Current limits and the single-node constraint must be raised only after testing.

The compact starter begins with four desks in 28×24 tiles. Existing personal
desk identifiers are retained, even if they are not sequential. Nonsequential
starter slot order is persisted so expansion/restarts cannot move those desks.
No spare row is added merely to round out a membership count.
Administrator-edited layouts are not automatically replaced: back up/export
them and explicitly apply a compact plan if desired, retaining every assigned
desk ID. Rooms default to oak flooring; explicitly choose per-room finishes in
the furnishing studio. Older room-style metadata is retained for compatibility.

## Troubleshooting

- No icon: reload web/desktop client and check active plugin/version.
- Forbidden: check eligibility, master switch, active human membership and
  permission to view members. Guest/bot access is intentionally unavailable.
- Session changed: another tab/device took control; explicitly re-enter here.
- Identity/admin denials after an earlier successful join on v1.0.0: inspect
  selected HQ `plugin_stderr` messages for Gob/RPC errors. Upgrade to v1.0.1+;
  do not broaden user permissions to mask a broken transport connection.
- Stuck input: server zeros movement after 450 ms without refreshed input.
- Missing channel link: verify normal channel membership and room association.
- Calls unavailable: check existing Calls policy; this plugin does not enable it.
- Art failed: verify authenticated `/plugins/.../game-assets/office.png` and engine
  responses under `/game-assets/`; all assets should be local and nosniff typed.
- Unreachable layout: restore exported valid JSON. Never edit the plugin KV
  directly without a backup.
