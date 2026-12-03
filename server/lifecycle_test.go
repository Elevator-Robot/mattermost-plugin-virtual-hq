package main

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	"github.com/mattermost/mattermost/server/public/model"
	"github.com/mattermost/mattermost/server/public/plugin"
)

func TestAuthenticatedAssetsAvoidMattermostReservedPublicRoute(t *testing.T) {
	p, _, _, alice, _ := setup(t)
	p.bundle = ".."
	r := httptest.NewRequest("GET", "/game-assets/office.png", nil)
	r.Header.Set("Mattermost-User-ID", alice)
	w := httptest.NewRecorder()
	p.ServeHTTP(&plugin.Context{}, w, r)
	if w.Code != http.StatusOK || w.Header().Get("Content-Type") != "image/png" {
		t.Fatalf("authenticated art route failed: %d %s", w.Code, w.Header().Get("Content-Type"))
	}
	call(t, p, "GET", "/game-assets/office.png", "", nil, 401)
	call(t, p, "GET", "/game-assets/../../secret", alice, nil, 404)
}

func TestLifecycleAndHTTPWorkflow(t *testing.T) {
	_, a, tid, alice, bob := setup(t)
	p := &Plugin{}
	p.API = a
	if err := p.OnActivate(); err != nil {
		t.Fatal(err)
	}
	defer p.OnDeactivate()
	client := "abcdefghijklmnop"
	join(t, p, tid, alice, client)
	path := "/api/office/" + tid
	call(t, p, "POST", path+"/input", alice, map[string]any{"client_id": client, "seq": 1, "dx": 0, "dy": 1}, 200)
	call(t, p, "POST", path+"/input", alice, map[string]any{"client_id": client, "seq": 1, "dx": 0, "dy": 1}, 400)
	call(t, p, "POST", path+"/action", alice, map[string]any{"client_id": client, "kind": "heartbeat"}, 200)
	call(t, p, "POST", path+"/action", alice, map[string]any{"client_id": client, "kind": "return"}, 200)
	call(t, p, "POST", path+"/action", alice, map[string]any{"client_id": client, "kind": "not-an-action"}, 400)
	call(t, p, "POST", path+"/action", alice, map[string]any{"client_id": client, "kind": "leave"}, 200)
	call(t, p, "POST", path+"/action", alice, map[string]any{"client_id": client, "kind": "heartbeat"}, 409)
	getSnapshot(t, p, tid, bob)
}

func TestLayoutAdministrationConflictAndDeskSwap(t *testing.T) {
	p, _, tid, alice, bob := setup(t)
	s := getSnapshot(t, p, tid, alice)
	originalAlice := p.offices[tid].Assignments[alice]
	originalBob := p.offices[tid].Assignments[bob]
	call(t, p, "POST", "/api/office/"+tid+"/desks", alice, map[string]any{"user_id": alice, "desk_id": originalBob}, 200)
	if p.offices[tid].Assignments[bob] != originalAlice {
		t.Fatal("occupied desk was not swapped")
	}
	call(t, p, "POST", "/api/office/"+tid+"/desks", alice, map[string]any{"user_id": alice, "desk_id": 999}, 400)
	l := s.Layout
	l.Name = "Expanded workshop"
	call(t, p, "PUT", "/api/office/"+tid+"/layout", alice, l, 200)
	call(t, p, "PUT", "/api/office/"+tid+"/layout", alice, l, 409)
	l = p.offices[tid].Layout
	l.Width = 500
	call(t, p, "PUT", "/api/office/"+tid+"/layout", alice, l, 400)
}

func TestFloorAndSeatingValidation(t *testing.T) {
	p, _, tid, alice, bob := setup(t)
	join(t, p, tid, alice, "abcdefghijklmnop")
	o := p.offices[tid]
	q := o.Players[alice]
	now := time.Now()
	if p.act(o, q, Action{Kind: "floor", Target: "missing"}, now) == nil {
		t.Fatal("remote elevator interaction accepted")
	}
	q.X, q.Y = 27.5, 5.5
	if p.act(o, q, Action{Kind: "floor", Target: "missing"}, now) == nil {
		t.Fatal("nonexistent floor accepted")
	}
	if err := p.act(o, q, Action{Kind: "floor", Target: "hq"}, now); err != nil {
		t.Fatal(err)
	}
	if q.X != 27.5 || q.Y != 5.5 {
		t.Fatal("selecting the current floor should animate without teleporting")
	}
	if p.act(o, q, Action{Kind: "sit", Target: "meeting-chair-1"}, now) == nil {
		t.Fatal("remote seat accepted")
	}
	q.X, q.Y = 6.5, 11.5
	other := o.Players[bob]
	other.seatID = "meeting-chair-1"
	other.Posture = "sitting"
	if p.act(o, q, Action{Kind: "sit", Target: "meeting-chair-1"}, now) == nil {
		t.Fatal("occupied seat accepted")
	}
	other.seatID = ""
	if err := p.act(o, q, Action{Kind: "walk", X: 9.5, Y: 14.5}, now); err != nil {
		t.Fatal(err)
	}
	if err := p.act(o, q, Action{Kind: "stand"}, now); err != nil {
		t.Fatal(err)
	}
	if p.act(o, q, Action{Kind: "walk", X: 0, Y: 0}, now) == nil {
		t.Fatal("unwalkable destination accepted")
	}
}

func TestSettingsDisabledAndNewMembership(t *testing.T) {
	p, a, tid, alice, _ := setup(t)
	getSnapshot(t, p, tid, alice)
	uid := model.NewId()
	a.users[uid] = &model.User{Id: uid, Username: "newhuman", Roles: "system_user"}
	a.members[tid+"/"+uid] = true
	p.UserHasJoinedTeam(&plugin.Context{}, &model.TeamMember{TeamId: tid, UserId: uid}, nil)
	if p.offices[tid].Players[uid] == nil {
		t.Fatal("new member not assigned")
	}
	s := p.settings
	s.Enabled = false
	call(t, p, "POST", "/api/admin", alice, s, 200)
	call(t, p, "GET", "/api/office/"+tid, alice, nil, 403)
	raw := call(t, p, "GET", "/api/admin", alice, nil, 200)
	var response map[string]any
	if json.Unmarshal(raw, &response) != nil || response["settings"] == nil {
		t.Fatal("disabled office prevents admin recovery")
	}
}

func TestWardrobeRestrictionsAndSafeFallback(t *testing.T) {
	p, _, tid, alice, _ := setup(t)
	getSnapshot(t, p, tid, alice)
	settings := p.settings
	settings.Wardrobe = map[string][]int{"skin": {4}, "style": {2}}
	call(t, p, "POST", "/api/admin", alice, settings, 200)
	s := getSnapshot(t, p, tid, alice)
	for _, q := range s.Players {
		if q.Avatar.Skin != 4 || q.Avatar.Style != 2 {
			t.Fatal("removed wardrobe options were not masked safely")
		}
	}
	call(t, p, "POST", "/api/office/"+tid+"/avatar", alice, Avatar{}, 400)
	call(t, p, "POST", "/api/office/"+tid+"/avatar", alice, Avatar{Skin: 4, Style: 2}, 200)
	settings = p.settings
	settings.Wardrobe = map[string][]int{"skin": {}}
	call(t, p, "POST", "/api/admin", alice, settings, 400)
}

func TestOnlyRealOfficeInteractionResetsInactivity(t *testing.T) {
	p, a, tid, alice, _ := setup(t)
	join(t, p, tid, alice, "abcdefghijklmnop")
	o := p.offices[tid]
	q := o.Players[alice]
	now := time.Now()
	old := now.Add(-299 * time.Second)
	q.lastActivity = old
	stored := len(a.store)
	if err := p.act(o, q, Action{Kind: "heartbeat"}, now); err != nil {
		t.Fatal(err)
	}
	if !q.lastActivity.Equal(old) {
		t.Fatal("background heartbeat reset inactivity")
	}
	if err := p.act(o, q, Action{Kind: "activity"}, now); err != nil {
		t.Fatal(err)
	}
	if !q.lastActivity.Equal(now) || q.Status != "away" || len(a.store) != stored {
		t.Fatal("office interaction changed presence or persisted activity")
	}
}

func TestDifferentUsersCanSitAtTheirOwnDesksConcurrently(t *testing.T) {
	p, _, tid, alice, bob := setup(t)
	getSnapshot(t, p, tid, alice)
	o := p.offices[tid]
	for _, uid := range []string{alice, bob} {
		q := o.Players[uid]
		q.Posture = "standing"
		if err := p.act(o, q, Action{Kind: "sit", Target: "desk"}, time.Now()); err != nil {
			t.Fatalf("independent assigned desk for %s was treated as occupied: %v", q.Username, err)
		}
	}
}
