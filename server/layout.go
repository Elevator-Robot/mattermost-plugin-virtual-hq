package main

import (
	_ "embed"
	"encoding/json"
	"fmt"
	"math"
	"sort"

	"github.com/Elevator-Robot/mattermost-plugin-virtual-hq/internal/geometry"
)

//go:embed default-office.json
var defaultOffice []byte

var objectKinds = map[string]bool{
	"wall": true, "desk": true, "chair": true, "elevator": true, "reception": true,
	"robot": true, "table": true, "whiteboard": true, "sofa": true, "coffee": true,
	"coffee_table": true, "rug": true, "project_table": true, "board": true,
	"shelf": true, "arcade": true, "plant": true, "window": true, "lamp": true,
	"void": true,
}

func starterLayout(count int) Layout {
	var l Layout
	_ = json.Unmarshal(defaultOffice, &l)
	if count < 4 {
		count = 4
	}
	rows := (count + len(l.Expansion.Columns) - 1) / len(l.Expansion.Columns)
	extra := max(0, rows-2) * l.Expansion.RowStep
	l.Height += extra
	l.Rooms[3].H += extra
	for i := range count {
		x := l.Expansion.Columns[i%len(l.Expansion.Columns)]
		y := l.Expansion.StartY + (i/len(l.Expansion.Columns))*l.Expansion.RowStep
		l.Desks = append(l.Desks, Desk{ID: i + 1, Floor: "hq", X: x, Y: y, Seat: Point{float64(x) + 1.5, float64(y) + 2.5}})
	}
	return l
}

// Keep assigned identifiers when fitting an older starter office into the new
// compact plan. Empty placeholder IDs may change; employee ownership never does.
func fitStarterDeskIDs(l *Layout, assignments map[string]int, active map[string]bool) bool {
	required, present := map[int]bool{}, map[int]bool{}
	for uid, id := range assignments {
		if active[uid] && id > 0 {
			required[id] = true
		}
	}
	for _, d := range l.Desks {
		present[d.ID] = true
	}
	missing := []int{}
	for id := range required {
		if !present[id] {
			missing = append(missing, id)
		}
	}
	sort.Ints(missing)
	if len(missing) > 0 {
		l.Desks = append([]Desk(nil), l.Desks...)
	}
	for _, id := range missing {
		for i := len(l.Desks) - 1; i >= 0; i-- {
			if !required[l.Desks[i].ID] {
				delete(present, l.Desks[i].ID)
				l.Desks[i].ID = id
				present[id] = true
				break
			}
		}
	}
	return len(missing) > 0
}

// Walls are derived from JSON room boundaries. Every entrance is three tiles wide.
func (l Layout) colliders(floor string) []Object {
	out := make([]Object, 0, len(l.Objects)+len(l.Rooms)*4+len(l.Desks))
	out = append(out,
		Object{X: 0, Y: 0, W: float64(l.Width), H: 1, Solid: true},
		Object{X: 0, Y: float64(l.Height - 1), W: float64(l.Width), H: 1, Solid: true},
		Object{X: 0, Y: 0, W: 1, H: float64(l.Height), Solid: true},
		Object{X: float64(l.Width - 1), Y: 0, W: 1, H: float64(l.Height), Solid: true},
	)
	for _, r := range l.Rooms {
		if r.Floor != floor {
			continue
		}
		for y := r.Y; y < r.Y+r.H; y++ {
			inDoor := y >= r.Y+r.H/2-1 && y <= r.Y+r.H/2+1
			if r.Door != "left" || !inDoor {
				out = append(out, Object{X: float64(r.X), Y: float64(y), W: 1, H: 1, Solid: true})
			}
			if r.Door != "right" || !inDoor {
				out = append(out, Object{X: float64(r.X + r.W - 1), Y: float64(y), W: 1, H: 1, Solid: true})
			}
		}
		for x := r.X + 1; x < r.X+r.W-1; x++ {
			center := r.X + r.W/2
			if r.Door != "top" || x < center-1 || x > center+1 {
				out = append(out, Object{X: float64(x), Y: float64(r.Y), W: 1, H: 1, Solid: true})
			}
			if r.Door != "bottom" || x < center-1 || x > center+1 {
				out = append(out, Object{X: float64(x), Y: float64(r.Y + r.H - 1), W: 1, H: 1, Solid: true})
			}
		}
	}
	for _, o := range l.Objects {
		if o.Floor == floor && o.Solid {
			r := geometry.Furniture(o.Kind, o.X, o.Y, o.W, o.H, o.BlockH)
			o.X, o.Y, o.W, o.H = r.X, r.Y, r.W, r.H
			out = append(out, o)
		}
	}
	for _, d := range l.Desks {
		if d.Floor == floor {
			r := geometry.Furniture("desk", float64(d.X), float64(d.Y), 3, 2, 0)
			out = append(out, Object{X: r.X, Y: r.Y, W: r.W, H: r.H, Solid: true})
		}
	}
	return out
}

func walkable(l Layout, floor string, x, y float64) bool {
	return walkableWithBlocks(l, l.colliders(floor), x, y)
}

func walkableWithBlocks(l Layout, blocks []Object, x, y float64) bool {
	if math.IsNaN(x) || math.IsNaN(y) || math.IsInf(x, 0) || math.IsInf(y, 0) || x < 1.22 || y < 1.22 || x > float64(l.Width)-1.22 || y > float64(l.Height)-1.22 {
		return false
	}
	for _, o := range blocks {
		if geometry.Overlaps(geometry.Rect{X: o.X, Y: o.Y, W: o.W, H: o.H}, x, y, 0.21) {
			return false
		}
	}
	return true
}

func staticStepClear(l Layout, blocks []Object, from, to Point) bool {
	if !walkableWithBlocks(l, blocks, to.X, to.Y) {
		return false
	}
	for _, o := range blocks {
		if geometry.SweptOverlaps(geometry.Rect{X: o.X, Y: o.Y, W: o.W, H: o.H}, from.X, from.Y, to.X, to.Y, 0.21) {
			return false
		}
	}
	return true
}

func findPath(l Layout, floor string, start, goal Point) []Point {
	return findPathChecking(l, floor, start, goal, nil)
}

func findPathChecking(l Layout, floor string, start, goal Point, extra func(Point, Point) bool) []Point {
	blocks := l.colliders(floor)
	clear := func(x, y float64) bool {
		return walkableWithBlocks(l, blocks, x, y) && (extra == nil || extra(Point{x, y}, Point{x, y}))
	}
	sx, sy := int(start.X), int(start.Y)
	gx, gy := int(goal.X), int(goal.Y)
	if !clear(goal.X, goal.Y) {
		return nil
	}
	startID, goalID := sy*l.Width+sx, gy*l.Width+gx
	if startID == goalID {
		if !staticStepClear(l, blocks, start, goal) || (extra != nil && !extra(start, goal)) {
			return nil
		}
		return []Point{goal}
	}
	queue := []int{startID}
	previous := map[int]int{startID: -1}
	for head := 0; head < len(queue); head++ {
		id := queue[head]
		if id == goalID {
			route := []Point{goal}
			for at := goalID; previous[at] != -1; at = previous[at] {
				if at != goalID {
					route = append(route, Point{float64(at%l.Width) + 0.5, float64(at/l.Width) + 0.5})
				}
			}
			for i, j := 0, len(route)-1; i < j; i, j = i+1, j-1 {
				route[i], route[j] = route[j], route[i]
			}
			center := Point{float64(sx) + 0.5, float64(sy) + 0.5}
			if math.Hypot(start.X-center.X, start.Y-center.Y) > 0.05 && clear(center.X, center.Y) && staticStepClear(l, blocks, start, center) {
				route = append([]Point{center}, route...)
			}
			return route
		}
		x, y := id%l.Width, id/l.Width
		for _, d := range [][2]int{{1, 0}, {-1, 0}, {0, 1}, {0, -1}} {
			nx, ny := x+d[0], y+d[1]
			next := ny*l.Width + nx
			if nx < 0 || ny < 0 || nx >= l.Width || ny >= l.Height {
				continue
			}
			if _, ok := previous[next]; ok || !clear(float64(nx)+0.5, float64(ny)+0.5) {
				continue
			}
			from, to := Point{float64(x) + 0.5, float64(y) + 0.5}, Point{float64(nx) + 0.5, float64(ny) + 0.5}
			if id == startID {
				from = start
			}
			if next == goalID {
				to = goal
			}
			if !staticStepClear(l, blocks, from, to) || (extra != nil && !extra(from, to)) {
				continue
			}
			previous[next] = id
			queue = append(queue, next)
		}
	}
	return nil
}

func validateLayout(l Layout) error {
	if l.Building != nil {
		if err := l.Building.Validate(); err != nil {
			return fmt.Errorf("invalid building contract: %w", err)
		}
	}
	if l.Width < 16 || l.Width > 128 || l.Height < 16 || l.Height > 128 || l.TileSize != 32 || len(l.Floors) < 1 || len(l.Name) > 120 {
		return fmt.Errorf("layout dimensions must be 16–128 tiles with 32px artwork and at least one floor")
	}
	if l.Building == nil && (len(l.Floors) > 8 || len(l.Rooms) > 40 || len(l.Objects) > 500 || len(l.Desks) < 1 || len(l.Desks) > 200) {
		return fmt.Errorf("layout limits: 16–128 tiles, 32px tiles, 1–8 floors, 1–200 desks, at most 40 rooms and 500 objects")
	}
	floors := map[string]bool{}
	for _, f := range l.Floors {
		if !slug(f.ID) || floors[f.ID] || len(f.Name) > 80 {
			return fmt.Errorf("invalid or duplicate floor")
		}
		floors[f.ID] = true
	}
	rooms := map[string]bool{}
	for _, r := range l.Rooms {
		if !slug(r.ID) || rooms[r.ID] || !floors[r.Floor] || r.X < 0 || r.Y < 0 || r.W < 5 || r.H < 5 || r.X+r.W > l.Width || r.Y+r.H > l.Height || len(r.Name) > 80 || (r.Style != "oak" && r.Style != "tile" && r.Style != "slate" && r.Style != "carpet") || (r.Door != "top" && r.Door != "bottom" && r.Door != "left" && r.Door != "right") {
			return fmt.Errorf("invalid room %q", r.ID)
		}
		rooms[r.ID] = true
	}
	objects := map[string]bool{}
	for _, o := range l.Objects {
		rect := finiteRect(o.X, o.Y, o.W, o.H, l)
		if (o.Kind == "window" && !o.Solid) || (l.Building != nil && o.Kind == "void") {
			rect = o.X >= 0 && o.Y >= 0 && o.W > 0 && o.H > 0 && o.X+o.W <= float64(l.Width) && o.Y+o.H <= float64(l.Height)
		}
		if !slug(o.ID) || objects[o.ID] || !objectKinds[o.Kind] || !floors[o.Floor] || !rect || o.BlockH < 0 || o.BlockH > o.H || len(o.Label) > 120 || (o.Room != "" && !rooms[o.Room]) {
			return fmt.Errorf("invalid object %q", o.ID)
		}
		objects[o.ID] = true
		if o.Seat != nil && !walkable(l, o.Floor, o.Seat.X, o.Seat.Y) {
			return fmt.Errorf("blocked seat %q", o.ID)
		}
	}
	desks := map[int]bool{}
	for _, d := range l.Desks {
		if d.ID < 1 || desks[d.ID] || !floors[d.Floor] || !finiteRect(float64(d.X), float64(d.Y), 3, 2, l) || !walkable(l, d.Floor, d.Seat.X, d.Seat.Y) || math.Hypot(d.Seat.X-float64(d.X)-1.5, d.Seat.Y-float64(d.Y)-2.5) > 0.1 {
			return fmt.Errorf("invalid or blocked desk %d", d.ID)
		}
		desks[d.ID] = true
	}
	for _, f := range l.Floors {
		if !walkable(l, f.ID, f.Spawn.X, f.Spawn.Y) {
			return fmt.Errorf("floor %s needs a walkable spawn", f.ID)
		}
		// One reachability flood per floor rather than a fresh BFS for each desk.
		blocks := l.colliders(f.ID)
		start := int(f.Spawn.Y)*l.Width + int(f.Spawn.X)
		queue := []int{start}
		seen := map[int]bool{start: true}
		for head := 0; head < len(queue); head++ {
			id := queue[head]
			x, y := id%l.Width, id/l.Width
			for _, step := range [][2]int{{1, 0}, {-1, 0}, {0, 1}, {0, -1}} {
				nx, ny := x+step[0], y+step[1]
				key := ny*l.Width + nx
				if nx >= 0 && nx < l.Width && ny >= 0 && ny < l.Height && !seen[key] && walkableWithBlocks(l, blocks, float64(nx)+0.5, float64(ny)+0.5) {
					seen[key] = true
					queue = append(queue, key)
				}
			}
		}
		for _, d := range l.Desks {
			if d.Floor == f.ID && !seen[int(d.Seat.Y)*l.Width+int(d.Seat.X)] {
				return fmt.Errorf("desk %d is unreachable", d.ID)
			}
		}
		for _, o := range l.Objects {
			if o.Floor == f.ID && o.Seat != nil && !seen[int(o.Seat.Y)*l.Width+int(o.Seat.X)] {
				return fmt.Errorf("seat %q is unreachable", o.ID)
			}
		}
	}
	return nil
}

func finiteRect(x, y, w, h float64, l Layout) bool {
	for _, v := range []float64{x, y, w, h} {
		if math.IsNaN(v) || math.IsInf(v, 0) {
			return false
		}
	}
	return x >= 1 && y >= 1 && w > 0 && h > 0 && x+w <= float64(l.Width-1) && y+h <= float64(l.Height-1)
}

func deskFor(o *Office, id int) Desk {
	for _, d := range o.Layout.Desks {
		if d.ID == id {
			return d
		}
	}
	return o.Layout.Desks[0]
}
