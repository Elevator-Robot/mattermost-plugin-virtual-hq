// Package building is the host-independent, deterministic office provisioning core.
// It does not import Mattermost, rendering, HTTP, or persistence APIs.
package building

import (
	"encoding/json"
	"errors"
	"fmt"
	"reflect"
	"sort"
)

const Schema = 5

// Maximum bay envelope, not the footprint of every room. Catalog rooms fit
// inside this stable attachment grid and the compiler aligns them to the hall.
const RoomWidth = 14
const RoomHeight = 10
const BayStep = RoomHeight - 1 // adjacent architectural modules share one wall

type Point struct {
	X int `json:"x"`
	Y int `json:"y"`
}
type Rect struct {
	X int `json:"x"`
	Y int `json:"y"`
	W int `json:"w"`
	H int `json:"h"`
}
type Connection struct {
	Side   string `json:"side"`
	Offset int    `json:"offset"`
	Width  int    `json:"width"`
}
type Furnishing struct {
	Kind  string  `json:"kind"`
	Label string  `json:"label"`
	X     float64 `json:"x"`
	Y     float64 `json:"y"`
	W     float64 `json:"w"`
	H     float64 `json:"h"`
	Solid bool    `json:"solid"`
}
type Definition struct {
	ID               string       `json:"id"`
	Name             string       `json:"name"`
	Width            int          `json:"width"`
	Height           int          `json:"height"`
	Style            string       `json:"style"`
	Capacity         int          `json:"capacity"`
	EmployeeCapacity int          `json:"employee_capacity"`
	Rotations        []int        `json:"rotations"`
	Mirror           bool         `json:"mirror"`
	Desks            []Point      `json:"desks"`
	Objects          []Furnishing `json:"objects"`
	Connections      []Connection `json:"connections"`
	Boundaries       []Rect       `json:"boundaries"`
	Walkable         []Rect       `json:"walkable"`
	Assets           []string     `json:"assets"`
	Behavior         string       `json:"behavior"`
}
type Config struct {
	FloorCapacity int    `json:"floor_capacity"`
	HallwayBays   int    `json:"hallway_bays"`
	OfficeType    string `json:"office_type"`
}

func DefaultConfig() Config { return Config{32, 6, "shared"} }
func (c Config) Validate() error {
	d, ok := Catalog[c.OfficeType]
	if c.FloorCapacity < 1 || c.FloorCapacity > 128 || c.HallwayBays < 2 || c.HallwayBays > 12 || !ok || d.Capacity < 1 || c.FloorCapacity < d.Capacity {
		return errors.New("use floor capacity 1–128, hallway bays 2–12 and a workstation room type")
	}
	// Two permanent shared facilities occupy the first bay.
	if c.FloorCapacity > (c.HallwayBays-1)*2*d.Capacity {
		return errors.New("floor capacity exceeds configured hallway workstation capacity")
	}
	return nil
}

type Floor struct {
	ID      string `json:"id"`
	Name    string `json:"name"`
	Bays    int    `json:"bays"`
	Manual  bool   `json:"manual"`
	HallEnd int    `json:"hall_end"`
}
type Tile struct {
	ID        string `json:"id"`
	Type      string `json:"type"`
	Floor     string `json:"floor"`
	Bay       int    `json:"bay"`
	Side      string `json:"side"`
	Name      string `json:"name"`
	Manual    bool   `json:"manual"`
	DeskIDs   []int  `json:"desk_ids"`
	Protected bool   `json:"protected"`
	X         int    `json:"x"`
	Y         int    `json:"y"`
	Rotation  int    `json:"rotation"`
	Mirrored  bool   `json:"mirrored"`
	Grid      bool   `json:"grid,omitempty"`
	Width     int    `json:"width,omitempty"`
	Height    int    `json:"height,omitempty"`
	RoomID    string `json:"room_id,omitempty"`
}
type Workstation struct {
	ID    int    `json:"id"`
	Floor string `json:"floor"`
	Tile  string `json:"tile"`
}
type Foundation struct {
	ID          string            `json:"id"`
	Type        string            `json:"type"`
	Floor       string            `json:"floor"`
	X           int               `json:"x"`
	Y           int               `json:"y"`
	Width       int               `json:"width"`
	Height      int               `json:"height"`
	Connections map[string]string `json:"connections"`
}

// Occupant identity is provider-neutral; agent occupants need not be MM users.
type Occupant struct {
	ID   string `json:"id"`
	Kind string `json:"kind"`
}
type State struct {
	Schema      int                 `json:"schema"`
	Revision    int                 `json:"revision"`
	Config      Config              `json:"config"`
	Floors      []Floor             `json:"floors"`
	Tiles       []Tile              `json:"tiles"`
	External    []Workstation       `json:"external,omitempty"`
	Assignments map[string]int      `json:"assignments"`
	Occupants   map[string]Occupant `json:"occupants"`
	NextDesk    int                 `json:"next_desk"`
	NextTile    int                 `json:"next_tile"`
	NextFloor   int                 `json:"next_floor"`
	Foundation  []Foundation        `json:"foundation"`
	Design      *Design             `json:"design,omitempty"`
}

func New(c Config) State {
	return State{Schema: Schema, Config: c, Assignments: map[string]int{}, Occupants: map[string]Occupant{}, NextDesk: 1, NextTile: 1, NextFloor: 1}
}
func Clone(s State) State {
	raw, _ := json.Marshal(s)
	var out State
	_ = json.Unmarshal(raw, &out)
	return out
}
func (s *State) AddFloor(manual bool) string {
	id := fmt.Sprintf("floor-%d", s.NextFloor)
	if s.NextFloor == 1 {
		id = "hq"
	}
	s.NextFloor++
	s.Floors = append(s.Floors, Floor{ID: id, Name: fmt.Sprintf("Floor %02d", s.NextFloor-1), Bays: 1, Manual: manual})
	_, _ = s.Attach(id, 0, "left", "meeting", true)
	_, _ = s.Attach(id, 0, "right", "break", true)
	for i := range s.Tiles {
		if s.Tiles[i].Floor == id {
			s.Tiles[i].Protected = true
		}
	}
	_ = s.Compact(id)
	s.RefreshFoundation()
	return id
}
func (s *State) Attach(floor string, bay int, side, kind string, manual bool) (string, error) {
	d, ok := Catalog[kind]
	if !ok || kind == "hallway" || kind == "reception" || bay < 0 || bay >= s.Config.HallwayBays || (side != "left" && side != "right") {
		return "", errors.New("invalid room or hallway connection")
	}
	fi := -1
	for i, f := range s.Floors {
		if f.ID == floor {
			fi = i
		}
	}
	if fi < 0 {
		return "", errors.New("floor not found")
	}
	for _, t := range s.Tiles {
		if t.Floor == floor && t.Bay == bay && t.Side == side {
			return "", errors.New("connection occupied")
		}
	}
	capacity := 0
	for _, t := range s.Tiles {
		if t.Floor == floor {
			capacity += len(t.DeskIDs)
		}
	}
	if capacity+d.Capacity > s.Config.FloorCapacity {
		return "", errors.New("floor workstation capacity reached")
	}
	id := fmt.Sprintf("module-%d", s.NextTile)
	s.NextTile++
	t := Tile{ID: id, Type: kind, Floor: floor, Bay: bay, Side: side, Name: d.Name, Manual: manual, DeskIDs: []int{}}
	t.Y = 7 + bay*BayStep
	if side == "right" {
		t.X = 18
	}
	for _, other := range s.Tiles {
		if other.Floor == floor && Overlap(Bounds(t), Bounds(other)) {
			return "", errors.New("room overlaps an occupied block")
		}
	}
	for range d.Capacity {
		t.DeskIDs = append(t.DeskIDs, s.NextDesk)
		s.NextDesk++
	}
	s.Tiles = append(s.Tiles, t)
	s.Floors[fi].Bays = max(s.Floors[fi].Bays, bay+1)
	s.RefreshFoundation()
	return id, nil
}
func (s State) Workstations() []Workstation {
	out := append([]Workstation{}, s.External...)
	for _, t := range s.Tiles {
		for _, id := range t.DeskIDs {
			out = append(out, Workstation{id, t.Floor, t.ID})
		}
	}
	sort.Slice(out, func(i, j int) bool { return out[i].ID < out[j].ID })
	return out
}
func (s *State) Remove(id string) error {
	for i, t := range s.Tiles {
		if t.ID == id {
			if t.Protected {
				return errors.New("shared foundation facilities are protected")
			}
			for _, desk := range s.Assignments {
				for _, d := range t.DeskIDs {
					if d == desk {
						return errors.New("occupied rooms cannot be removed")
					}
				}
			}
			s.Tiles = append(s.Tiles[:i], s.Tiles[i+1:]...)
			s.RefreshFoundation()
			return nil
		}
	}
	return errors.New("room not found; reception and elevator are permanent")
}
func (s *State) Reconcile(eligible []Occupant) error {
	if err := s.Config.Validate(); err != nil {
		return err
	}
	valid := map[string]Occupant{}
	for _, o := range eligible {
		if o.ID == "" || (o.Kind != "human" && o.Kind != "agent") {
			return errors.New("invalid occupant")
		}
		if previous, ok := valid[o.ID]; ok && previous.Kind != o.Kind {
			return errors.New("occupant identity collision; namespace provider IDs")
		}
		valid[o.ID] = o
	}
	available := map[int]bool{}
	for _, w := range s.Workstations() {
		available[w.ID] = true
	}
	used := map[int]bool{}
	keys := []string{}
	for id := range valid {
		keys = append(keys, id)
	}
	sort.Strings(keys)
	for id := range s.Assignments {
		if _, ok := valid[id]; !ok {
			delete(s.Assignments, id)
			delete(s.Occupants, id)
		}
	}
	for _, id := range keys {
		d := s.Assignments[id]
		if d > 0 && available[d] && !used[d] {
			used[d] = true
		} else {
			delete(s.Assignments, id)
		}
	}
	for _, id := range keys {
		s.Occupants[id] = valid[id]
		if s.Assignments[id] > 0 {
			continue
		}
		for {
			for _, w := range s.Workstations() {
				if !used[w.ID] {
					s.Assignments[id] = w.ID
					used[w.ID] = true
					break
				}
			}
			if s.Assignments[id] > 0 {
				break
			}
			attached := false
			for _, f := range s.Floors {
				for _, side := range []string{"left", "right"} {
					if err := s.AttachAvailable(f.ID, side, s.Config.OfficeType); err == nil {
						attached = true
						break
					}
				}
				if attached {
					break
				}
			}
			if !attached {
				s.AddFloor(false)
			}
		}
	}
	if len(s.Floors) == 0 {
		s.AddFloor(false)
	}
	// Remove only empty generated offices; manual rooms and shared facilities stay.
	for i := len(s.Tiles) - 1; i >= 0; i-- {
		t := s.Tiles[i]
		if !t.Manual {
			occupied := false
			for _, d := range t.DeskIDs {
				occupied = occupied || used[d]
			}
			if !occupied {
				s.Tiles = append(s.Tiles[:i], s.Tiles[i+1:]...)
			}
		}
	}
	for i := len(s.Floors) - 1; i >= 0; i-- {
		f := &s.Floors[i]
		bays := 1
		hasOffice := false
		manual := false
		for _, t := range s.Tiles {
			if t.Floor == f.ID {
				bays = max(bays, RequiredBays(t))
				hasOffice = hasOffice || len(t.DeskIDs) > 0
				manual = manual || (t.Manual && !t.Protected)
			}
		}
		f.Bays = bays
		if i > 0 && !f.Manual && !hasOffice && !manual {
			fid := f.ID
			tiles := s.Tiles[:0]
			for _, t := range s.Tiles {
				if t.Floor != fid {
					tiles = append(tiles, t)
				}
			}
			s.Tiles = tiles
			s.Floors = append(s.Floors[:i], s.Floors[i+1:]...)
		}
	}
	s.RefreshFoundation()
	return nil
}

// The permanent backbone is persisted as architectural modules too. Its sockets
// are deterministic; side rooms remain the only freely placeable components.
func (s *State) RefreshFoundation() {
	out := []Foundation{}
	for fi := range s.Floors {
		f := &s.Floors[fi]
		end := 7
		bays := 1
		for _, t := range s.Tiles {
			if t.Floor == f.ID {
				b := Bounds(t)
				end = max(end, b.Y+b.H-1)
				bays = max(bays, RequiredBays(t))
			}
		}
		f.Bays, f.HallEnd = bays, end
		reception := f.ID + "-reception"
		hall := func(bay int) string { return fmt.Sprintf("%s-hall-%d", f.ID, bay) }
		out = append(out, Foundation{reception, "reception", f.ID, 10, 0, 12, 8, map[string]string{"bottom": hall(0)}})
		for bay := 0; bay < f.Bays; bay++ {
			links := map[string]string{}
			if bay == 0 {
				links["top"] = reception
			} else {
				links["top"] = hall(bay - 1)
			}
			if bay+1 < f.Bays {
				links["bottom"] = hall(bay + 1)
			}
			for _, t := range s.Tiles {
				if t.Floor == f.ID && t.Bay == bay {
					key := t.Side
					if _, exists := links[key]; exists {
						key += "-" + t.ID
					}
					links[key] = t.ID
				}
			}
			start := 7 + bay*BayStep
			out = append(out, Foundation{hall(bay), "hallway", f.ID, 13, start, 6, min(RoomHeight, end-start+1), links})
		}
	}
	s.Foundation = out
}

func (s State) Validate() error {
	if err := s.Design.Validate(); err != nil {
		return err
	}
	if s.Schema != Schema || s.Assignments == nil || s.Occupants == nil {
		return errors.New("invalid building schema")
	}
	if err := s.Config.Validate(); err != nil {
		return err
	}
	floors := map[string]bool{}
	bays := map[string]int{}
	slots := map[string]bool{}
	ids := map[string]bool{}
	desks := map[int]bool{}
	maxFloor, maxTile := 0, 0
	for _, f := range s.Floors {
		if f.ID == "" || floors[f.ID] || f.Bays < 1 || f.Bays > s.Config.HallwayBays || len(f.Name) > 60 || f.HallEnd < 7 || f.HallEnd > 7+s.Config.HallwayBays*BayStep {
			return errors.New("invalid floor")
		}
		floors[f.ID] = true
		bays[f.ID] = f.Bays
		n := 1
		if f.ID != "hq" {
			if _, err := fmt.Sscanf(f.ID, "floor-%d", &n); err != nil || n < 1 {
				return errors.New("invalid generated floor identifier")
			}
		}
		maxFloor = max(maxFloor, n)
	}
	for _, f := range s.Floors {
		for _, kind := range []string{"meeting", "break"} {
			found := false
			for _, t := range s.Tiles {
				if t.Floor == f.ID && t.Type == kind && t.Protected {
					found = true
				}
			}
			if !found {
				return errors.New("missing shared floor foundation")
			}
		}
	}
	for _, w := range s.External {
		if w.ID < 1 || desks[w.ID] {
			return errors.New("duplicate external workstation")
		}
		desks[w.ID] = true
	}
	for _, t := range s.Tiles {
		var sequence int
		if _, err := fmt.Sscanf(t.ID, "module-%d", &sequence); err != nil || sequence < 1 {
			return errors.New("invalid module identifier")
		}
		maxTile = max(maxTile, sequence)
		d, shapeErr := DefinitionFor(t)
		_, ok := Catalog[t.Type]
		key := fmt.Sprintf("%s/%d/%s", t.Floor, t.Bay, t.Side)
		x := 0
		if t.Side == "right" {
			x = 18
		}
		legacyInvalid := !t.Grid && (slots[key] || t.X != x || t.Y != 7+t.Bay*BayStep || t.Rotation != 0 || t.Width != 0 || t.Height != 0)
		if !ok || shapeErr != nil || t.Type == "hallway" || t.Type == "reception" || !floors[t.Floor] || ids[t.ID] || legacyInvalid || t.Bay < 0 || t.Bay >= bays[t.Floor] || (t.Side != "left" && t.Side != "right") || len(t.DeskIDs) != d.Capacity || len(t.Name) > 60 || (t.Mirrored && !d.Mirror) {
			return errors.New("invalid tile")
		}
		if t.Grid {
			if t.Bay != (t.Y-7)/BayStep {
				return errors.New("invalid block anchor")
			}
			if err := s.CheckBlock(t); err != nil {
				return err
			}
		}
		ids[t.ID] = true
		slots[key] = true
		for _, id := range t.DeskIDs {
			if id < 1 || desks[id] || id >= s.NextDesk {
				return errors.New("invalid workstation ID")
			}
			desks[id] = true
		}
	}
	used := map[int]bool{}
	for id, d := range s.Assignments {
		o, ok := s.Occupants[id]
		if !desks[d] || used[d] || !ok || o.ID != id || (o.Kind != "human" && o.Kind != "agent") {
			return errors.New("invalid workstation assignment")
		}
		used[d] = true
	}
	if len(s.Assignments) != len(s.Occupants) {
		return errors.New("unassigned occupant")
	}
	for _, f := range s.Floors {
		capacity := 0
		for _, t := range s.Tiles {
			if t.Floor == f.ID {
				capacity += len(t.DeskIDs)
			}
		}
		if capacity > s.Config.FloorCapacity {
			return errors.New("floor capacity exceeded")
		}
	}
	if s.NextDesk < 1 || s.NextTile <= maxTile || s.NextFloor <= maxFloor || s.Revision < 0 {
		return errors.New("invalid identifier sequence")
	}
	expected := s
	expected.Floors = append([]Floor{}, s.Floors...)
	expected.RefreshFoundation()
	if !reflect.DeepEqual(expected.Foundation, s.Foundation) || !reflect.DeepEqual(expected.Floors, s.Floors) {
		return errors.New("foundation connections do not match rooms")
	}
	return nil
}
