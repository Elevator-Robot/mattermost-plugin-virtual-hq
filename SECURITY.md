# Security

Report issues privately to the company repository maintainers. Do not include
Mattermost cookies, tokens, server configuration, private messages or channel IDs
in public reports.

- Office entry requires current eligible-team membership, active non-guest human
  identity and permission to view members.
- Admin actions additionally require `manage_system`, checked on the server.
- Identity comes exclusively from Mattermost's trusted proxy header.
- Mutating JSON endpoints require a same-origin custom header, reject unknown
  fields/trailing values, cap request bodies, and rate-limit users.
- Positions derive from bounded direction intents or validated path destinations.
- Interaction proximity, seat ownership/occupancy, floor IDs, wardrobe options,
  configuration versions and map reachability are checked server-side.
- Plugin assets have a fixed file allowlist, authenticated access and nosniff.
- No CORS opt-in, arbitrary URL fetch, HTML speech, external telemetry, stored
  credentials, custom media capture, or activity-history export.
- Native mobile plugins, restricted guests, multi-node authoritative state, and
  teams larger than the tested roster bound are intentionally unsupported.
- This is a community/company plugin, not a Mattermost Marketplace-certified
  product. Re-audit dependencies and validate on staging before upgrades.
