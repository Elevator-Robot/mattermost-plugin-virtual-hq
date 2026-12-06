package main

// This development host is compiled only by `go test`; it is never shipped in
// the plugin binary. It exercises the real plugin against an in-memory API.
import (
	"context"
	"encoding/json"
	"fmt"
	"net"
	"net/http"
	"net/http/httptest"
	"os"
	"os/signal"
	"path/filepath"
	"strconv"
	"strings"
	"sync"
	"syscall"
	"testing"
	"time"

	"github.com/Elevator-Robot/mattermost-plugin-virtual-hq/internal/building"
	"github.com/mattermost/mattermost/server/public/model"
	"github.com/mattermost/mattermost/server/public/plugin"
)

type previewAPI struct {
	*fakeAPI
	eventMu sync.Mutex
	streams map[chan captured]bool
}

func (a *previewAPI) PublishWebSocketEvent(event string, data map[string]any, scope *model.WebsocketBroadcast) {
	a.eventMu.Lock()
	defer a.eventMu.Unlock()
	for stream := range a.streams {
		select {
		case stream <- captured{event, data, *scope}:
		default: // A slow preview tab recovers with the client's periodic snapshot.
		}
	}
}

func (a *previewAPI) GetUserStatusesByIds(ids []string) ([]*model.Status, *model.AppError) {
	out := []*model.Status{}
	for i, id := range ids {
		status := []string{"online", "away", "dnd", "offline"}[i%4]
		if id == a.adminID {
			status = "online"
		}
		out = append(out, &model.Status{UserId: id, Status: status})
	}
	return out, nil
}

type modularPreview struct {
	p                    *Plugin
	api                  *previewAPI
	teamID, selfID, root string
	people               []string
	gateway              sync.Mutex
	stop                 context.Context
	chat                 map[string][]*model.Post
}

func newModularPreview(t *testing.T, ctx context.Context) *modularPreview {
	t.Helper()
	p, api, tid, alice, bob := setup(t)
	c := building.DefaultConfig()
	p.settings.Building = &c
	p.settings.Features.Calls = false
	api.teams[tid].Name, api.teams[tid].DisplayName = "preview", "Local preview"
	api.users[alice].Username, api.users[bob].Username = "alex", "morgan"
	adapter := &previewAPI{fakeAPI: api, streams: map[chan captured]bool{}}
	p.API = adapter
	root, err := filepath.Abs("..")
	if err != nil {
		t.Fatal(err)
	}
	p.bundle = root
	host := &modularPreview{p: p, api: adapter, teamID: tid, selfID: alice, root: root, people: []string{alice, bob}, stop: ctx, chat: map[string][]*model.Post{}}
	p.settingsRaw, _ = json.Marshal(p.settings)
	api.store["settings/v1"] = p.settingsRaw
	p.mu.Lock()
	_, err = host.members(4)
	p.mu.Unlock()
	if err != nil {
		t.Fatal(err)
	}
	return host
}

// Caller holds the plugin mutex. Reuse identities when population changes so
// existing employees retain their desks just as they do in the real plugin.
func (h *modularPreview) members(count int) (*Office, error) {
	for len(h.people) < count {
		id := model.NewId()
		index := len(h.people)
		name := fmt.Sprintf("employee-%03d", index+1)
		if index < 4 {
			name = []string{"alex", "morgan", "sam", "jules"}[index]
		}
		h.people = append(h.people, id)
		h.api.users[id] = &model.User{Id: id, Username: name, Roles: "system_user"}
	}
	for i, id := range h.people {
		if i < count {
			h.api.members[h.teamID+"/"+id] = true
		} else {
			delete(h.api.members, h.teamID+"/"+id)
		}
	}
	o, err := h.p.office(h.teamID)
	if err == nil {
		err = h.p.refreshRoster(o)
	}
	if err == nil {
		h.p.presence(o)
		if h.p.settings.RoomChannels[h.teamID] == nil {
			h.p.settings.RoomChannels[h.teamID] = map[string]string{}
		}
		for _, room := range o.Layout.Rooms {
			if h.p.settings.RoomChannels[h.teamID][room.ID] != "" {
				continue
			}
			cid := model.NewId()
			h.api.channels[cid] = &model.Channel{Id: cid, TeamId: h.teamID, Name: "demo-" + room.ID, DisplayName: room.Name}
			h.p.settings.RoomChannels[h.teamID][room.ID] = cid
			h.chat[cid] = []*model.Post{{Id: model.NewId(), ChannelId: cid, UserId: h.people[1], Message: "Welcome! This is synthetic room chat, stored only in this preview process.", CreateAt: time.Now().UnixMilli()}}
		}
	}
	return o, err
}

func (h *modularPreview) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	host, port, err := net.SplitHostPort(r.Host)
	if err != nil || (host != "localhost" && host != "127.0.0.1") || port == "" ||
		(r.Header.Get("Origin") != "" && r.Header.Get("Origin") != "http://"+r.Host) {
		http.Error(w, "local preview origin required", http.StatusForbidden)
		return
	}
	w.Header().Set("Cache-Control", "no-store")
	w.Header().Set("X-Content-Type-Options", "nosniff")
	w.Header().Set("Content-Security-Policy", "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self'; frame-ancestors 'none'")
	if r.URL.Path == "/preview/events" && r.Method == "GET" {
		h.events(w, r)
		return
	}
	if r.URL.Path == "/" && r.Method == "GET" {
		source, e := os.ReadFile(filepath.Join(h.root, "tests/harness.html"))
		if e != nil {
			http.Error(w, "preview host unavailable", 500)
			return
		}
		page := strings.Replace(string(source), "<title>Virtual HQ test host</title>", "<title>Modular office · Local preview</title>", 1)
		page = strings.Replace(page, "<body>", `<body><style>
body{margin:0;background:#203f46;font:14px system-ui;color:#eee8d7}
#ordinary,#open{display:none}
.preview-banner{position:fixed;inset:0 0 auto;z-index:2100;height:28px;background:#172e32;color:#e7dbc0;display:flex;justify-content:center;align-items:center;gap:12px;font:12px system-ui}
.erhq-overlay{top:28px!important}.erhq-toolbar{flex-wrap:wrap}
.erhq .preview-controls{display:flex;align-items:center;gap:8px;font-size:11px}
.erhq .preview-controls label{display:flex;gap:6px;align-items:center;margin:0}
.erhq .preview-controls select{width:auto;min-width:65px;margin:0;padding:5px}
.erhq .preview-controls button{font-size:11px}
</style><div class="preview-banner">Local modular preview · synthetic employees · in-memory only · no production connection <span id="preview-status"></span></div>`, 1)
		injected := fmt.Sprintf(`<script>
window.hostState.entities.teams={currentTeamId:%q,teams:{%q:{id:%q,name:"preview",display_name:"Local preview"}}};
const events=new EventSource("/preview/events");
events.onmessage=({data})=>{const m=JSON.parse(data);window.ws[m.event]?.({data:m.data})};
requestAnimationFrame(()=>requestAnimationFrame(()=>window.openOffice()));
</script><script src="/preview-controls.js"></script>`, h.teamID, h.teamID, h.teamID)
		page = strings.Replace(page, "</body>", injected+"</body>", 1)
		w.Header().Set("Content-Type", "text/html; charset=utf-8")
		_, _ = w.Write([]byte(page))
		return
	}
	files := map[string]string{
		"/main.js":             "dist/webapp/main.js",
		"/react.js":            "node_modules/react/umd/react.development.js",
		"/react-dom.js":        "node_modules/react-dom/umd/react-dom.development.js",
		"/preview-controls.js": "scripts/preview-controls.js",
		"/plugins/" + pluginID + "/game-assets/engine.js":           "dist/webapp/engine.js",
		"/plugins/" + pluginID + "/game-assets/engine.js.LEGAL.txt": "dist/webapp/engine.js.LEGAL.txt",
	}
	if file, ok := files[r.URL.Path]; ok && r.Method == "GET" {
		http.ServeFile(w, r, filepath.Join(h.root, file))
		return
	}
	if r.URL.Path == "/preview/health" && r.Method == "GET" {
		reply(w, map[string]any{"ready": true, "synthetic": true})
		return
	}
	// Serialize access to synthetic membership maps, including authorization
	// reads that the real Mattermost API would protect itself.
	h.gateway.Lock()
	defer h.gateway.Unlock()
	if strings.HasPrefix(r.URL.Path, "/preview/") {
		h.p.mu.Lock()
		defer h.p.mu.Unlock()
		w.Header().Set("Content-Type", "application/json")
		if r.Method != "GET" && r.Header.Get("X-Requested-With") != "XMLHttpRequest" {
			fail(w, 403, "same-origin request header required")
			return
		}
		var o *Office
		switch {
		case r.URL.Path == "/preview/state" && r.Method == "GET":
			o, err = h.p.office(h.teamID)
		case r.URL.Path == "/preview/members" && r.Method == "POST":
			var input struct {
				Count int `json:"count"`
			}
			if decode(w, r, &input) != nil || input.Count < 1 || input.Count > 500 {
				fail(w, 400, "choose 1–500 synthetic employees")
				return
			}
			o, err = h.members(input.Count)
		case r.URL.Path == "/preview/restart" && r.Method == "POST":
			// Restart the in-memory authority, retaining the same mock KV store.
			// Nothing touches a real database or a Mattermost installation.
			h.p.offices = map[string]*Office{}
			o, err = h.p.office(h.teamID)
		default:
			fail(w, 404, "unknown preview endpoint")
			return
		}
		if err != nil {
			fail(w, 503, err.Error())
			return
		}
		reply(w, h.p.snapshot(o, h.selfID))
		return
	}
	if strings.HasPrefix(r.URL.Path, "/api/v4/users/") && r.Method == "GET" {
		id := strings.TrimPrefix(r.URL.Path, "/api/v4/users/")
		u := h.api.users[id]
		w.Header().Set("Content-Type", "application/json")
		if u == nil {
			fail(w, 404, "unknown demo employee")
			return
		}
		reply(w, map[string]string{"first_name": u.Username, "position": "Synthetic preview teammate"})
		return
	}
	if strings.HasPrefix(r.URL.Path, "/api/v4/channels/") && strings.HasSuffix(r.URL.Path, "/posts") && r.Method == "GET" {
		cid := strings.TrimSuffix(strings.TrimPrefix(r.URL.Path, "/api/v4/channels/"), "/posts")
		posts, ok := h.chat[cid]
		if !ok {
			fail(w, 403, "unknown synthetic room channel")
			return
		}
		order, byID := []string{}, map[string]*model.Post{}
		for i := len(posts) - 1; i >= 0 && len(order) < 50; i-- {
			order = append(order, posts[i].Id)
			byID[posts[i].Id] = posts[i]
		}
		reply(w, map[string]any{"order": order, "posts": byID})
		return
	}
	if r.URL.Path == "/api/v4/posts" && r.Method == "POST" {
		var input struct {
			ChannelID string `json:"channel_id"`
			Message   string `json:"message"`
		}
		if r.Header.Get("X-Requested-With") != "XMLHttpRequest" || decode(w, r, &input) != nil || strings.TrimSpace(input.Message) == "" || len(input.Message) > 16000 {
			fail(w, 400, "invalid synthetic message")
			return
		}
		if _, ok := h.chat[input.ChannelID]; !ok {
			fail(w, 403, "unknown synthetic room channel")
			return
		}
		post := &model.Post{Id: model.NewId(), ChannelId: input.ChannelID, UserId: h.selfID, Message: input.Message, CreateAt: time.Now().UnixMilli()}
		h.chat[input.ChannelID] = append(h.chat[input.ChannelID], post)
		reply(w, post)
		return
	}
	if r.URL.Path == "/api/v4/channels/direct" {
		fail(w, 403, "Native Mattermost messages are not connected in this local preview.")
		return
	}
	prefix := "/plugins/" + pluginID
	if strings.HasPrefix(r.URL.Path, prefix+"/") {
		local := r.Clone(r.Context())
		url := *r.URL
		local.URL = &url
		local.URL.Path = strings.TrimPrefix(r.URL.Path, prefix)
		local.Header.Set("Mattermost-User-ID", h.selfID)
		h.p.ServeHTTP(&plugin.Context{}, w, local)
		return
	}
	http.NotFound(w, r)
}

func (h *modularPreview) events(w http.ResponseWriter, r *http.Request) {
	flusher, ok := w.(http.Flusher)
	if !ok {
		http.Error(w, "streaming unavailable", 500)
		return
	}
	stream := make(chan captured, 64)
	h.api.eventMu.Lock()
	h.api.streams[stream] = true
	h.api.eventMu.Unlock()
	defer func() { h.api.eventMu.Lock(); delete(h.api.streams, stream); h.api.eventMu.Unlock() }()
	w.Header().Set("Content-Type", "text/event-stream")
	_, _ = fmt.Fprint(w, ": local synthetic event stream\n\n")
	flusher.Flush()
	heartbeat := time.NewTicker(15 * time.Second)
	defer heartbeat.Stop()
	for {
		select {
		case <-r.Context().Done():
			return
		case <-h.stop.Done():
			return
		case <-heartbeat.C:
			if _, err := fmt.Fprint(w, ": ping\n\n"); err != nil {
				return
			}
			flusher.Flush()
		case event := <-stream:
			if event.scope.UserId != h.selfID {
				continue
			}
			raw, _ := json.Marshal(map[string]any{"event": "custom_" + pluginID + "_" + event.event, "data": event.data})
			if _, err := fmt.Fprintf(w, "data: %s\n\n", raw); err != nil {
				return
			}
			flusher.Flush()
		}
	}
}

func TestLocalModularPreview(t *testing.T) {
	if os.Getenv("HQ_LOCAL_PREVIEW") != "1" {
		t.Skip("explicit local preview only")
	}
	port := 8463
	if value := os.Getenv("PREVIEW_PORT"); value != "" {
		n, err := strconv.Atoi(value)
		if err != nil || n < 1024 || n > 65535 {
			t.Fatal("PREVIEW_PORT must be 1024–65535")
		}
		port = n
	}
	ctx, cancel := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer cancel()
	host := newModularPreview(t, ctx)
	host.p.stop, host.p.done = make(chan struct{}), make(chan struct{})
	go host.p.run()
	defer host.p.OnDeactivate()
	listener, err := net.Listen("tcp", fmt.Sprintf("127.0.0.1:%d", port))
	if err != nil {
		t.Fatal(err)
	}
	server := &http.Server{Handler: host, ReadHeaderTimeout: 5 * time.Second, IdleTimeout: 60 * time.Second}
	go func() { <-ctx.Done(); _ = server.Close() }()
	fmt.Printf("Modular office preview: http://127.0.0.1:%d · synthetic data only\n", port)
	if err := server.Serve(listener); err != nil && err != http.ErrServerClosed {
		t.Fatal(err)
	}
}

func TestModularPreviewUsesRealBuildingAndInMemoryRestart(t *testing.T) {
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	host := newModularPreview(t, ctx)
	server := httptest.NewServer(host)
	defer server.Close()
	call := func(method, path, body string, status int) Snapshot {
		t.Helper()
		request, _ := http.NewRequest(method, server.URL+path, strings.NewReader(body))
		request.Header.Set("Content-Type", "application/json")
		request.Header.Set("X-Requested-With", "XMLHttpRequest")
		response, err := http.DefaultClient.Do(request)
		if err != nil {
			t.Fatal(err)
		}
		defer response.Body.Close()
		var snapshot Snapshot
		if response.StatusCode != status {
			t.Fatalf("%s: got %d", path, response.StatusCode)
		}
		if status == 200 {
			if err := json.NewDecoder(response.Body).Decode(&snapshot); err != nil {
				t.Fatal(err)
			}
		}
		return snapshot
	}
	before := call("GET", "/preview/state", "", 200)
	if !before.Admin || before.Layout.Building == nil || len(before.Players) != 4 {
		t.Fatal("preview is not a real administrator modular office")
	}
	large := call("POST", "/preview/members", `{"count":50}`, 200)
	if len(large.Players) != 50 || len(large.Layout.Floors) < 2 {
		t.Fatal("real automatic expansion not connected")
	}
	route := "/plugins/" + pluginID + "/api/office/" + host.teamID + "/building"
	command := fmt.Sprintf(`{"revision":%d,"kind":"rename","id":"hq","name":"Preview customization"}`, large.Layout.Building.Revision)
	custom := call("POST", route, command, 200)
	restarted := call("POST", "/preview/restart", `{}`, 200)
	if restarted.Layout.Version != custom.Layout.Version || restarted.Layout.Building.Floors[0].Name != "Preview customization" {
		t.Fatal("mock KV did not preserve layout across authority restart")
	}
	small := call("POST", "/preview/members", `{"count":1}`, 200)
	if len(small.Players) != 1 || len(small.Layout.Floors) != 1 {
		t.Fatal("automatic offboarding/cleanup not connected")
	}
	call("POST", "/preview/members", `{"count":501}`, 400)
	foreign, _ := http.NewRequest("POST", server.URL+"/preview/restart", strings.NewReader(`{}`))
	foreign.Header.Set("Origin", "https://example.invalid")
	response, err := http.DefaultClient.Do(foreign)
	if err != nil {
		t.Fatal(err)
	}
	response.Body.Close()
	if response.StatusCode != 403 {
		t.Fatal("foreign origin allowed")
	}
}
