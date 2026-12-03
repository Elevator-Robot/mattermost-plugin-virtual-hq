# Contributing

Virtual HQ is an independent, community-maintained Mattermost plugin, not an
official Mattermost product. Keep changes inside this repository; do not patch
Mattermost core or add dependencies on the other Elevator Robot plugins.

## Develop and validate

Use Node.js 24, the Go version in `go.mod`, Python 3 with Pillow 13.0.0, make,
tar, and Chromium:

```sh
make setup
npx playwright install chromium
make test
make security
make dist
```

Set `CHROMIUM_PATH` to use a system Chromium. The automated suite uses synthetic
Mattermost data, the real Phaser renderer, and a real Go plugin subprocess;
it requires no production credentials, cloud account, or local editor helpers.
Never run optional live tools against someone else's server without consent.

Use the public plugin SDK/registry, the host's React runtime, prefixed styles,
server-side permissions and input validation, and bounded event payloads.
Preserve the stable manifest ID and KV schema across compatible releases.
The authoritative simulation is intentionally single-node; do not claim cluster
support without replacing and testing that authority model.

Use conventional commits (`fix(server): ...`). Include focused tests,
compatibility/security notes, and UI screenshots when useful. Keep credentials,
host-specific records, real employee data, and live screenshots out of Git.
Report security issues privately to the maintainers; see SECURITY.md.

## Independent releases

Update `plugin.json`, `package.json`, the lockfile, the engine version in
`webapp/src/api.ts`, and CHANGELOG.md together. Run all checks before tagging.
A matching `vX.Y.Z` tag runs this repository's release workflow and publishes
only its plugin archive/checksum; it does not install or restart anything.

Retain previously published archives. Never silently replace a version with
different contents. Test upgrades on staging and disable only HQ for rollback,
preserving its KV data and all other plugins.

Bundles are unsigned community builds. SHA-256 checksums detect corruption;
they are not Mattermost plugin signatures or Marketplace approval.
