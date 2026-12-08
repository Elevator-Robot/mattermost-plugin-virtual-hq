package main

import (
	"bytes"
	"encoding/json"
	"fmt"
	"reflect"
	"testing"

	"github.com/Elevator-Robot/mattermost-plugin-virtual-hq/internal/building"
)

func TestSchemaTwoRoomsStayPutUntilExplicitBlockEdit(t *testing.T) {
	p, a, tid, alice, bob := modularSetup(t)
	getSnapshot(t, p, tid, alice)
	legacy := building.Clone(*p.offices[tid].Building)
	for i := range legacy.Tiles {
		tile := &legacy.Tiles[i]
		tile.Grid = false
		tile.Width = 0
		tile.Height = 0
		tile.RoomID = ""
		if !tile.Protected {
			tile.Bay = 1
		}
		tile.X = 0
		if tile.Side == "right" {
			tile.X = 18
		}
		tile.Y = 7 + tile.Bay*building.BayStep
	}
	legacy.Floors[0].Bays = 2
	legacy.RefreshFoundation()
	expected := compileBuilding(legacy, nil)
	legacy.Schema = 2
	raw, err := json.Marshal(buildingRecord{State: legacy})
	if err != nil {
		t.Fatal(err)
	}
	a.store["building/"+tid] = raw
	p.offices = map[string]*Office{}
	got := getSnapshot(t, p, tid, alice)
	if !reflect.DeepEqual(expected.Rooms, got.Layout.Rooms) || !reflect.DeepEqual(expected.Desks, got.Layout.Desks) {
		t.Fatal("schema migration silently moved an existing room")
	}
	if !bytes.Equal(raw, a.store["building/"+tid]) {
		t.Fatal("read-only schema upgrade rewrote the recovery input")
	}
	path := "/api/office/" + tid + "/building"
	call(t, p, "POST", path, bob, map[string]any{"revision": got.Layout.Version, "kind": "compact", "floor": "hq"}, 403)
	call(t, p, "POST", path, alice, map[string]any{"revision": got.Layout.Version - 1, "kind": "compact", "floor": "hq"}, 409)
	call(t, p, "POST", path, alice, map[string]any{"revision": got.Layout.Version, "kind": "compact", "floor": "hq"}, 200)
	var record buildingRecord
	if json.Unmarshal(a.store["building/"+tid], &record) != nil || record.State.Schema != building.Schema {
		t.Fatal("explicit edit did not persist the new block schema")
	}
	if !reflect.DeepEqual(legacy.Assignments, record.State.Assignments) {
		t.Fatal("packing changed owners")
	}
	p.offices = map[string]*Office{}
	after := getSnapshot(t, p, tid, alice)
	if after.Layout.Building.Schema != building.Schema {
		t.Fatal("edited blocks did not survive restart")
	}
	for _, player := range after.Players {
		desk := deskFor(p.offices[tid], player.DeskID)
		if player.X != desk.Seat.X || player.Y != desk.Seat.Y {
			t.Fatal("displaced character did not return safely")
		}
	}
}

func TestRoomBlockContentGeometryAndDoorReachability(t *testing.T) {
	for _, count := range []int{1, 2, 3, 4, 5, 6, 8, 12, 24} {
		for _, rotation := range []int{0, 90, 180, 270} {
			for _, side := range []string{"left", "right"} {
				t.Run(fmt.Sprintf("%d/%d/%s", count, rotation, side), func(t *testing.T) {
					config := building.DefaultConfig()
					config.HallwayBays = 12
					s := building.New(config)
					s.AddFloor(true)
					s.Floors[0].Bays = 12
					s.RefreshFoundation()
					id, err := s.Place("hq", side, "shared", 25, building.RoomSpec{DeskCount: count, Rotation: rotation})
					if err != nil {
						// A tall office rotated across the hallway envelope
						// cannot fit. It must be rejected, never silently clipped.
						if count > 6 && rotation%180 != 0 {
							return
						}
						t.Fatal(err)
					}
					l := compileBuilding(s, nil)
					if err = validateLayout(l); err != nil {
						t.Fatal(err)
					}
					for _, desk := range l.Desks {
						if len(findPath(l, desk.Floor, Point{16.5, 5.5}, desk.Seat)) == 0 {
							t.Fatalf("desk %d in block %s unreachable", desk.ID, id)
						}
					}
				})
			}
		}
	}
}

func TestPackedRoomBlockGeometry(t *testing.T) {
	s := building.New(building.DefaultConfig())
	s.AddFloor(true)
	for _, kind := range []string{"individual", "shared", "open"} {
		for _, side := range []string{"left", "right"} {
			bay := len(s.Tiles) / 2
			if _, err := s.Attach("hq", bay, side, kind, true); err != nil {
				t.Fatal(err)
			}
		}
	}
	if err := s.Compact("hq"); err != nil {
		t.Fatal(err)
	}
	if err := s.Validate(); err != nil {
		t.Fatal(err)
	}
	if err := validateLayout(compileBuilding(s, nil)); err != nil {
		t.Fatal(err)
	}
}
