package main

import (
	"bytes"
	"encoding/json"
	"testing"

	"github.com/mattermost/mattermost/server/public/model"
)

type failLayoutWriteAPI struct{ *fakeAPI }

func (a failLayoutWriteAPI) KVSet(key string, value []byte) *model.AppError {
	if len(key) >= 7 && key[:7] == "layout/" {
		return denied()
	}
	return a.fakeAPI.KVSet(key, value)
}

func TestCompactStarterFootprintAndInteractionRoutes(t *testing.T) {
	l := starterLayout(4)
	if l.Width != 28 || l.Height != 24 || len(l.Desks) != 4 {
		t.Fatalf("starter should have four desks in 28x24 tiles: %+v", l)
	}
	if err := validateLayout(l); err != nil {
		t.Fatal(err)
	}
	for _, goal := range []Point{{24.5, 5.5}, {21.5, 7.5}, {13.5, 5.5}, {22.5, 18.5}, {19.5, 22.75}} {
		if len(findPath(l, "hq", l.Floors[0].Spawn, goal)) == 0 {
			t.Fatalf("compact office blocks an interaction at %+v", goal)
		}
	}
	if len(starterLayout(5).Desks) != 5 {
		t.Fatal("expansion added unused spare desks")
	}
}

func TestCompactStarterHasOnlyRoomsAndCentralHallway(t *testing.T) {
	l := starterLayout(4)
	for y := range l.Height {
		for x := range l.Width {
			point := Point{float64(x) + 0.5, float64(y) + 0.5}
			if !walkable(l, "hq", point.X, point.Y) {
				continue
			}
			if x == 0 || y == 0 || x == l.Width-1 || y == l.Height-1 {
				t.Fatalf("walkable perimeter at %+v", point)
			}
			inRoom := false
			for _, room := range l.Rooms {
				inRoom = inRoom || (point.X >= float64(room.X+1) && point.X < float64(room.X+room.W-1) &&
					point.Y >= float64(room.Y) && point.Y < float64(room.Y+room.H))
			}
			if !inRoom && (y < 10 || y >= 12) {
				t.Fatalf("unwanted exterior or inter-room passage at %+v", point)
			}
		}
	}
	for _, room := range l.Rooms {
		goal := Point{float64(room.X+room.W/2) + 0.5, float64(room.Y+room.H) - 1.5}
		if room.Door == "top" {
			goal.Y = float64(room.Y) + 1.5
		}
		if len(findPath(l, "hq", l.Floors[0].Spawn, goal)) == 0 {
			t.Fatalf("central hallway cannot reach room %s", room.ID)
		}
	}
}

func TestCompactStarterRetainsLegacyDeskOwnersAndPositions(t *testing.T) {
	p, a, tid, alice, bob := setup(t)
	raw, _ := json.Marshal(map[string]int{alice: 7, bob: 8})
	a.store["desks/"+tid] = raw
	getSnapshot(t, p, tid, alice)
	o := p.offices[tid]
	if len(o.Layout.Desks) != 4 || o.Players[alice].DeskID != 7 || o.Players[bob].DeskID != 8 {
		t.Fatal("compact starter lost a legacy desk owner or kept unnecessary desks")
	}
	positions := map[int]Point{}
	for _, id := range []int{7, 8} {
		positions[id] = deskFor(o, id).Seat
	}
	for range 3 {
		uid := model.NewId()
		a.users[uid] = &model.User{Id: uid, Username: "newhuman", Roles: "system_user"}
		a.members[tid+"/"+uid] = true
	}
	if err := p.refreshRoster(o); err != nil {
		t.Fatal(err)
	}
	if len(o.Layout.Desks) != 5 {
		t.Fatal("starter should grow only to the five actual members")
	}
	p.offices = map[string]*Office{}
	getSnapshot(t, p, tid, alice)
	o = p.offices[tid]
	for _, id := range []int{7, 8} {
		if deskFor(o, id).Seat != positions[id] {
			t.Fatal("expansion or restart moved a preserved personal desk")
		}
	}
	if err := validateLayout(o.Layout); err != nil {
		t.Fatal(err)
	}
}

func TestCompactStarterLeavesAdministratorLayoutsUntouched(t *testing.T) {
	p, a, tid, alice, _ := setup(t)
	custom := starterLayout(8)
	custom.Name = "Administrator layout"
	custom.Expansion = nil
	raw, _ := json.Marshal(custom)
	a.store["layout/"+tid] = raw
	s := getSnapshot(t, p, tid, alice)
	if s.Layout.Name != custom.Name || len(s.Layout.Desks) != 8 || s.Layout.Expansion != nil {
		t.Fatal("a saved administrator layout was replaced by the compact starter")
	}
}

func TestCompactLegacyMigrationFailurePreservesAssignments(t *testing.T) {
	p, a, tid, alice, bob := setup(t)
	raw, _ := json.Marshal(map[string]int{alice: 7, bob: 8})
	a.store["desks/"+tid] = raw
	p.API = failLayoutWriteAPI{a}
	call(t, p, "GET", "/api/office/"+tid, alice, nil, 503)
	if !bytes.Equal(a.store["desks/"+tid], raw) || len(a.store["layout/"+tid]) != 0 || p.offices[tid] != nil {
		t.Fatal("failed compact migration changed stored ownership or installed a partial layout")
	}
	p.API = a
	s := getSnapshot(t, p, tid, alice)
	if len(s.Layout.Desks) != 4 || p.offices[tid].Assignments[alice] != 7 || p.offices[tid].Assignments[bob] != 8 {
		t.Fatal("migration did not safely recover after storage became available")
	}
}
