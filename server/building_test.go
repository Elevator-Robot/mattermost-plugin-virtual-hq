package main

import (
	"bytes"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"reflect"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/Elevator-Robot/mattermost-plugin-virtual-hq/internal/building"
	"github.com/mattermost/mattermost/server/public/model"
	"github.com/mattermost/mattermost/server/public/plugin"
)

func modularSetup(t *testing.T) (*Plugin, *fakeAPI, string, string, string) {
	p, a, tid, alice, bob := setup(t)
	c := building.DefaultConfig()
	p.settings.Building = &c
	return p, a, tid, alice, bob
}
func TestModularGeometryAtRepresentativeSizes(t *testing.T) {
	for _, n := range []int{1, 4, 5, 20, 50, 100, 500} {
		t.Run(fmt.Sprint(n), func(t *testing.T) {
			s := building.New(building.DefaultConfig())
			people := []building.Occupant{}
			for i := range n {
				people = append(people, building.Occupant{ID: fmt.Sprintf("human-%04d", i), Kind: "human"})
			}
			if err := s.Reconcile(people); err != nil {
				t.Fatal(err)
			}
			l := compileBuilding(s, nil)
			if err := validateLayout(l); err != nil {
				t.Fatal(err)
			}
			for _, f := range l.Floors {
				if f.Spawn != (Point{16.5, 5.5}) {
					t.Fatal("elevator alignment changed")
				}
				found := false
				for _, o := range l.Objects {
					if o.Floor == f.ID && o.Kind == "elevator" {
						found = true
					}
				}
				if !found {
					t.Fatal("floor has no elevator")
				}
			}
		})
	}
}
func TestModularPersistenceConcurrencyFailureAndOffboarding(t *testing.T) {
	p, a, tid, alice, bob := modularSetup(t)
	s := getSnapshot(t, p, tid, alice)
	if s.Layout.Building == nil {
		t.Fatal("not modular")
	}
	before := bytes.Clone(a.store["building/"+tid])
	var wg sync.WaitGroup
	for range 8 {
		wg.Add(1)
		go func() {
			defer wg.Done()
			p.UserHasJoinedTeam(&plugin.Context{}, &model.TeamMember{TeamId: tid, UserId: alice}, nil)
		}()
	}
	wg.Wait()
	if !bytes.Equal(before, a.store["building/"+tid]) {
		t.Fatal("duplicate events changed persisted state")
	}
	p.offices = map[string]*Office{}
	after := getSnapshot(t, p, tid, alice)
	if !reflect.DeepEqual(s.Layout, after.Layout) {
		t.Fatal("restart changed layout")
	}
	o := p.offices[tid]
	old := building.Clone(*o.Building)
	a.failKV = true
	next := building.Clone(old)
	next.AddFloor(true)
	if p.saveBuilding(o, next) == nil {
		t.Fatal("failed storage accepted")
	}
	if !reflect.DeepEqual(*o.Building, old) {
		t.Fatal("failed write changed live building")
	}
	a.failKV = false
	delete(a.members, tid+"/"+bob)
	p.UserHasLeftTeam(&plugin.Context{}, &model.TeamMember{TeamId: tid, UserId: bob}, nil)
	if _, ok := o.Assignments[bob]; ok || o.Players[bob] != nil {
		t.Fatal("offboarding retained workstation")
	}
}
func TestModularCommandsRequireAdminRevisionAndSafeGeometry(t *testing.T) {
	p, _, tid, alice, bob := modularSetup(t)
	getSnapshot(t, p, tid, alice)
	path := "/api/office/" + tid + "/building"
	version := p.offices[tid].Building.Revision
	call(t, p, "POST", path, bob, map[string]any{"revision": version, "kind": "floor"}, 403)
	call(t, p, "POST", path, alice, map[string]any{"revision": version - 1, "kind": "floor"}, 409)
	call(t, p, "POST", path, alice, map[string]any{"revision": version, "kind": "floor"}, 200)
	version = p.offices[tid].Building.Revision
	call(t, p, "POST", path, alice, map[string]any{"revision": version, "kind": "remove", "id": "reception"}, 400)
	call(t, p, "GET", path, alice, nil, 200)
}
func TestModularSparseMigrationIsSimultaneous(t *testing.T) {
	p, a, tid, alice, bob := modularSetup(t)
	raw, _ := json.Marshal(map[string]int{alice: 2, bob: 7})
	a.store["desks/"+tid] = raw
	getSnapshot(t, p, tid, alice)
	o := p.offices[tid]
	if o.Assignments[alice] != 2 || o.Assignments[bob] != 7 {
		t.Fatal("legacy owners lost")
	}
	if err := o.Building.Validate(); err != nil {
		t.Fatal(err)
	}
	p.offices = map[string]*Office{}
	getSnapshot(t, p, tid, alice)
	if p.offices[tid].Assignments[alice] != 2 {
		t.Fatal("restart lost migration")
	}
}

func TestModularBrowserFixture(t *testing.T) {
	s := building.New(building.DefaultConfig())
	people := []building.Occupant{{ID: "alice", Kind: "human"}, {ID: "bob", Kind: "human"}, {ID: "charlie", Kind: "human"}, {ID: "dana", Kind: "human"}}
	if err := s.Reconcile(people); err != nil {
		t.Fatal(err)
	}
	s.AddFloor(true)
	s.Revision = 1
	payload := struct {
		Layout    Layout                         `json:"layout"`
		Catalog   map[string]building.Definition `json:"catalog"`
		Collision map[string][]string            `json:"collision"`
	}{compileBuilding(s, nil), building.Catalog, map[string][]string{}}
	for _, f := range payload.Layout.Floors {
		blocks := payload.Layout.colliders(f.ID)
		for y := range payload.Layout.Height {
			var row strings.Builder
			for x := range payload.Layout.Width {
				if walkableWithBlocks(payload.Layout, blocks, float64(x)+0.5, float64(y)+0.5) {
					row.WriteByte('1')
				} else {
					row.WriteByte('0')
				}
			}
			payload.Collision[f.ID] = append(payload.Collision[f.ID], row.String())
		}
	}
	raw, _ := json.MarshalIndent(payload, "", "  ")
	raw = append(raw, '\n')
	path := filepath.Join("..", "tests", "fixtures", "modular-office.json")
	if os.Getenv("UPDATE_MODULAR_FIXTURE") == "1" {
		if err := os.MkdirAll(filepath.Dir(path), 0755); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(path, raw, 0644); err != nil {
			t.Fatal(err)
		}
	}
	actual, err := os.ReadFile(path)
	if err != nil || !bytes.Equal(actual, raw) {
		t.Fatal("modular browser fixture is stale; regenerate with UPDATE_MODULAR_FIXTURE=1 go test ./server -run TestModularBrowserFixture")
	}
}

func TestModularAllCatalogOrientationsReachable(t *testing.T) {
	for kind, d := range building.Catalog {
		if kind == "hallway" || kind == "reception" {
			continue
		}
		for _, side := range []string{"left", "right"} {
			for _, mirror := range []bool{false, true} {
				t.Run(fmt.Sprintf("%s/%s/%t", kind, side, mirror), func(t *testing.T) {
					s := building.New(building.DefaultConfig())
					floor := s.AddFloor(true)
					id, err := s.Attach(floor, 1, side, kind, true)
					if err != nil {
						t.Fatal(err)
					}
					for i := range s.Tiles {
						if s.Tiles[i].ID == id {
							s.Tiles[i].Mirrored = mirror
						}
					}
					l := compileBuilding(s, nil)
					if err := validateLayout(l); err != nil {
						t.Fatalf("capacity%d: %v", d.Capacity, err)
					}
				})
			}
		}
	}
}

func TestModularRoster500AndElevatorTravel(t *testing.T) {
	p, a, tid, alice, _ := modularSetup(t)
	for i := len(a.users); i < 500; i++ {
		id := model.NewId()
		a.users[id] = &model.User{Id: id, Username: fmt.Sprintf("employee%d", i), Roles: "system_user"}
		a.members[tid+"/"+id] = true
	}
	s := getSnapshot(t, p, tid, alice)
	if len(s.Players) != 500 || len(s.Layout.Floors) < 16 {
		t.Fatal("paginated onboarding did not expand all floors")
	}
	o := p.offices[tid]
	q := o.Players[alice]
	q.Floor = s.Layout.Floors[0].ID
	q.X, q.Y = 16.5, 5.5
	target := s.Layout.Floors[len(s.Layout.Floors)-1]
	if err := p.act(o, q, Action{Kind: "floor", Target: target.ID}, time.Now()); err != nil {
		t.Fatal(err)
	}
	if q.Floor != target.ID {
		t.Fatal("elevator did not connect upper floor")
	}
	var stored buildingRecord
	if err := json.Unmarshal(a.store["building/"+tid], &stored); err != nil || len(stored.State.Assignments) != 500 {
		t.Fatal("layout and owners not stored together")
	}
}

func TestModularCASConflictReloadsAuthority(t *testing.T) {
	p, _, tid, alice, _ := modularSetup(t)
	getSnapshot(t, p, tid, alice)
	o := p.offices[tid]
	state := building.Clone(*o.Building)
	stale := &Office{TeamID: tid, Building: &state, buildingRaw: bytes.Clone(o.buildingRaw), Players: map[string]*Player{}}
	winner := building.Clone(state)
	winner.AddFloor(true)
	if err := p.saveBuilding(o, winner); err != nil {
		t.Fatal(err)
	}
	loser := building.Clone(state)
	loser.AddFloor(true)
	if err := p.saveBuilding(stale, loser); !errors.Is(err, errBuildingConflict) {
		t.Fatalf("expected conflict: %v", err)
	}
	if !reflect.DeepEqual(stale.Building, o.Building) {
		t.Fatal("stale writer did not adopt authoritative record")
	}
	next := building.Clone(*stale.Building)
	next.Floors[0].Name = "Renamed after retry"
	if err := p.saveBuilding(stale, next); err != nil {
		t.Fatal("CAS did not recover", err)
	}
}

func TestModularPreservesCustomLegacyWingAndBoundaries(t *testing.T) {
	p, a, tid, alice, bob := modularSetup(t)
	custom := starterLayout(4)
	custom.Expansion = nil
	custom.Name = "Hand crafted"
	raw, _ := json.Marshal(custom)
	a.store["layout/"+tid] = raw
	owners, _ := json.Marshal(map[string]int{alice: 1, bob: 2})
	a.store["desks/"+tid] = owners
	s := getSnapshot(t, p, tid, alice)
	if p.offices[tid].Legacy == nil || p.offices[tid].Legacy.Name != custom.Name {
		t.Fatal("custom layout lost")
	}
	if s.Players[0].DeskID != 1 || s.Players[1].DeskID != 2 {
		t.Fatal("legacy workstation IDs changed")
	}
	if walkable(s.Layout, "hq", float64(custom.Width)-0.5, 10.5) {
		t.Fatal("legacy outer boundary moved")
	}
	if !bytes.Equal(raw, a.store["layout/"+tid]) || !bytes.Equal(owners, a.store["desks/"+tid]) {
		t.Fatal("legacy backup keys overwritten")
	}
	t.Run("long floor identifiers", func(t *testing.T) {
		p, a, tid, alice, _ := modularSetup(t)
		longID := "legacy-" + strings.Repeat("x", 55)
		custom.Floors[0].ID = longID
		for i := range custom.Rooms {
			custom.Rooms[i].Floor = longID
		}
		for i := range custom.Objects {
			custom.Objects[i].Floor = longID
		}
		for i := range custom.Desks {
			custom.Desks[i].Floor = longID
		}
		data, _ := json.Marshal(custom)
		a.store["layout/"+tid] = data
		converted := getSnapshot(t, p, tid, alice)
		if converted.Layout.Floors[0].ID != longID {
			t.Fatal("valid legacy floor identifier lost")
		}
	})
}

func TestModularOccupiedRoomsAndVisitingFloorCannotDisappear(t *testing.T) {
	p, _, tid, alice, _ := modularSetup(t)
	getSnapshot(t, p, tid, alice)
	o := p.offices[tid]
	state := building.Clone(*o.Building)
	floor := state.AddFloor(false)
	if err := p.saveBuilding(o, state); err != nil {
		t.Fatal(err)
	}
	q := o.Players[alice]
	q.Floor, q.X, q.Y, q.Viewing = floor, 16.5, 5.5, true
	if err := p.refreshRoster(o); err != nil {
		t.Fatal(err)
	}
	found := false
	for _, f := range o.Building.Floors {
		found = found || f.ID == floor
	}
	if !found {
		t.Fatal("removed a floor containing a visitor")
	}
	q.Floor, q.X, q.Y, q.Viewing = "hq", 16.5, 5.5, false
	if err := p.refreshRoster(o); err != nil {
		t.Fatal(err)
	}
	for _, f := range o.Building.Floors {
		if f.ID == floor {
			t.Fatal("unused automatic upper floor survived")
		}
	}
	for _, tile := range o.Building.Tiles {
		if len(tile.DeskIDs) > 0 {
			next := building.Clone(*o.Building)
			if err := next.Remove(tile.ID); err == nil {
				t.Fatal("occupied office removed")
			}
		}
	}
	q.Floor, q.X, q.Y, q.Viewing = "hq", 16.5, 5.5, true
	tail := building.Clone(*o.Building)
	tail.Floors[0].Bays = 5
	if err := p.saveBuilding(o, tail); err != nil {
		t.Fatal(err)
	}
	if err := p.refreshRoster(o); err != nil {
		t.Fatal(err)
	}
	if o.Building.Floors[0].Bays != 2 {
		t.Fatal("a visitor near reception pinned an unused hallway tail")
	}
}

type partialRosterFailure struct{ *fakeAPI }

func (a partialRosterFailure) GetUsersInTeam(tid string, page, size int) ([]*model.User, *model.AppError) {
	if page == 1 {
		return nil, denied()
	}
	return a.fakeAPI.GetUsersInTeam(tid, page, size)
}
func TestModularPartialMembershipFetchCannotOffboardPeople(t *testing.T) {
	p, a, tid, alice, _ := modularSetup(t)
	getSnapshot(t, p, tid, alice)
	o := p.offices[tid]
	before := building.Clone(*o.Building)
	for range 250 {
		id := model.NewId()
		a.users[id] = &model.User{Id: id, Username: "new", Roles: "system_user"}
		a.members[tid+"/"+id] = true
	}
	p.API = partialRosterFailure{a}
	if err := p.refreshRoster(o); err == nil {
		t.Fatal("partial membership fetch accepted")
	}
	if !reflect.DeepEqual(before, *o.Building) {
		t.Fatal("partial fetch mutated authoritative state")
	}
	p.API = a
	if err := p.refreshRoster(o); err != nil {
		t.Fatal("reconciliation did not recover", err)
	}
	if len(o.Assignments) != 252 {
		t.Fatal("recovered reconciliation missed employees")
	}
}

func TestModularRecordSurvivesChangedDefaultsAndStaleLegacyKeys(t *testing.T) {
	p, a, tid, alice, _ := modularSetup(t)
	before := getSnapshot(t, p, tid, alice)
	a.store["layout/"+tid] = []byte("obsolete invalid legacy recovery data")
	a.store["desks/"+tid] = []byte("obsolete invalid legacy recovery data")
	p.settings.Building = nil
	p.offices = map[string]*Office{}
	after := getSnapshot(t, p, tid, alice)
	if !reflect.DeepEqual(before.Layout, after.Layout) {
		t.Fatal("recovery keys or new-office defaults overrode building state")
	}
}

func TestModularGrowthPreservesUnchangedMovementRoutes(t *testing.T) {
	p, _, tid, alice, _ := modularSetup(t)
	getSnapshot(t, p, tid, alice)
	o := p.offices[tid]
	q := o.Players[alice]
	q.Floor, q.X, q.Y = "hq", 16.5, 5.5
	q.path = []Point{{16.5, 6.5}, {16.5, 7.5}}
	q.Posture = "walking"
	next := building.Clone(*o.Building)
	next.AddFloor(true)
	if err := p.saveBuilding(o, next); err != nil {
		t.Fatal(err)
	}
	if len(q.path) != 2 || q.X != 16.5 || q.Y != 5.5 {
		t.Fatal("unrelated growth interrupted movement")
	}
}

func TestModularAdministratorRoomAndAssignmentWorkflow(t *testing.T) {
	p, _, tid, alice, _ := modularSetup(t)
	getSnapshot(t, p, tid, alice)
	o := p.offices[tid]
	path := "/api/office/" + tid + "/building"
	command := func(body map[string]any, status int) {
		t.Helper()
		body["revision"] = o.Building.Revision
		call(t, p, "POST", path, alice, body, status)
	}
	command(map[string]any{"kind": "attach", "floor": "hq", "bay": 1, "side": "right", "type": "empty"}, 200)
	tile := o.Building.Tiles[len(o.Building.Tiles)-1]
	command(map[string]any{"kind": "rename", "id": tile.ID, "name": "Quiet nook"}, 200)
	if err := p.refreshRoster(o); err != nil {
		t.Fatal(err)
	}
	found := false
	for _, room := range o.Building.Tiles {
		found = found || room.Name == "Quiet nook"
	}
	if !found {
		t.Fatal("reconciliation overwrote manual customization")
	}
	command(map[string]any{"kind": "replace", "id": tile.ID, "type": "individual", "mirrored": true}, 200)
	tile = o.Building.Tiles[len(o.Building.Tiles)-1]
	if !tile.Mirrored {
		t.Fatal("replacement orientation lost")
	}
	old := o.Assignments[alice]
	command(map[string]any{"kind": "assign", "user_id": alice, "desk_id": tile.DeskIDs[0]}, 200)
	command(map[string]any{"kind": "remove", "id": tile.ID}, 400)
	command(map[string]any{"kind": "assign", "user_id": alice, "desk_id": old}, 200)
	command(map[string]any{"kind": "remove", "id": tile.ID}, 200)
	command(map[string]any{"kind": "extend", "floor": "hq"}, 400)
	command(map[string]any{"kind": "rename", "id": "hq", "name": "Groundwork"}, 200)
	command(map[string]any{"kind": "policy", "config": building.Config{FloorCapacity: 1, HallwayBays: 2, OfficeType: "shared"}}, 400)
}

func TestModularSharedSeatingAndCoffeeRemainInteractive(t *testing.T) {
	p, _, tid, alice, _ := modularSetup(t)
	getSnapshot(t, p, tid, alice)
	o := p.offices[tid]
	q := o.Players[alice]
	var chair Object
	for _, object := range o.Layout.Objects {
		if object.Kind == "chair" && object.Room == "conference" {
			chair = object
			break
		}
	}
	if chair.Seat == nil {
		t.Fatal("meeting room has no interactive chair")
	}
	q.Floor, q.X, q.Y = "hq", chair.Seat.X, chair.Seat.Y+1
	now := time.Now()
	if err := p.act(o, q, Action{Kind: "sit", Target: chair.ID}, now); err != nil {
		t.Fatal(err)
	}
	for i := range 20 {
		p.advance(o, now.Add(time.Duration(i)*100*time.Millisecond), 0.1)
	}
	if q.Posture != "sitting" {
		t.Fatal("meeting chair did not seat character")
	}
	for _, object := range o.Layout.Objects {
		if object.Kind == "coffee" {
			q.Floor, q.X, q.Y = object.Floor, object.X+object.W/2, object.Y+object.H+1
			if err := p.act(o, q, Action{Kind: "coffee"}, now); err != nil {
				t.Fatal(err)
			}
			return
		}
	}
	t.Fatal("breakroom has no coffee interaction")
}

func TestModularWorkspacesRemainNavigableWithEveryDeskOccupied(t *testing.T) {
	for _, kind := range []string{"individual", "shared", "open"} {
		for _, side := range []string{"left", "right"} {
			t.Run(kind+"/"+side, func(t *testing.T) {
				state := building.New(building.DefaultConfig())
				floor := state.AddFloor(true)
				if _, err := state.Attach(floor, 1, side, kind, true); err != nil {
					t.Fatal(err)
				}
				layout := compileBuilding(state, nil)
				o := &Office{Layout: layout, Players: map[string]*Player{}}
				for _, desk := range layout.Desks {
					id := fmt.Sprintf("occupant-%d", desk.ID)
					o.Players[id] = &Player{UserID: id, DeskID: desk.ID, Floor: desk.Floor, X: desk.Seat.X, Y: desk.Seat.Y, Posture: "sitting"}
				}
				for id, q := range o.Players {
					if len(findOfficePath(o, q, layout.Floors[0].Spawn)) == 0 {
						t.Fatalf("%s trapped by seated coworkers", id)
					}
				}
			})
		}
	}
}

func TestCompactRoomsHugCorridorAndBlockUnusedBaySpace(t *testing.T) {
	for _, kind := range []string{"individual", "shared", "open", "meeting", "break", "empty"} {
		for _, side := range []string{"left", "right"} {
			for _, mirrored := range []bool{false, true} {
				t.Run(fmt.Sprintf("%s/%s/mirrored=%v", kind, side, mirrored), func(t *testing.T) {
					state := building.New(building.DefaultConfig())
					floor := state.AddFloor(true)
					id, err := state.Attach(floor, 1, side, kind, true)
					if err != nil {
						t.Fatal(err)
					}
					for i := range state.Tiles {
						if state.Tiles[i].ID == id {
							state.Tiles[i].Mirrored = mirrored
						}
					}
					layout := compileBuilding(state, nil)
					if err := validateLayout(layout); err != nil {
						t.Fatal(err)
					}
					d := building.Catalog[kind]
					var room Room
					for _, r := range layout.Rooms {
						if (r.ID == "engineering" && side == "left") || (r.ID == "project" && side == "right") {
							room = r
						}
					}
					if room.W != d.Width || room.H != d.Height ||
						(side == "left" && room.X+room.W != 14) || (side == "right" && room.X != 18) {
						t.Fatalf("room is not compact and corridor-aligned: %+v", room)
					}
					o := &Office{Layout: layout, Players: map[string]*Player{}}
					for _, desk := range layout.Desks {
						name := fmt.Sprintf("occupant-%d", desk.ID)
						o.Players[name] = &Player{UserID: name, Floor: desk.Floor, X: desk.Seat.X, Y: desk.Seat.Y, Posture: "sitting"}
					}
					for name, q := range o.Players {
						if len(findOfficePath(o, q, layout.Floors[0].Spawn)) == 0 {
							t.Fatalf("%s cannot leave compact room", name)
						}
					}
					for y := 17; y < 25; y++ {
						for x := 1; x < 31; x++ {
							inside := x >= room.X && x < room.X+room.W && y >= room.Y && y < room.Y+room.H
							corridor := x >= 14 && x < 18
							if !inside && !corridor && walkable(layout, floor, float64(x)+0.5, float64(y)+0.5) {
								t.Fatalf("unused bay margin is walkable at %d,%d", x, y)
							}
						}
					}
				})
			}
		}
	}
}
