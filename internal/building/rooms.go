package building

import (
	"errors"
	"fmt"
	"sort"
)

// RoomSpec describes one whole architectural block. Zero dimensions select the
// content minimum; an office's desk count is explicit, not inferred from its name.
type RoomSpec struct {
	DeskCount int `json:"desk_count"`
	Width     int `json:"width"`
	Height    int `json:"height"`
	Rotation  int `json:"rotation"`
}

// DefinitionFor keeps old saved rooms unchanged. Edited blocks reflow upright
// furniture into their footprint rather than stretching sprites with the room.
func DefinitionFor(t Tile) (Definition, error) {
	d, ok := Catalog[t.Type]
	if !ok {
		return d, errors.New("unknown room type")
	}
	if !t.Grid {
		return d, nil
	}
	if t.Rotation < 0 || t.Rotation > 270 || t.Rotation%90 != 0 {
		return d, errors.New("rotation must be 0, 90, 180 or 270 degrees")
	}
	n := len(t.DeskIDs)
	if d.Capacity > 0 {
		if n < 1 || n > 24 {
			return d, errors.New("offices need 1–24 desks")
		}
		d.Capacity = n
		d.EmployeeCapacity = n
		columns := 1
		if n > 1 {
			columns = 2
		}
		if n > 4 || n == 3 {
			columns = 3
		}
		d.Width = max(8, columns*4+2)
		d.Height = max(7, ((n+columns-1)/columns)*4+2)
	}
	if t.Rotation%180 != 0 {
		d.Width, d.Height = d.Height, d.Width
	}
	if t.Width != 0 {
		d.Width = t.Width
	}
	if t.Height != 0 {
		d.Height = t.Height
	}
	if d.Width < 7 || d.Width > RoomWidth || d.Height < 7 || d.Height > 35 {
		return d, errors.New("room footprint must be 7–14 tiles wide and 7–35 tiles long")
	}
	if d.Capacity > 0 {
		columns := (d.Width - 2) / 4
		rows := (d.Height - 2) / 4
		if columns*rows < n {
			return d, errors.New("room is too small for its desks and walking clearance")
		}
		d.Desks = nil
		for i := 0; i < n; i++ {
			x, y := 1+(i%columns)*4, 1+(i/columns)*4
			if t.Rotation >= 180 {
				x = d.Width - x - 3
			}
			d.Desks = append(d.Desks, Point{x, y})
		}
	} else if n != 0 {
		return d, errors.New("this room type does not contain desks")
	} else {
		// Place contents at their intended pixel scale. Quarter turns change the
		// architectural footprint; the furniture layout adapts to the new shape.
		switch t.Type {
		case "meeting":
			d.Objects = []Furnishing{
				{"table", "Meeting table", float64(d.Width-4) / 2, 2, 4, 2, true},
				{"whiteboard", "Ideas", float64(d.Width-4) / 2, 1, 4, 1, true},
				{"chair", "Meeting chair", float64(d.Width-4) / 2, 5, 1, 1, false},
				{"chair", "Meeting chair", float64(d.Width-4)/2 + 1.5, 5, 1, 1, false},
				{"chair", "Meeting chair", float64(d.Width - 2), 5, 1, 1, false},
			}
		case "break":
			d.Objects = []Furnishing{
				{"coffee", "Coffee", float64(d.Width - 3), 1, 2, 2, true},
				{"sofa", "Lounge seating", 1, float64(d.Height - 3), 5, 1.5, true},
			}
		}
		for _, o := range d.Objects {
			if o.X < 1 || o.Y < 1 || o.X+o.W > float64(d.Width-1) || o.Y+o.H > float64(d.Height-1) {
				return d, errors.New("room is too small for its contents and walking clearance")
			}
		}
	}
	return d, nil
}

func Bounds(t Tile) Rect {
	d, _ := DefinitionFor(t)
	if t.Grid {
		return Rect{t.X, t.Y, d.Width, d.Height}
	}
	x := t.X
	if t.Side == "left" {
		x += RoomWidth - d.Width
	}
	return Rect{x, t.Y + (RoomHeight-d.Height)/2, d.Width, d.Height}
}

func RoomID(t Tile) string {
	if t.RoomID != "" {
		return t.RoomID
	}
	if !t.Grid && t.Floor == "hq" {
		if t.Bay == 0 {
			if t.Side == "left" {
				return "conference"
			}
			return "break"
		}
		if t.Bay == 1 {
			if t.Side == "left" {
				return "engineering"
			}
			return "project"
		}
	}
	return t.ID
}

// Rooms may share their outer wall, but never interior floor squares.
func Overlap(a, b Rect) bool {
	return a.X < b.X+b.W-1 && a.X+a.W-1 > b.X &&
		a.Y < b.Y+b.H-1 && a.Y+a.H-1 > b.Y
}

func RequiredBays(t Tile) int {
	b := Bounds(t)
	return max(1, (b.Y+b.H-8+BayStep-1)/BayStep)
}

func (s State) CheckBlock(t Tile) error {
	d, err := DefinitionFor(t)
	if err != nil {
		return err
	}
	b := Bounds(t)
	var floor *Floor
	for _, f := range s.Floors {
		if f.ID == t.Floor {
			copy := f
			floor = &copy
		}
	}
	if floor == nil || (t.Side != "left" && t.Side != "right") {
		return errors.New("choose a floor and hallway side")
	}
	if (t.Side == "left" && b.X+b.W != 14) || (t.Side == "right" && b.X != 18) {
		return errors.New("room must connect directly to the hallway")
	}
	if b.Y < 7 || b.Y+b.H > 8+s.Config.HallwayBays*BayStep {
		return errors.New("this room exceeds the floor's automatic spine limit")
	}
	capacity := d.Capacity
	for _, other := range s.Tiles {
		if other.Floor != t.Floor || other.ID == t.ID {
			continue
		}
		if Overlap(b, Bounds(other)) {
			return errors.New("room overlaps an occupied block")
		}
		capacity += len(other.DeskIDs)
	}
	if capacity > s.Config.FloorCapacity {
		return errors.New("floor workstation capacity reached")
	}
	return nil
}

// Place and Transform are transactional: failed previews never consume IDs or
// change assignments. The persistence adapter still performs its revision CAS.
func (s *State) Place(floor, side, kind string, y int, spec RoomSpec) (string, error) {
	next := *s
	next.Tiles = append([]Tile{}, s.Tiles...)
	next.Floors = append([]Floor{}, s.Floors...)
	d, ok := Catalog[kind]
	if !ok || kind == "hallway" || kind == "reception" {
		return "", errors.New("choose a room type")
	}
	n := spec.DeskCount
	if n == 0 {
		n = d.Capacity
	}
	t := Tile{ID: fmt.Sprintf("module-%d", next.NextTile), Type: kind, Floor: floor, Side: side, Name: d.Name, Manual: true, Grid: true,
		Y: y, Bay: (y - 7) / BayStep, Width: spec.Width, Height: spec.Height, Rotation: spec.Rotation, DeskIDs: []int{}}
	if n < 0 || n > 24 {
		return "", errors.New("offices need 1–24 desks")
	}
	for i := 0; i < n; i++ {
		t.DeskIDs = append(t.DeskIDs, next.NextDesk+i)
	}
	shape, err := DefinitionFor(t)
	if err != nil {
		return "", err
	}
	t.Width, t.Height = shape.Width, shape.Height
	t.X = 14 - shape.Width
	if side == "right" {
		t.X = 18
	}
	if err = next.CheckBlock(t); err != nil {
		return "", err
	}
	next.NextTile++
	next.NextDesk += n
	next.Tiles = append(next.Tiles, t)
	next.RefreshFoundation()
	*s = next
	return t.ID, nil
}

func (s *State) Transform(id, side string, y int, spec RoomSpec) error {
	next := *s
	next.Tiles = append([]Tile{}, s.Tiles...)
	next.Floors = append([]Floor{}, s.Floors...)
	for i, t := range next.Tiles {
		if t.ID != id {
			continue
		}
		n := spec.DeskCount
		if Catalog[t.Type].Capacity > 0 {
			if n < 1 || n > 24 {
				return errors.New("offices need 1–24 desks")
			}
			// Keep every assigned workstation ID, even if it is not a prefix.
			keep := []int{}
			for _, d := range t.DeskIDs {
				for _, used := range next.Assignments {
					if d == used {
						keep = append(keep, d)
						break
					}
				}
			}
			if len(keep) > n {
				return errors.New("reassign occupied desks before reducing the desk count")
			}
			for _, d := range t.DeskIDs {
				found := false
				for _, k := range keep {
					found = found || k == d
				}
				if len(keep) < n && !found {
					keep = append(keep, d)
				}
			}
			// Retain the original order when not shrinking.
			if n >= len(t.DeskIDs) {
				keep = append([]int{}, t.DeskIDs...)
			}
			for len(keep) < n {
				keep = append(keep, next.NextDesk)
				next.NextDesk++
			}
			t.DeskIDs = keep
		} else if n != 0 {
			return errors.New("this room type does not contain desks")
		}
		t.RoomID = RoomID(t)
		t.Grid = true
		t.Manual = true
		t.Side = side
		t.Y = y
		t.Bay = (y - 7) / BayStep
		t.Width = spec.Width
		t.Height = spec.Height
		t.Rotation = spec.Rotation
		d, err := DefinitionFor(t)
		if err != nil {
			return err
		}
		t.Width, t.Height = d.Width, d.Height
		t.X = 14 - d.Width
		if side == "right" {
			t.X = 18
		}
		if err = next.CheckBlock(t); err != nil {
			return err
		}
		next.Tiles[i] = t
		next.RefreshFoundation()
		*s = next
		return nil
	}
	return errors.New("room not found")
}

// Compact is an explicit layout operation, never an automatic migration of
// people's saved offices. Each side packs whole blocks without unused bay gaps.
func (s *State) Compact(floor string) error {
	next := *s
	next.Tiles = append([]Tile{}, s.Tiles...)
	next.Floors = append([]Floor{}, s.Floors...)
	found := false
	for _, f := range next.Floors {
		found = found || f.ID == floor
	}
	if !found {
		return errors.New("floor not found")
	}
	for _, side := range []string{"left", "right"} {
		y := 7
		indices := []int{}
		for i, t := range next.Tiles {
			if t.Floor == floor && t.Side == side {
				indices = append(indices, i)
			}
		}
		// Stable insertion sort by actual position, not map iteration order.
		for i := 1; i < len(indices); i++ {
			for j := i; j > 0 && Bounds(next.Tiles[indices[j]]).Y < Bounds(next.Tiles[indices[j-1]]).Y; j-- {
				indices[j], indices[j-1] = indices[j-1], indices[j]
			}
		}
		for _, i := range indices {
			t := next.Tiles[i]
			d, err := DefinitionFor(t)
			if err != nil {
				return err
			}
			// Preserve the content definition of legacy rooms on conversion.
			t.RoomID = RoomID(t)
			t.Grid = true
			t.Width = d.Width
			t.Height = d.Height
			t.Y = y
			t.Bay = (y - 7) / BayStep
			if !t.Protected {
				t.Manual = true
			}
			t.X = 14 - d.Width
			if side == "right" {
				t.X = 18
			}
			next.Tiles[i] = t
			y += d.Height - 1
		}
	}
	for _, t := range next.Tiles {
		if t.Floor == floor {
			if err := next.CheckBlock(t); err != nil {
				return err
			}
		}
	}
	next.RefreshFoundation()
	*s = next
	return nil
}

// Automatic growth uses the same footprint rules as the editor. It tries real
// free wall-aligned squares, not a fixed-height placeholder for every room.
func (s *State) AttachAvailable(floor, side, kind string) error {
	trial := *s
	trial.Floors = append([]Floor{}, s.Floors...)
	fi := -1
	for i, f := range trial.Floors {
		if f.ID == floor {
			fi = i
		}
	}
	if fi < 0 {
		return errors.New("floor not found")
	}
	trial.Floors[fi].Bays = trial.Config.HallwayBays
	positions := []int{7}
	firstOffice := true
	capacity := Catalog[kind].Capacity
	for _, t := range trial.Tiles {
		if t.Floor == floor {
			capacity += len(t.DeskIDs)
		}
		if t.Floor == floor && t.Side == side {
			b := Bounds(t)
			positions = append(positions, b.Y+b.H-1)
			if len(t.DeskIDs) > 0 {
				firstOffice = false
			}
		}
	}
	if capacity > trial.Config.FloorCapacity {
		return errors.New("floor workstation capacity reached")
	}
	sort.Ints(positions)
	for _, y := range positions {
		probe := Tile{ID: "placement-probe", Type: kind, Floor: floor, Side: side, Grid: true, Y: y, DeskIDs: make([]int, Catalog[kind].Capacity)}
		d, err := DefinitionFor(probe)
		if err != nil {
			return err
		}
		probe.X = 14 - d.Width
		if side == "right" {
			probe.X = 18
		}
		if trial.CheckBlock(probe) != nil {
			continue
		}
		id, err := trial.Place(floor, side, kind, y, RoomSpec{DeskCount: Catalog[kind].Capacity})
		if err != nil {
			continue
		}
		for i, t := range trial.Tiles {
			if t.ID != id {
				continue
			}
			trial.Tiles[i].Manual = false
			if firstOffice && floor == "hq" {
				trial.Tiles[i].RoomID = "engineering"
				if side == "right" {
					trial.Tiles[i].RoomID = "project"
				}
			}
		}
		trial.RefreshFoundation()
		*s = trial
		return nil
	}
	return errors.New("no unoccupied hallway squares fit this room")
}
