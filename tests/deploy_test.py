import sys
from pathlib import Path
import unittest
from unittest.mock import patch
import urllib.error

sys.path.insert(0, str(Path(__file__).resolve().parent.parent/"scripts"))
from deploy import install
from mm_http import plugin_api
from mattermost_client import MattermostClient


class FakeMattermost:
    def __init__(self, uploads=False, signature=False, cluster=False, admin=True):
        self.uploads=uploads
        self.signature=signature
        self.cluster=cluster
        self.admin=admin
        self.writes=[]

    def api(self,path,body=None,method=None):
        if body is not None or method not in (None,"GET"):
            self.writes.append(path)
            raise AssertionError("Unexpected mutation")
        if path=="/api/v4/users/me":
            return {"roles":"system_user system_admin" if self.admin else "system_user"}
        if path=="/api/v4/config":
            return {"PluginSettings":{"EnableUploads":self.uploads,"RequirePluginSignature":self.signature},"ClusterSettings":{"Enable":self.cluster}}
        raise AssertionError("Unexpected request")


class DeploymentPreflightTest(unittest.TestCase):
    def test_upload_policy_is_never_bypassed(self):
        mm=FakeMattermost()
        with self.assertRaisesRegex(RuntimeError,"forbids changing this policy"):
            install(mm)
        self.assertEqual(mm.writes,[])

    def test_signatures_are_never_disabled(self):
        mm=FakeMattermost(signature=True)
        with self.assertRaisesRegex(RuntimeError,"signed plugins"):
            install(mm)
        self.assertEqual(mm.writes,[])

    def test_cluster_and_nonadmin_are_rejected(self):
        for mm in (FakeMattermost(cluster=True),FakeMattermost(admin=False)):
            with self.assertRaises(RuntimeError):
                install(mm)
            self.assertEqual(mm.writes,[])

    def test_plugin_transport_rejects_traversal_before_credentials(self):
        for path in ("/api/../../api/v4/config","https://example.com/api/", "/api/bad\\path","/api/test#fragment"):
            with self.assertRaises(ValueError):
                plugin_api(path)


class PortableTransportTest(unittest.TestCase):
    def test_explicit_https_origin_without_embedded_credentials(self):
        for url in ("http://example.com", "https://user:secret@example.com", "https://example.com/path",
                    "https://example.com?token=secret", "https://example.com/#fragment",
                    "https://example.com\n", "https://example.com:invalid", None):
            with self.subTest(url=url), self.assertRaises(ValueError):
                MattermostClient({"url":url,"token":"test-token"})

    def test_authentication_headers_are_not_accepted_from_control_characters(self):
        for token in ("", "test\r\nInjected: value", "test token", None):
            with self.subTest(token=token), self.assertRaises(ValueError):
                MattermostClient({"url":"https://example.com","token":token})

    def test_transport_refuses_non_api_paths_before_network_access(self):
        mm=MattermostClient({"url":"https://example.com/","token":"test-token"})
        self.assertEqual(mm.BASE,"https://example.com")
        for path in ("https://other.example/api/v4/users/me", "/api/v4/../config",
                     "/api/v4/users#fragment", "/api/v4/bad\\path"):
            with self.subTest(path=path), self.assertRaises(ValueError):
                mm.api(path)

    def test_redirects_and_error_bodies_never_escape_transport(self):
        mm=MattermostClient({"url":"https://example.com","token":"test-token"})
        handler=mm.NoRedirect()
        self.assertIsNone(handler.redirect_request(None,None,302,"redirect",{},"https://other.example"))
        error=urllib.error.HTTPError("https://example.com",403,"secret response",{},None)
        with patch("urllib.request.build_opener") as opener:
            opener.return_value.open.side_effect=error
            with self.assertRaisesRegex(RuntimeError,r"^Mattermost returned HTTP 403; body omitted\.$"):
                mm.api("/api/v4/users/me")


if __name__=="__main__":
    unittest.main()
