"""Guarded first installation, using explicitly supplied administrator credentials.

No credentials are written to disk, command arguments, exceptions, or output.
The helper intentionally refuses replacement/upgrade of an existing plugin.
"""
import argparse
from functools import lru_cache
import hashlib
import importlib.util
import json
import os
from pathlib import Path
import secrets
import sys
import urllib.error
import urllib.request

from mattermost_client import MattermostClient

ROOT = Path(__file__).resolve().parent.parent
ID = "com.elevatorrobot.virtual-hq"


@lru_cache(maxsize=1)
def mattermost():
    # An explicit adapter may reuse an existing desktop session. No particular
    # editor, credential store, home directory, or production host is required.
    helper = os.environ.get("MATTERMOST_SESSION_HELPER")
    if helper:
        path = Path(helper).expanduser()
        spec = importlib.util.spec_from_file_location("mattermost_session", path)
        if spec is None or spec.loader is None:
            raise RuntimeError("Cannot load the explicitly selected session helper.")
        mm = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(mm)
        return mm
    if sys.stdin.isatty():
        raise RuntimeError("Pipe authentication JSON on stdin; see docs/OPERATIONS.md.")
    raw = sys.stdin.read(65537)
    if len(raw) > 65536:
        raise ValueError("Authentication input exceeds the size limit.")
    try:
        payload = json.loads(raw)
    except ValueError:
        raise ValueError("Invalid authentication JSON; contents omitted.") from None
    return MattermostClient(payload)


def safe_metadata(plugins):
    return {state: [{"id": p["id"], "version": p["version"]} for p in plugins.get(state, [])]
            for state in ("active", "inactive")}


def upload(mm, archive):
    auth = mm.session()
    boundary = "erhq"+secrets.token_hex(24)
    data = (f"--{boundary}\r\nContent-Disposition: form-data; name=\"plugin\"; filename=\"virtual-hq.tar.gz\"\r\n"
            "Content-Type: application/gzip\r\n\r\n").encode()+archive.read_bytes()+f"\r\n--{boundary}--\r\n".encode()
    req = urllib.request.Request(mm.BASE+"/api/v4/plugins", data=data, method="POST", headers={
        "Authorization": "Bearer "+auth["MMAUTHTOKEN"],
        "X-CSRF-Token": auth.get("MMCSRF", ""),
        "Content-Type": "multipart/form-data; boundary="+boundary,
    })
    try:
        with urllib.request.build_opener(mm.NoRedirect).open(req, timeout=120) as response:
            return json.load(response)
    except urllib.error.HTTPError as e:
        status = e.code
        e.close()
        raise RuntimeError(f"Plugin upload returned HTTP {status}; body omitted.") from None


def install(mm):
    user = mm.api("/api/v4/users/me")
    if "system_admin" not in user["roles"].split():
        raise RuntimeError("Installation requires a system administrator session.")
    config = mm.api("/api/v4/config")
    policy = config["PluginSettings"]
    if policy.get("RequirePluginSignature"):
        raise RuntimeError("This server requires signed plugins. Signature enforcement will not be disabled.")
    if config.get("ClusterSettings", {}).get("Enable"):
        raise RuntimeError("Multi-node Mattermost deployments are not yet supported.")
    if not policy.get("EnableUploads"):
        raise RuntimeError(
            "Uploads are disabled. Mattermost 11.7 forbids changing this policy over REST. "
            "Use the existing authorized host deployment route (prefer mmctl --local plugin add). "
            "No server settings have been changed."
        )
    before = mm.api("/api/v4/plugins")
    if any(p["id"] == ID for group in before.values() if isinstance(group, list) for p in group):
        raise RuntimeError("Plugin already exists. Refusing to overwrite it; follow the documented upgrade procedure.")
    manifest = json.loads((ROOT/"plugin.json").read_text())
    archive = ROOT/"dist"/f"{ID}-{manifest['version']}.tar.gz"
    digest = hashlib.sha256(archive.read_bytes()).hexdigest()
    if digest != Path(str(archive)+".sha256").read_text().split()[0]:
        raise RuntimeError("Package checksum does not match.")
    backup = {
        "server_version": mm.api("/api/v4/config/client?format=old").get("Version"),
        "plugins": safe_metadata(before),
        "upload_policy": {k: policy.get(k) for k in ("Enable", "EnableUploads", "RequirePluginSignature")},
        "package_sha256": digest,
        "rollback": f"POST /api/v4/plugins/{ID}/disable (retain plugin KV data)",
    }
    (ROOT/"dist/deployment-before.json").write_text(json.dumps(backup, indent=2)+"\n")
    uploaded = False
    try:
        result = upload(mm, archive)
        if result.get("id") != ID:
            raise RuntimeError("Unexpected plugin manifest returned by server.")
        uploaded = True
        mm.api(f"/api/v4/plugins/{ID}/enable", method="POST")
        active = mm.api("/api/v4/plugins")
        if not any(p["id"] == ID for p in active.get("active", [])):
            raise RuntimeError("Plugin did not activate.")
        original = {p["id"] for p in before.get("active", [])}
        if not original.issubset({p["id"] for p in active.get("active", [])}):
            raise RuntimeError("An existing plugin is no longer active; disabling Virtual HQ for safety.")
        health = mm.api("/api/v4/system/ping?get_server_status=true")
        if health.get("status") != "OK" or health.get("database_status") != "OK":
            raise RuntimeError("Mattermost health check failed after installation.")
        print(json.dumps({"installed": ID, "version": manifest["version"], "active": True, "existing_plugins_preserved": True, "health": "OK"}))
    except Exception:
        if uploaded:
            try:
                mm.api(f"/api/v4/plugins/{ID}/disable", method="POST")
            except Exception:
                print("WARNING: safety-disable failed; disable Virtual HQ in System Console.", file=sys.stderr)
        raise
    finally:
        restored = mm.api("/api/v4/config")["PluginSettings"]["EnableUploads"] == policy.get("EnableUploads")
        if not restored:
            raise RuntimeError("Upload policy restoration needs administrator attention.")
        print("Upload policy left unchanged. No Mattermost restart performed.")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("operation", choices=["status", "install", "disable"])
    args = parser.parse_args()
    mm = mattermost()
    if args.operation == "install":
        install(mm)
    elif args.operation == "disable":
        mm.api(f"/api/v4/plugins/{ID}/disable", method="POST")
        print("Virtual HQ disabled. Existing plugin data retained.")
    else:
        plugins = safe_metadata(mm.api("/api/v4/plugins"))
        print(json.dumps({k:[p for p in v if p["id"]==ID] for k,v in plugins.items()}, indent=2))


if __name__ == "__main__":
    try:
        main()
    except (RuntimeError, OSError, ValueError) as e:
        print(f"Deployment: {e}", file=sys.stderr)
        sys.exit(1)
