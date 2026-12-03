package main

import (
	"bytes"
	"encoding/gob"
	"encoding/json"
	"net/http/httptest"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/mattermost/mattermost/server/public/model"
	"github.com/mattermost/mattermost/server/public/plugin"
	"github.com/mattermost/mattermost/server/public/shared/mlog"
)

// Exercise a real plugin subprocess and the public SDK's bidirectional net/rpc
// transport, not only direct method calls against the in-memory API.
func TestPluginProcessRPCIdentityAndPermissions(t *testing.T) {
	_, api, tid, alice, _ := setup(t)
	api.eventSignal = make(chan struct{}, 32)
	root := t.TempDir()
	dir := filepath.Join(root, "plugins", pluginID)
	if err := os.MkdirAll(dir, 0700); err != nil {
		t.Fatal(err)
	}
	binary := filepath.Join(dir, "plugin")
	build := exec.Command("go", "build", "-o", binary, "./server")
	build.Dir = ".."
	if out, err := build.CombinedOutput(); err != nil {
		t.Fatalf("build RPC fixture: %v: %s", err, out)
	}
	release, err := os.ReadFile("../plugin.json")
	if err != nil {
		t.Fatal(err)
	}
	var info model.Manifest
	if err = json.Unmarshal(release, &info); err != nil {
		t.Fatal(err)
	}
	manifest := model.Manifest{Id: pluginID, Name: "HQ RPC test", Version: info.Version, Server: &model.ManifestServer{Executable: "plugin"}}
	raw, _ := json.Marshal(manifest)
	if err := os.WriteFile(filepath.Join(dir, "plugin.json"), raw, 0600); err != nil {
		t.Fatal(err)
	}
	env, err := plugin.NewEnvironment(func(*model.Manifest) plugin.API { return api }, nil, filepath.Join(root, "plugins"), filepath.Join(root, "webapp"), mlog.CreateConsoleTestLogger(t), nil)
	if err != nil {
		t.Fatal(err)
	}
	defer env.Shutdown()
	if _, _, err = env.Activate(pluginID); err != nil {
		t.Fatal(err)
	}
	hooks, err := env.HooksForPlugin(pluginID)
	if err != nil {
		t.Fatal(err)
	}
	for _, path := range []string{"/api/admin", "/api/office/" + tid} {
		r := httptest.NewRequest("GET", path, nil)
		r.Header.Set("Mattermost-User-ID", alice)
		w := httptest.NewRecorder()
		hooks.ServeHTTP(&plugin.Context{}, w, r)
		if w.Code != 200 {
			t.Fatalf("real SDK RPC %s: %d %s", path, w.Code, w.Body.String())
		}
	}
	request := func(path, body string) {
		r := httptest.NewRequest("POST", "/api/office/"+tid+path, strings.NewReader(body))
		r.Header.Set("Mattermost-User-ID", alice)
		r.Header.Set("Content-Type", "application/json")
		r.Header.Set("X-Requested-With", "XMLHttpRequest")
		w := httptest.NewRecorder()
		hooks.ServeHTTP(&plugin.Context{}, w, r)
		if w.Code != 200 {
			t.Fatalf("RPC mutation %s: %d %s", path, w.Code, w.Body.String())
		}
	}
	request("/join", `{"client_id":"abcdefghijklmnop"}`)
	select {
	case <-api.eventSignal:
	case <-time.After(5 * time.Second):
		t.Fatal("no roster event crossed the real Gob/RPC boundary")
	}
	request("/input", `{"client_id":"abcdefghijklmnop","seq":1,"dx":0,"dy":1}`)
	select {
	case <-api.eventSignal:
	case <-time.After(5 * time.Second):
		t.Fatal("no movement delta crossed the real Gob/RPC boundary")
	}
	// The old []Player payload broke the shared API connection after the first
	// publish; subsequent legitimate identity/permission calls then failed.
	r := httptest.NewRequest("GET", "/api/admin", nil)
	r.Header.Set("Mattermost-User-ID", alice)
	w := httptest.NewRecorder()
	hooks.ServeHTTP(&plugin.Context{}, w, r)
	if w.Code != 200 {
		t.Fatalf("RPC connection failed after publishing: %d %s", w.Code, w.Body.String())
	}
}

func TestWebSocketPayloadUsesSDKRegisteredGobTypes(t *testing.T) {
	data, err := eventPayload(map[string]any{"players": []Player{{UserID: "alice", Avatar: Avatar{Skin: 2}, clientID: "never-expose"}}})
	if err != nil {
		t.Fatal(err)
	}
	var wire bytes.Buffer
	if err = gob.NewEncoder(&wire).Encode(data); err != nil {
		t.Fatalf("payload cannot cross plugin RPC: %v", err)
	}
	var decoded map[string]any
	if err = gob.NewDecoder(&wire).Decode(&decoded); err != nil {
		t.Fatal(err)
	}
	raw, _ := json.Marshal(decoded)
	if bytes.Contains(raw, []byte("never-expose")) {
		t.Fatal("internal session data was serialized")
	}
	if _, err = eventPayload(map[string]any{"invalid": func() {}}); err == nil {
		t.Fatal("invalid event value accepted")
	}
}
