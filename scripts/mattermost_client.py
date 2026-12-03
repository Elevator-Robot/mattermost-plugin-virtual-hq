"""Optional admin-script transport. Authentication is kept in memory only."""
import json
import urllib.error
import urllib.parse
import urllib.request


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


class MattermostClient:
    NoRedirect = NoRedirect

    def __init__(self, payload):
        if not isinstance(payload, dict):
            raise ValueError("Authentication must be a JSON object; contents omitted.")
        url = payload.get("url", "")
        token = payload.get("token", "")
        csrf = payload.get("csrf", "")
        try:
            parsed = urllib.parse.urlsplit(url)
            valid_url = (
                isinstance(url, str) and parsed.scheme == "https" and parsed.hostname
                and not parsed.username and not parsed.password
                and parsed.path in ("", "/") and not parsed.query and not parsed.fragment
                and not any(c.isspace() for c in url) and "\\" not in url
            )
            parsed.port
        except (ValueError, TypeError, AttributeError):
            valid_url = False
        if not valid_url:
            raise ValueError("Provide an HTTPS server origin without user information or a path.")
        if any(not isinstance(value, str) or len(value) > 16384 or
               any(ord(c) < 33 or ord(c) == 127 for c in value) for value in (token, csrf)) or not token:
            raise ValueError("Invalid authentication fields; contents omitted.")
        self.BASE = url.rstrip("/")
        self._auth = {"MMAUTHTOKEN": token, "MMCSRF": csrf}

    def session(self):
        return dict(self._auth)

    def api(self, path, body=None, method=None):
        if (not path.startswith("/api/v4/") or ".." in path or "\\" in path or "#" in path
                or any(ord(c) < 32 for c in path)):
            raise ValueError("Use a Mattermost v4 API path.")
        request = urllib.request.Request(
            self.BASE + path,
            data=json.dumps(body).encode() if body is not None else None,
            method=method,
            headers={
                "Authorization": "Bearer " + self._auth["MMAUTHTOKEN"],
                "X-CSRF-Token": self._auth["MMCSRF"],
                "X-Requested-With": "XMLHttpRequest",
                "Content-Type": "application/json",
            },
        )
        try:
            with urllib.request.build_opener(self.NoRedirect).open(request, timeout=30) as response:
                raw = response.read()
                return json.loads(raw) if raw else None
        except urllib.error.HTTPError as error:
            status = error.code
            error.close()
            raise RuntimeError(f"Mattermost returned HTTP {status}; body omitted.") from None
        except (urllib.error.URLError, OSError, ValueError):
            raise RuntimeError("Mattermost request failed; response details omitted.") from None
