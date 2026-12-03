"""Plugin JSON transport using explicitly supplied, in-memory credentials."""
import json
import urllib.error
import urllib.request

from deploy import mattermost, ID


def plugin_api(path, body=None, method=None):
    if not path.startswith("/api/") or ".." in path or "\\" in path or "#" in path or any(ord(c)<32 for c in path):
        raise ValueError("Use an office API path.")
    mm = mattermost()
    auth = mm.session()
    request = urllib.request.Request(
        mm.BASE+"/plugins/"+ID+path,
        data=json.dumps(body).encode() if body is not None else None,
        method=method,
        headers={
            "Authorization": "Bearer "+auth["MMAUTHTOKEN"],
            "X-CSRF-Token": auth.get("MMCSRF", ""),
            "X-Requested-With": "XMLHttpRequest",
            "Content-Type": "application/json",
        },
    )
    try:
        with urllib.request.build_opener(mm.NoRedirect).open(request, timeout=20) as response:
            raw=response.read()
            return json.loads(raw) if raw else None
    except urllib.error.HTTPError as error:
        code=error.code
        error.close()
        raise RuntimeError(f"Virtual HQ returned HTTP {code}; body omitted.") from None
