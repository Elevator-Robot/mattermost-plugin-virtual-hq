package main

import (
	"bytes"
	"encoding/json"
	"reflect"
	"testing"

	"github.com/Elevator-Robot/mattermost-plugin-virtual-hq/internal/building"
)

func interiorSetup(t *testing.T) (*Plugin, *fakeAPI, string, string, string, Room) {
	t.Helper()
	p, a, tid, admin, user := modularSetup(t)
	s := getSnapshot(t, p, tid, admin)
	call(t, p, "POST", "/api/office/"+tid+"/building", admin, map[string]any{
		"revision": s.Layout.Version, "kind": "place", "floor": "hq", "side": "right", "type": "empty", "y": 30, "width": 12, "height": 12,
	}, 200)
	s = getSnapshot(t, p, tid, admin)
	r := s.Layout.Rooms[len(s.Layout.Rooms)-1]
	return p, a, tid, admin, user, r
}
func postInterior(t *testing.T, p *Plugin, tid, uid string, body map[string]any, status int) Snapshot {
	t.Helper()
	if _, ok := body["revision"]; !ok {
		body["revision"] = p.offices[tid].Building.Revision
	}
	var s Snapshot
	json.Unmarshal(call(t, p, "POST", "/api/office/"+tid+"/interiors", uid, body, status), &s)
	return s
}
func TestFurnitureWorkstationMovesAsOneUnitAndPersists(t *testing.T) {
	p, a, tid, admin, _, room := interiorSetup(t)
	o := p.offices[tid]
	before := o.Layout.Desks[0]
	assignments := building.Clone(*o.Building).Assignments
	id := ""
	for _, g := range o.Layout.Furniture {
		if g.DeskID == before.ID {
			id = g.ID
			if len(g.Parts) != 2 || g.Parts[1].Kind != "chair" {
				t.Fatal("desk has no grouped chair")
			}
		}
	}
	s := postInterior(t, p, tid, admin, map[string]any{"kind": "move", "id": id, "room_id": room.ID, "x": 2, "y": 2}, 200)
	var moved Desk
	for _, d := range s.Layout.Desks {
		if d.ID == before.ID {
			moved = d
		}
	}
	if moved.X != room.X+2 || moved.Y != room.Y+2 || moved.Seat != (Point{float64(moved.X) + 1.5, float64(moved.Y) + 2.5}) {
		t.Fatal("workstation seat did not move with desktop")
	}
	if !reflect.DeepEqual(assignments, o.Assignments) {
		t.Fatal("moving desk changed owners")
	}
	for _, g := range s.Layout.Furniture {
		if g.ID == id && (g.RoomID != room.ID || g.Parts[1].X != moved.Seat.X-.5 || g.Parts[1].Y != moved.Seat.Y-.5) {
			t.Fatal("group chair or destination room is stale")
		}
	}
	for uid, q := range o.Players {
		if assignments[uid] == before.ID && q.Posture == "sitting" && (q.X != moved.Seat.X || q.Y != moved.Seat.Y) {
			t.Fatal("seated owner stranded at old workstation")
		}
	}
	raw := bytes.Clone(a.store["building/"+tid])
	p.offices = map[string]*Office{}
	restarted := getSnapshot(t, p, tid, admin)
	if !reflect.DeepEqual(s.Layout.Desks, restarted.Layout.Desks) || !bytes.Equal(raw, a.store["building/"+tid]) {
		t.Fatal("restart lost furniture or rewrote persisted data")
	}
	// Moving its source room preserves the room-local explicit destination.
	for _, g := range restarted.Layout.Furniture {
		if g.ID == id && g.RoomID != room.ID {
			t.Fatal("destination lost after restart")
		}
	}
	call(t, p, "POST", "/api/office/"+tid+"/building", admin, map[string]any{
		"revision": restarted.Layout.Version, "kind": "transform", "id": room.ID, "side": "right", "y": 43, "width": 12, "height": 12,
	}, 200)
	for _, d := range p.offices[tid].Layout.Desks {
		if d.ID == before.ID && d.Y != 45 {
			t.Fatal("moving a decorated room lost its local furniture position")
		}
	}
}
func TestRoomFinishesAndAddedFurnitureAreExplicitAndPersistent(t *testing.T) {
	p, a, tid, admin, user, room := interiorSetup(t)
	o := p.offices[tid]
	before := len(o.Layout.Furniture)
	for _, surface := range o.Layout.Surfaces {
		if surface.Floor != "oak" || surface.Wall != "sage" {
			t.Fatal("migration changed default appearance")
		}
	}
	postInterior(t, p, tid, user, map[string]any{"kind": "surface", "room_id": room.ID, "floor_material": "tile"}, 403)
	s := postInterior(t, p, tid, admin, map[string]any{"kind": "surface", "room_id": room.ID, "floor_material": "tile", "wall_material": "brick"}, 200)
	if s.Layout.Surfaces[room.ID] != (building.Surface{Floor: "tile", Wall: "brick"}) {
		t.Fatal("room finishes were not saved")
	}
	postInterior(t, p, tid, admin, map[string]any{"kind": "add", "item": "plant", "room_id": room.ID, "x": 2.5, "y": 2}, 200)
	if len(o.Layout.Furniture) != before+1 {
		t.Fatal("visual catalog did not add furniture")
	}
	added := o.Layout.Furniture[len(o.Layout.Furniture)-1]
	if !added.Added || added.Kind != "plant" {
		t.Fatal("added furniture metadata missing")
	}
	raw := bytes.Clone(a.store["building/"+tid])
	p.offices = map[string]*Office{}
	restarted := getSnapshot(t, p, tid, admin)
	if restarted.Layout.Surfaces[room.ID].Wall != "brick" || !bytes.Equal(raw, a.store["building/"+tid]) {
		t.Fatal("finish or catalog item lost after restart")
	}
	postInterior(t, p, tid, admin, map[string]any{"kind": "remove", "id": added.ID, "room_id": room.ID}, 200)
	if len(p.offices[tid].Layout.Furniture) != before {
		t.Fatal("added furniture removal failed")
	}
}
func TestInteriorEditsRejectUnsafeStaleAndFailedSavesAtomically(t *testing.T) {
	p, a, tid, admin, _, room := interiorSetup(t)
	o := p.offices[tid]
	id := o.Layout.Furniture[0].ID
	original := bytes.Clone(a.store["building/"+tid])
	for _, body := range []map[string]any{
		{"kind": "move", "id": id, "room_id": room.ID, "x": .5, "y": 2},
		{"kind": "move", "id": id, "room_id": room.ID, "x": 2.5, "y": 2},
		{"kind": "move", "id": id, "room_id": room.ID, "x": 11, "y": 11},
		{"kind": "add", "item": "elevator", "room_id": room.ID, "x": 2, "y": 2},
		{"kind": "surface", "room_id": room.ID, "wall_material": "remote-texture"},
		{"kind": "remove", "id": id, "room_id": room.ID},
		{"kind": "move", "id": id, "room_id": room.ID, "x": 1, "y": 5},
	} {
		postInterior(t, p, tid, admin, body, 400)
		if !bytes.Equal(original, a.store["building/"+tid]) {
			t.Fatal("rejected edit changed KV")
		}
	}
	postInterior(t, p, tid, admin, map[string]any{"kind": "move", "id": "missing", "room_id": room.ID, "x": 2, "y": 2}, 404)
	postInterior(t, p, tid, admin, map[string]any{"kind": "surface", "room_id": "missing", "floor_material": "tile"}, 404)
	postInterior(t, p, tid, admin, map[string]any{"revision": o.Building.Revision - 1, "kind": "surface", "room_id": room.ID, "floor_material": "tile"}, 409)
	a.failKV = true
	postInterior(t, p, tid, admin, map[string]any{"kind": "surface", "room_id": room.ID, "floor_material": "tile"}, 503)
	a.failKV = false
	if !bytes.Equal(original, a.store["building/"+tid]) || o.Building.Design != nil {
		t.Fatal("storage failure changed live design")
	}
	postInterior(t, p, tid, admin, map[string]any{"kind": "add", "item": "sofa", "room_id": room.ID, "x": 2, "y": 2}, 200)
	saved := bytes.Clone(a.store["building/"+tid])
	postInterior(t, p, tid, admin, map[string]any{"kind": "add", "item": "plant", "room_id": room.ID, "x": 3, "y": 2}, 400)
	if !bytes.Equal(saved, a.store["building/"+tid]) {
		t.Fatal("overlapping group persisted")
	}
}
func TestSchemaFourReadPreservesAllRoomFurnitureAndRawRecoveryInput(t *testing.T) {
	p, a, tid, admin, _, _ := interiorSetup(t)
	o := p.offices[tid]
	state := building.Clone(*o.Building)
	state.Schema = 4
	raw, _ := json.Marshal(buildingRecord{State: state})
	a.store["building/"+tid] = raw
	desks, rooms, objects := o.Layout.Desks, o.Layout.Rooms, o.Layout.Objects
	p.offices = map[string]*Office{}
	s := getSnapshot(t, p, tid, admin)
	if !bytes.Equal(raw, a.store["building/"+tid]) || !reflect.DeepEqual(desks, s.Layout.Desks) || !reflect.DeepEqual(rooms, s.Layout.Rooms) || !reflect.DeepEqual(objects, s.Layout.Objects) {
		t.Fatal("schema4 migration moved contents or rewrote recovery data")
	}
	if s.Layout.Building.Schema != building.Schema {
		t.Fatal("missing schema upgrade")
	}
}

func TestInteriorCASConflictAdoptsWinnerWithoutOverwritingDesign(t *testing.T) {
	p, a, tid, admin, _, room := interiorSetup(t)
	postInterior(t, p, tid, admin, map[string]any{"kind": "surface", "room_id": room.ID, "floor_material": "tile"}, 200)
	o := p.offices[tid]
	winner := building.Clone(*o.Building)
	winner.Revision++
	winner.Design.Surfaces[room.ID] = building.Surface{Floor: "slate", Wall: "stone"}
	a.store["building/"+tid], _ = json.Marshal(buildingRecord{State: winner})
	postInterior(t, p, tid, admin, map[string]any{"kind": "surface", "room_id": room.ID, "floor_material": "linen"}, 409)
	if o.Building.Revision != winner.Revision || o.Layout.Surfaces[room.ID].Floor != "slate" {
		t.Fatal("stale furnishing writer lost authoritative design")
	}
	postInterior(t, p, tid, admin, map[string]any{"kind": "surface", "room_id": room.ID, "floor_material": "linen"}, 200)
	if o.Layout.Surfaces[room.ID].Wall != "stone" {
		t.Fatal("saving one material overwrote the other finish")
	}
}
