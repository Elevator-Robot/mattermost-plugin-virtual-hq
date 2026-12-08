package main

import (
	"bytes"
	"encoding/json"
	"math"
	"net/http/httptest"
	"slices"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/mattermost/mattermost/server/public/model"
	"github.com/mattermost/mattermost/server/public/plugin"
)

type captured struct {
	event string
	data  map[string]any
	scope model.WebsocketBroadcast
}
type fakeAPI struct {
	plugin.API
	mu          sync.Mutex
	store       map[string][]byte
	users       map[string]*model.User
	members     map[string]bool
	teams       map[string]*model.Team
	channels    map[string]*model.Channel
	adminID     string
	events      []captured
	eventSignal chan struct{}
	failKV      bool
}

func (a *fakeAPI) GetConfig() *model.Config {
	c := &model.Config{}
	c.SetDefaults()
	return c
}
func (a *fakeAPI) LoadPluginConfiguration(_ any) error { return nil }
func (a *fakeAPI) GetBundlePath() (string, error)      { return "..", nil }
func (a *fakeAPI) GetUser(uid string) (*model.User, *model.AppError) {
	if u := a.users[uid]; u != nil {
		return u, nil
	}
	return nil, denied()
}
func denied() *model.AppError { return model.NewAppError("test", "denied", nil, "", 403) }
func (a *fakeAPI) GetTeam(tid string) (*model.Team, *model.AppError) {
	if t := a.teams[tid]; t != nil {
		return t, nil
	}
	return nil, denied()
}
func (a *fakeAPI) GetTeamByName(name string) (*model.Team, *model.AppError) {
	for _, t := range a.teams {
		if t.Name == name {
			return t, nil
		}
	}
	return nil, denied()
}
func (a *fakeAPI) GetTeams() ([]*model.Team, *model.AppError) {
	out := []*model.Team{}
	for _, t := range a.teams {
		out = append(out, t)
	}
	return out, nil
}
func (a *fakeAPI) GetTeamMember(tid, uid string) (*model.TeamMember, *model.AppError) {
	if !a.members[tid+"/"+uid] {
		return nil, denied()
	}
	return &model.TeamMember{TeamId: tid, UserId: uid}, nil
}
func (a *fakeAPI) HasPermissionToTeam(uid, tid string, _ *model.Permission) bool {
	return a.members[tid+"/"+uid]
}
func (a *fakeAPI) HasPermissionTo(uid string, _ *model.Permission) bool { return uid == a.adminID }
func (a *fakeAPI) GetUsersInTeam(tid string, page, perPage int) ([]*model.User, *model.AppError) {
	out := []*model.User{}
	for uid, u := range a.users {
		if a.members[tid+"/"+uid] {
			out = append(out, u)
		}
	}
	slices.SortFunc(out, func(a, b *model.User) int { return strings.Compare(a.Id, b.Id) })
	start := min(page*perPage, len(out))
	end := min(start+perPage, len(out))
	return out[start:end], nil
}
func (a *fakeAPI) KVGet(key string) ([]byte, *model.AppError) {
	a.mu.Lock()
	defer a.mu.Unlock()
	if a.failKV {
		return nil, denied()
	}
	return bytes.Clone(a.store[key]), nil
}
func (a *fakeAPI) KVSet(key string, value []byte) *model.AppError {
	a.mu.Lock()
	defer a.mu.Unlock()
	if a.failKV {
		return denied()
	}
	a.store[key] = bytes.Clone(value)
	return nil
}
func (a *fakeAPI) KVCompareAndSet(key string, old, value []byte) (bool, *model.AppError) {
	a.mu.Lock()
	defer a.mu.Unlock()
	if a.failKV {
		return false, denied()
	}
	if !bytes.Equal(a.store[key], old) {
		return false, nil
	}
	a.store[key] = bytes.Clone(value)
	return true, nil
}
func (a *fakeAPI) GetUserStatusesByIds(ids []string) ([]*model.Status, *model.AppError) {
	out := []*model.Status{}
	for _, uid := range ids {
		out = append(out, &model.Status{UserId: uid, Status: "away"})
	}
	return out, nil
}
func (a *fakeAPI) GetChannel(id string) (*model.Channel, *model.AppError) {
	if c := a.channels[id]; c != nil {
		return c, nil
	}
	return nil, denied()
}
func (a *fakeAPI) GetChannelsForTeamForUser(tid, uid string, includeDeleted bool) ([]*model.Channel, *model.AppError) {
	out := []*model.Channel{}
	for _, c := range a.channels {
		if c.TeamId == tid && (includeDeleted || c.DeleteAt == 0) {
			if _, e := a.GetChannelMember(c.Id, uid); e == nil {
				out = append(out, c)
			}
		}
	}
	return out, nil
}
func (a *fakeAPI) GetChannelMember(id, uid string) (*model.ChannelMember, *model.AppError) {
	if uid != a.adminID {
		return nil, denied()
	}
	return &model.ChannelMember{ChannelId: id, UserId: uid}, nil
}
func (a *fakeAPI) HasPermissionToChannel(uid, _ string, _ *model.Permission) bool {
	return uid == a.adminID
}
func (a *fakeAPI) PublishWebSocketEvent(event string, data map[string]any, scope *model.WebsocketBroadcast) {
	a.mu.Lock()
	defer a.mu.Unlock()
	a.events = append(a.events, captured{event, data, *scope})
	if a.eventSignal != nil {
		select {
		case a.eventSignal <- struct{}{}:
		default:
		}
	}
}
func (a *fakeAPI) LogWarn(string, ...any) {}

func setup(t *testing.T) (*Plugin, *fakeAPI, string, string, string) {
	t.Helper()
	tid, alice, bob := model.NewId(), model.NewId(), model.NewId()
	a := &fakeAPI{store: map[string][]byte{}, users: map[string]*model.User{
		alice: {Id: alice, Username: "alice", Roles: "system_admin system_user"},
		bob:   {Id: bob, Username: "bob", Roles: "system_user"},
	}, members: map[string]bool{tid + "/" + alice: true, tid + "/" + bob: true},
		teams: map[string]*model.Team{tid: {Id: tid, Name: "elevator-robot", DisplayName: "Elevator Robot"}}, channels: map[string]*model.Channel{}, adminID: alice}
	p := &Plugin{offices: map[string]*Office{}, limits: map[string]*bucket{}, master: true,
		settings: Settings{Version: 1, Enabled: true, EligibleTeamIDs: []string{tid}, InactivitySeconds: 300, Features: Features{true, true, true}, Accessories: []int{0, 1, 2, 3}, RoomChannels: map[string]map[string]string{}}}
	p.API = a
	p.settingsRaw, _ = json.Marshal(p.settings)
	a.store["settings/v1"] = bytes.Clone(p.settingsRaw)
	return p, a, tid, alice, bob
}
func call(t *testing.T, p *Plugin, method, path, uid string, body any, expected int) []byte {
	t.Helper()
	var raw []byte
	if s, ok := body.(string); ok {
		raw = []byte(s)
	} else if body != nil {
		raw, _ = json.Marshal(body)
	}
	r := httptest.NewRequest(method, path, bytes.NewReader(raw))
	r.Header.Set("Mattermost-User-ID", uid)
	r.Header.Set("Content-Type", "application/json")
	r.Header.Set("X-Requested-With", "XMLHttpRequest")
	w := httptest.NewRecorder()
	p.ServeHTTP(&plugin.Context{}, w, r)
	if w.Code != expected {
		t.Fatalf("%s %s: got %d want %d: %s", method, path, w.Code, expected, w.Body.String())
	}
	return w.Body.Bytes()
}
func getSnapshot(t *testing.T, p *Plugin, tid, uid string) Snapshot {
	var s Snapshot
	raw := call(t, p, "GET", "/api/office/"+tid, uid, nil, 200)
	if e := json.Unmarshal(raw, &s); e != nil {
		t.Fatal(e)
	}
	return s
}
func join(t *testing.T, p *Plugin, tid, uid, client string) {
	call(t, p, "POST", "/api/office/"+tid+"/join", uid, map[string]any{"client_id": client}, 200)
}

func TestLayoutReachabilityCollisionAndExpansion(t *testing.T) {
	for _, n := range []int{4, 8, 12, 24, 48} {
		l := starterLayout(n)
		if e := validateLayout(l); e != nil {
			t.Fatalf("%d desks: %v", n, e)
		}
		for _, d := range l.Desks {
			if walkable(l, d.Floor, float64(d.X)+1, float64(d.Y)+1) {
				t.Fatal("walked through desk")
			}
			if len(findPath(l, d.Floor, l.Floors[0].Spawn, d.Seat)) == 0 {
				t.Fatal("unreachable desk")
			}
		}
		if walkable(l, "hq", 0, 10) || walkable(l, "hq", math.NaN(), 10) {
			t.Fatal("invalid position walkable")
		}
	}
	l := starterLayout(8)
	l.Desks[0].Seat = Point{0, 0}
	if validateLayout(l) == nil {
		t.Fatal("accepted blocked home position")
	}
}

func TestDeskAndCharacterPersistence(t *testing.T) {
	p, a, tid, alice, bob := setup(t)
	s := getSnapshot(t, p, tid, alice)
	if len(s.Players) != 2 || s.Players[0].DeskID == s.Players[1].DeskID {
		t.Fatal("desk allocation failed")
	}
	avatar := Avatar{Skin: 5, Hair: 2, HairColor: 3, Shirt: 4, Style: 2, Accessory: 1}
	call(t, p, "POST", "/api/office/"+tid+"/avatar", alice, avatar, 200)
	for i := range 2 {
		p.offices = map[string]*Office{}
		s = getSnapshot(t, p, tid, alice)
		for _, q := range s.Players {
			if q.UserID == alice && q.Avatar != avatar {
				t.Fatal("preferences were not persisted")
			}
			if q.Posture != "sitting" {
				t.Fatal("characters do not start at their desks")
			}
		}
		if i == 0 {
			call(t, p, "POST", "/api/office/"+tid+"/desks", alice, map[string]any{"user_id": alice, "desk_id": 4}, 200)
		}
	}
	if p.offices[tid].Players[alice].DeskID != 4 || p.offices[tid].Players[bob].DeskID == 4 {
		t.Fatal("assignment persistence failed")
	}
	a.failKV = true
	call(t, p, "POST", "/api/office/"+tid+"/avatar", alice, Avatar{}, 503)
}

func TestPermissionsCSRFAndImpersonation(t *testing.T) {
	p, a, tid, alice, bob := setup(t)
	route := "/api/office/" + tid
	call(t, p, "GET", route, "", nil, 401)
	call(t, p, "GET", route, model.NewId(), nil, 403)
	call(t, p, "GET", "/api/office/not-a-team", alice, nil, 403)
	call(t, p, "GET", "/api/admin", bob, nil, 403)
	call(t, p, "POST", "/api/admin", bob, p.settings, 403)
	call(t, p, "GET", route, bob, nil, 200)
	call(t, p, "POST", route+"/desks", bob, map[string]any{"user_id": alice, "desk_id": 4}, 403)
	call(t, p, "POST", route+"/input", alice, `{"client_id":"abcdefghijklmnop","user_id":"`+bob+`","dx":1}`, 400)
	join(t, p, tid, alice, "abcdefghijklmnop")
	call(t, p, "POST", route+"/input", alice, map[string]any{"client_id": "anotherclient12345", "seq": 1, "dx": 1}, 409)
	call(t, p, "POST", route+"/input", alice, map[string]any{"client_id": "abcdefghijklmnop", "seq": 1, "dx": 90}, 400)
	r := httptest.NewRequest("POST", route+"/action", strings.NewReader(`{}`))
	r.Header.Set("Mattermost-User-ID", alice)
	w := httptest.NewRecorder()
	p.ServeHTTP(&plugin.Context{}, w, r)
	if w.Code != 403 {
		t.Fatal("CSRF header not enforced")
	}
	a.users[bob].Roles = "system_guest"
	call(t, p, "GET", route, bob, nil, 403)
	a.users[bob].Roles = "system_user"
	a.users[bob].IsBot = true
	call(t, p, "GET", route, bob, nil, 403)
	p.master = false
	call(t, p, "GET", route, alice, nil, 403)
}

func TestAuthoritativeMovementReturnAndDisconnect(t *testing.T) {
	p, _, tid, alice, _ := setup(t)
	join(t, p, tid, alice, "abcdefghijklmnop")
	o := p.offices[tid]
	q := o.Players[alice]
	q.X, q.Y, q.Posture = 14.5, 10.5, "standing"
	now := time.Now()
	q.dx, q.dy, q.lastInput = 1, 1, now
	start := Point{q.X, q.Y}
	p.advance(o, now, 0.1)
	if math.Abs(math.Hypot(q.X-start.X, q.Y-start.Y)-speed*0.1) > 0.0001 {
		t.Fatal("diagonal movement bypassed speed limit")
	}
	q.dx, q.dy, q.lastInput = 1, 0, now.Add(-time.Second)
	old := q.X
	p.advance(o, now, 0.1)
	if q.X != old {
		t.Fatal("lost key-up caused runaway movement")
	}
	q.lastActivity = now.Add(-301 * time.Second)
	p.advance(o, now, 0.1)
	if q.Posture != "returning" {
		t.Fatal("inactivity did not start pathfinding")
	}
	for i := range 1000 {
		p.advance(o, now.Add(time.Duration(i)*100*time.Millisecond), 0.1)
	}
	d := deskFor(o, q.DeskID)
	if q.Posture != "sitting" || math.Hypot(q.X-d.Seat.X, q.Y-d.Seat.Y) > 0.01 {
		t.Fatal("did not walk home and sit")
	}
	q.Viewing = true
	q.clientID = "abcdefghijklmnop"
	q.lastSeen = now
	q.lastActivity = now
	q.X, q.Y = 14.5, 10.5
	p.advance(o, now.Add(36*time.Second), 0.1)
	if q.Viewing || q.Posture != "returning" {
		t.Fatal("server disconnect timeout failed")
	}
	if q.Status != "away" {
		t.Fatal("office input changed Mattermost presence")
	}
}

func TestMultiplayerScopingDeltasAndMembershipRevocation(t *testing.T) {
	p, a, tid, alice, bob := setup(t)
	join(t, p, tid, alice, "abcdefghijklmnop")
	join(t, p, tid, bob, "qrstuvwxyz012345")
	o := p.offices[tid]
	p.broadcast(o)
	if len(a.events) != 2 {
		t.Fatal("not delivered to both viewers")
	}
	for _, e := range a.events {
		if e.scope.TeamId != tid || !slices.Contains([]string{alice, bob}, e.scope.UserId) || e.data["players"] == nil {
			t.Fatal("incorrect audience or roster")
		}
		raw, _ := json.Marshal(e.data)
		for _, forbidden := range []string{"client_id", "lastSeen", "lastActivity", "email", "channels"} {
			if bytes.Contains(raw, []byte(forbidden)) {
				t.Fatalf("exposed %s", forbidden)
			}
		}
	}
	o.Players[alice].X += 0.1
	o.dirty = true
	p.broadcast(o)
	if a.events[2].data["positions"] == nil || a.events[2].data["players"] != nil {
		t.Fatal("movement was not compact")
	}
	p.UserHasLeftTeam(&plugin.Context{}, &model.TeamMember{TeamId: tid, UserId: bob}, nil)
	before := len(a.events)
	p.broadcast(o)
	if len(a.events) != before+1 || a.events[len(a.events)-1].scope.UserId != alice {
		t.Fatal("departed member still receives events")
	}
}

func TestPrivateChannelRedactionAndAdminValidation(t *testing.T) {
	p, a, tid, alice, bob := setup(t)
	cid := model.NewId()
	a.channels[cid] = &model.Channel{Id: cid, TeamId: tid, Type: model.ChannelTypePrivate, DisplayName: "Private project"}
	p.settings.RoomChannels[tid] = map[string]string{"project": cid}
	if len(getSnapshot(t, p, tid, bob).Channels) != 0 {
		t.Fatal("private channel was exposed")
	}
	if getSnapshot(t, p, tid, alice).Channels["project"].ID != cid {
		t.Fatal("member lost associated channel")
	}
	copy := p.settings
	copy.InactivitySeconds = 5
	call(t, p, "POST", "/api/admin", alice, copy, 400)
	copy = p.settings
	copy.Version = 0
	call(t, p, "POST", "/api/admin", alice, copy, 409)
	copy = p.settings
	copy.InactivitySeconds = 120
	call(t, p, "POST", "/api/admin", alice, copy, 200)
	if p.settings.InactivitySeconds != 120 {
		t.Fatal("settings not applied")
	}
}

func TestInteractionsAndEphemeralSpeech(t *testing.T) {
	p, a, tid, alice, _ := setup(t)
	join(t, p, tid, alice, "abcdefghijklmnop")
	o := p.offices[tid]
	q := o.Players[alice]
	now := time.Now()
	count := len(a.store)
	if err := p.act(o, q, Action{Kind: "speech", Text: "Hello, team!"}, now); err != nil {
		t.Fatal(err)
	}
	if len(a.store) != count || a.events[len(a.events)-1].event != "social" {
		t.Fatal("speech was persisted or not delivered")
	}
	for _, text := range []string{"", strings.Repeat("a", 121), "hello\nworld", "bad\u202etext"} {
		if err := p.act(o, q, Action{Kind: "speech", Text: text}, now.Add(3*time.Second)); err == nil {
			t.Fatal("accepted unsafe speech")
		}
	}
	if p.act(o, q, Action{Kind: "coffee"}, now.Add(3*time.Second)) == nil {
		t.Fatal("remote interaction accepted")
	}
	q.X, q.Y = 24.5, 5.5
	if err := p.act(o, q, Action{Kind: "coffee"}, now.Add(3*time.Second)); err != nil {
		t.Fatal(err)
	}
	q.X, q.Y = 20.5, 8.5
	if err := p.act(o, q, Action{Kind: "sit", Target: "sofa"}, now.Add(6*time.Second)); err != nil {
		t.Fatal(err)
	}
	for i := range 30 {
		p.advance(o, now.Add(time.Duration(i)*100*time.Millisecond), 0.1)
	}
	if q.Posture != "sitting" {
		t.Fatal("sofa seating failed")
	}
}

func TestRateLimitAndStrictJSON(t *testing.T) {
	p, _, tid, alice, _ := setup(t)
	for _, raw := range []string{`{} {}`, `{"skin":99}`, strings.Repeat("x", 270000)} {
		call(t, p, "POST", "/api/office/"+tid+"/avatar", alice, raw, 400)
	}
	denials := 0
	for range 80 {
		if !p.permit(alice, time.Now()) {
			denials++
		}
	}
	if denials == 0 {
		t.Fatal("unbounded request rate")
	}
}
