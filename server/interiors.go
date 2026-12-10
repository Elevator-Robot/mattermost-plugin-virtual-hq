package main

import (
	"errors"
	"fmt"
	"math"
	"net/http"
	"sort"
	"strings"

	"github.com/Elevator-Robot/mattermost-plugin-virtual-hq/internal/building"
)

type FurnitureGroup struct {
	ID     string   `json:"id"`
	Kind   string   `json:"kind"`
	Label  string   `json:"label"`
	RoomID string   `json:"room_id"`
	Floor  string   `json:"floor"`
	X      float64  `json:"x"`
	Y      float64  `json:"y"`
	W      float64  `json:"w"`
	H      float64  `json:"h"`
	DeskID int      `json:"desk_id,omitempty"`
	Added  bool     `json:"added,omitempty"`
	Parts  []Object `json:"parts"`
}

func roomAt(l Layout, floor string, x, y float64) string {
	for _, r := range l.Rooms {
		if r.Floor == floor && x > float64(r.X) && x < float64(r.X+r.W-1) && y > float64(r.Y) && y < float64(r.Y+r.H-1) {
			return r.ID
		}
	}
	return ""
}
func roomByID(l Layout, id string) (Room, bool) {
	for _, r := range l.Rooms {
		if r.ID == id {
			return r, true
		}
	}
	return Room{}, false
}
func furnishingObject(id, kind, room, floor string, x, y, w, h float64, solid bool, label string) Object {
	o := Object{ID: id, Kind: kind, Label: label, Room: room, Floor: floor, X: x, Y: y, W: w, H: h, Solid: solid}
	switch kind {
	case "sofa":
		o.BlockH = .65
		o.Seat = &Point{x + 2.5, y + 1.5}
	case "chair":
		o.Seat = &Point{x + .5, y + .5}
	}
	return o
}
func compileInteriors(l *Layout, design *building.Design) {
	l.Furniture = nil
	l.Surfaces = map[string]building.Surface{}
	for _, r := range l.Rooms {
		l.Surfaces[r.ID] = building.Surface{Floor: "oak", Wall: "sage"}
	}
	add := func(id, kind, label, room string, desk int, added bool, parts []Object) {
		if len(parts) == 0 || room == "" {
			return
		}
		x, y, right, bottom := parts[0].X, parts[0].Y, 0.0, 0.0
		for _, o := range parts {
			x = math.Min(x, o.X)
			y = math.Min(y, o.Y)
			right = math.Max(right, o.X+o.W)
			bottom = math.Max(bottom, o.Y+o.H)
		}
		l.Furniture = append(l.Furniture, FurnitureGroup{ID: id, Kind: kind, Label: label, RoomID: room, Floor: parts[0].Floor, X: x, Y: y, W: right - x, H: bottom - y, DeskID: desk, Added: added, Parts: parts})
	}
	for _, d := range l.Desks {
		x, y := float64(d.X), float64(d.Y)
		room := roomAt(*l, d.Floor, x+1.5, y+1)
		id := fmt.Sprintf("desk-%d", d.ID)
		add(id, "desk", "Desk · desktop items + chair", room, d.ID, false, []Object{
			furnishingObject(id, "desk", room, d.Floor, x, y, 3, 2, true, "Desk"),
			furnishingObject(fmt.Sprintf("chair-%d", d.ID), "chair", room, d.Floor, d.Seat.X-.5, d.Seat.Y-.5, 1, 1, false, "Desk chair"),
		})
	}
	used := map[string]bool{}
	for _, o := range l.Objects {
		if o.Kind != "table" {
			continue
		}
		parts := []Object{o}
		for _, chair := range l.Objects {
			if chair.Kind == "chair" && chair.Room == o.Room && chair.Floor == o.Floor && !used[chair.ID] {
				parts = append(parts, chair)
				used[chair.ID] = true
			}
		}
		add(o.ID, "meeting_set", "Meeting table + chairs", o.Room, 0, false, parts)
		used[o.ID] = true
	}
	for _, o := range l.Objects {
		_, movable := building.FurnitureDefinitionFor(o.Kind)
		if used[o.ID] || (!movable && o.Kind != "reception" && o.Kind != "project_table" && o.Kind != "board" && o.Kind != "arcade") {
			continue
		}
		room := o.Room
		if room == "" {
			room = roomAt(*l, o.Floor, o.X+o.W/2, o.Y+o.H/2)
		}
		label := o.Label
		if label == "" {
			label = strings.ReplaceAll(o.Kind, "_", " ")
		}
		add(o.ID, o.Kind, label, room, 0, false, []Object{o})
	}
	if design == nil {
		return
	}
	for id, s := range design.Surfaces {
		if _, ok := l.Surfaces[id]; ok {
			l.Surfaces[id] = s
		}
	}
	ids := []string{}
	for id := range design.Items {
		ids = append(ids, id)
	}
	sort.Strings(ids)
	for _, id := range ids {
		def, ok := building.FurnitureDefinitionFor(design.Items[id])
		if !ok {
			continue
		}
		p := design.Placements[id]
		r, ok := roomByID(*l, p.RoomID)
		if !ok {
			continue
		}
		o := furnishingObject(id, def.ID, r.ID, r.Floor, float64(r.X)+p.X, float64(r.Y)+p.Y, def.W, def.H, def.Solid, def.Name)
		l.Objects = append(l.Objects, o)
		add(id, def.ID, def.Name, r.ID, 0, true, []Object{o})
	}
	for i := range l.Furniture {
		g := &l.Furniture[i]
		p, ok := design.Placements[g.ID]
		if !ok {
			continue
		}
		r, ok := roomByID(*l, p.RoomID)
		if !ok {
			continue
		}
		dx, dy := float64(r.X)+p.X-g.X, float64(r.Y)+p.Y-g.Y
		g.X += dx
		g.Y += dy
		g.RoomID = r.ID
		g.Floor = r.Floor
		move := func(o Object) Object {
			o.X += dx
			o.Y += dy
			o.Floor = r.Floor
			o.Room = r.ID
			if o.Seat != nil {
				o.Seat = &Point{o.Seat.X + dx, o.Seat.Y + dy}
			}
			return o
		}
		for j, o := range g.Parts {
			g.Parts[j] = move(o)
			for k, original := range l.Objects {
				if original.ID == o.ID {
					l.Objects[k] = move(original)
				}
			}
		}
		for j, d := range l.Desks {
			if d.ID == g.DeskID {
				d.X += int(dx)
				d.Y += int(dy)
				d.Floor = r.Floor
				d.Seat.X += dx
				d.Seat.Y += dy
				l.Desks[j] = d
			}
		}
	}
}

func rectanglesOverlap(x, y, w, h, a, b, c, d float64) bool {
	return x < a+c-1e-7 && x+w > a+1e-7 && y < b+d-1e-7 && y+h > b+1e-7
}
func furniturePlacementError(l Layout, g FurnitureGroup) error {
	r, ok := roomByID(l, g.RoomID)
	if !ok || g.Floor != r.Floor || g.X < float64(r.X+1) || g.Y < float64(r.Y+1) || g.X+g.W > float64(r.X+r.W-1) || g.Y+g.H > float64(r.Y+r.H-1) {
		return errors.New("keep the whole furniture group inside a room, away from its walls")
	}
	// Reserve the entrance and its inside approach; decoration must not seal a room.
	dx, dy, dw, dh := float64(r.X+r.W/2-1), float64(r.Y+1), 3.0, 1.0
	switch r.Door {
	case "bottom":
		dy = float64(r.Y + r.H - 2)
	case "left":
		dx = float64(r.X + 1)
		dy = float64(r.Y + r.H/2 - 1)
		dw, dh = 1, 3
	case "right":
		dx = float64(r.X + r.W - 2)
		dy = float64(r.Y + r.H/2 - 1)
		dw, dh = 1, 3
	}
	if rectanglesOverlap(g.X, g.Y, g.W, g.H, dx, dy, dw, dh) {
		return errors.New("leave the doorway and its approach clear")
	}
	for _, other := range l.Furniture {
		if other.ID != g.ID && other.Floor == g.Floor && rectanglesOverlap(g.X, g.Y, g.W, g.H, other.X, other.Y, other.W, other.H) {
			return errors.New("furniture groups cannot overlap")
		}
	}
	// Fixed architectural objects (elevators, windows, robots) also reserve space.
	movable := map[string]bool{}
	for _, group := range l.Furniture {
		for _, part := range group.Parts {
			movable[part.ID] = true
		}
	}
	for _, o := range l.Objects {
		if o.Floor == g.Floor && !movable[o.ID] && o.Kind != "void" && o.Kind != "rug" && rectanglesOverlap(g.X, g.Y, g.W, g.H, o.X, o.Y, o.W, o.H) {
			return errors.New("that space contains fixed architecture")
		}
	}
	return nil
}
func validateInteriors(l Layout, design *building.Design) error {
	if design == nil {
		return nil
	}
	for id := range design.Surfaces {
		if _, ok := roomByID(l, id); !ok {
			return errors.New("a decorated room is missing; retain it before saving")
		}
	}
	for id, p := range design.Placements {
		var group *FurnitureGroup
		for _, g := range l.Furniture {
			if g.ID == id {
				copy := g
				group = &copy
			}
		}
		if group == nil {
			return errors.New("customized furniture is missing; retain its source room and desk")
		}
		if group.DeskID != 0 && (math.Trunc(p.X) != p.X || math.Trunc(p.Y) != p.Y) {
			return errors.New("desks snap to whole tiles")
		}
		if err := furniturePlacementError(l, *group); err != nil {
			return err
		}
	}
	return nil
}

func (p *Plugin) adminInteriors(w http.ResponseWriter, r *http.Request, uid string, o *Office) {
	if !p.isAdmin(uid) {
		fail(w, 403, "system administrator permission required")
		return
	}
	if o.Building == nil {
		fail(w, 409, "furnishing requires a modular office")
		return
	}
	if r.Method != "POST" {
		fail(w, 405, "method not allowed")
		return
	}
	var cmd struct {
		Revision      int     `json:"revision"`
		Kind          string  `json:"kind"`
		ID            string  `json:"id"`
		Item          string  `json:"item"`
		RoomID        string  `json:"room_id"`
		X             float64 `json:"x"`
		Y             float64 `json:"y"`
		FloorMaterial string  `json:"floor_material"`
		WallMaterial  string  `json:"wall_material"`
	}
	if decode(w, r, &cmd) != nil {
		fail(w, 400, "invalid furnishing command")
		return
	}
	if cmd.Revision != o.Building.Revision {
		fail(w, 409, "office changed; reload before furnishing")
		return
	}
	next := building.Clone(*o.Building)
	if next.Design == nil {
		next.Design = building.NewDesign()
	}
	room, ok := roomByID(o.Layout, cmd.RoomID)
	if !ok {
		fail(w, 404, "room not found")
		return
	}
	switch cmd.Kind {
	case "surface":
		current := o.Layout.Surfaces[room.ID]
		if cmd.FloorMaterial != "" {
			current.Floor = cmd.FloorMaterial
		}
		if cmd.WallMaterial != "" {
			current.Wall = cmd.WallMaterial
		}
		next.Design.Surfaces[room.ID] = current
	case "move":
		var group *FurnitureGroup
		for _, g := range o.Layout.Furniture {
			if g.ID == cmd.ID {
				copy := g
				group = &copy
			}
		}
		if group == nil {
			fail(w, 404, "furniture group not found")
			return
		}
		if group.Floor != room.Floor {
			fail(w, 400, "move furniture within its current floor")
			return
		}
		next.Design.Placements[cmd.ID] = building.FurniturePlacement{RoomID: room.ID, X: cmd.X, Y: cmd.Y}
	case "add":
		if _, ok := building.FurnitureDefinitionFor(cmd.Item); !ok {
			fail(w, 400, "choose furniture from the catalog")
			return
		}
		id := fmt.Sprintf("furniture-%d", next.Design.NextID)
		next.Design.NextID++
		next.Design.Items[id] = cmd.Item
		next.Design.Placements[id] = building.FurniturePlacement{RoomID: room.ID, X: cmd.X, Y: cmd.Y}
	case "remove":
		if next.Design.Items[cmd.ID] == "" || next.Design.Placements[cmd.ID].RoomID != room.ID {
			fail(w, 400, "only added furniture can be removed")
			return
		}
		delete(next.Design.Items, cmd.ID)
		delete(next.Design.Placements, cmd.ID)
	default:
		fail(w, 400, "unknown furnishing operation")
		return
	}
	// Decorated rooms and sources of moved desks stay user-managed during roster
	// reconciliation; offboarding must never silently discard someone's design.
	for i, f := range next.Floors {
		if f.ID == room.Floor {
			next.Floors[i].Manual = true
		}
	}
	for i, t := range next.Tiles {
		custom := building.RoomID(t) == room.ID
		for _, g := range o.Layout.Furniture {
			if g.ID == cmd.ID {
				custom = custom || building.RoomID(t) == g.RoomID
				for _, id := range t.DeskIDs {
					custom = custom || id == g.DeskID
				}
			}
		}
		if custom {
			next.Tiles[i].Manual = true
		}
	}
	if err := p.saveBuilding(o, next); err != nil {
		code := 503
		if errors.Is(err, errBuildingValidation) {
			code = 400
		}
		if errors.Is(err, errBuildingConflict) {
			code = 409
		}
		fail(w, code, err.Error())
		return
	}
	reply(w, p.snapshot(o, uid))
}
