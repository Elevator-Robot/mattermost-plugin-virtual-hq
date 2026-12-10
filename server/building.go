package main

import (
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"reflect"

	"github.com/Elevator-Robot/mattermost-plugin-virtual-hq/internal/building"
	"github.com/mattermost/mattermost/server/public/model"
)

type buildingRecord struct {
	State  building.State `json:"state"`
	Legacy *Layout        `json:"legacy,omitempty"`
}

// The compiler is a compatibility adapter: the existing simulation and renderer
// consume generated geometry, not Mattermost-dependent room generation rules.
func compileBuilding(state building.State, legacy *Layout) Layout {
	l := Layout{Version: state.Revision, Name: "The Office", Width: 32, Height: 16, TileSize: 32, Floors: []Floor{}, Rooms: []Room{}, Objects: []Object{}, Desks: []Desk{}, Building: &state}
	for _, f := range state.Floors {
		l.Height = max(l.Height, f.HallEnd+1)
	}
	if legacy != nil {
		l.Width = max(l.Width, legacy.Width)
		l.Height = max(l.Height, legacy.Height)
		l.Floors = append(l.Floors, legacy.Floors...)
		l.Rooms = append(l.Rooms, legacy.Rooms...)
		l.Objects = append(l.Objects, legacy.Objects...)
		l.Desks = append(l.Desks, legacy.Desks...)
		usedIDs := map[string]bool{}
		for _, o := range l.Objects {
			usedIDs[o.ID] = true
		}
		boundarySequence := 0
		boundaryID := func() string {
			for {
				id := fmt.Sprintf("legacy-boundary-%d", boundarySequence)
				boundarySequence++
				if !usedIDs[id] {
					usedIDs[id] = true
					return id
				}
			}
		}
		// Preserve each custom floor's original outer collision bounds even when
		// a taller/wider modular floor changes the shared renderer dimensions.
		for _, f := range legacy.Floors {
			l.Objects = append(l.Objects,
				Object{ID: boundaryID(), Kind: "void", Floor: f.ID, X: float64(legacy.Width - 1), Y: 0, W: float64(l.Width - legacy.Width + 1), H: float64(l.Height), Solid: true},
				Object{ID: boundaryID(), Kind: "void", Floor: f.ID, X: 0, Y: float64(legacy.Height - 1), W: float64(l.Width), H: float64(l.Height - legacy.Height + 1), Solid: true})
		}
	}
	for _, f := range state.Floors {
		l.Floors = append(l.Floors, Floor{f.ID, f.Name, Point{16.5, 5.5}})
		rid := "reception-" + f.ID
		if f.ID == "hq" {
			rid = "reception"
		}
		l.Rooms = append(l.Rooms, Room{rid, "RECEPTION", f.ID, 10, 0, 12, 8, "slate", "bottom"})
		for _, o := range building.Catalog["reception"].Objects {
			l.Objects = append(l.Objects, Object{ID: o.Kind + "-" + f.ID, Kind: o.Kind, Label: o.Label, Floor: f.ID, X: 10 + o.X, Y: o.Y, W: o.W, H: o.H, Solid: o.Solid, Room: rid})
		}
		void := func(id string, x, y, w, h int) {
			if w > 0 && h > 0 {
				l.Objects = append(l.Objects, Object{ID: "void-" + f.ID + "-" + id, Kind: "void", Floor: f.ID, X: float64(x), Y: float64(y), W: float64(w), H: float64(h), Solid: true})
			}
		}
		end := f.HallEnd
		// Derive unbuilt space from actual block footprints, not fixed-size bay
		// envelopes. Merge identical row spans to keep collision geometry small.
		areas := []building.Rect{{X: 10, Y: 0, W: 12, H: 8}, {X: 14, Y: 7, W: 4, H: end - 7}}
		for _, t := range state.Tiles {
			if t.Floor == f.ID {
				areas = append(areas, building.Bounds(t))
			}
		}
		type span struct{ x, y, w, h int }
		spans := []span{}
		previous := map[string]int{}
		for y := 0; y < l.Height; y++ {
			current := map[string]int{}
			for x := 0; x < l.Width; {
				built := func(x int) bool {
					for _, a := range areas {
						if x >= a.X && x < a.X+a.W && y >= a.Y && y < a.Y+a.H {
							return true
						}
					}
					return false
				}
				if built(x) {
					x++
					continue
				}
				start := x
				for x < l.Width && !built(x) {
					x++
				}
				key := fmt.Sprintf("%d/%d", start, x-start)
				if i, ok := previous[key]; ok {
					spans[i].h++
					current[key] = i
				} else {
					current[key] = len(spans)
					spans = append(spans, span{start, y, x - start, 1})
				}
			}
			previous = current
		}
		for i, s := range spans {
			void(fmt.Sprintf("unbuilt-%d", i), s.x, s.y, s.w, s.h)
		}
	}
	for _, t := range state.Tiles {
		d, _ := building.DefinitionFor(t)
		x, y := roomOrigin(t)
		door := "right"
		if t.Side == "right" {
			door = "left"
		}
		id := building.RoomID(t)
		l.Rooms = append(l.Rooms, Room{id, t.Name, t.Floor, x, y, d.Width, d.Height, d.Style, door})
		for i, desk := range d.Desks {
			dx := desk.X
			if (t.Side == "right") != t.Mirrored {
				dx = d.Width - desk.X - 3
			}
			l.Desks = append(l.Desks, Desk{t.DeskIDs[i], t.Floor, x + dx, y + desk.Y, Point{float64(x+dx) + 1.5, float64(y+desk.Y) + 2.5}})
		}
		for i, o := range d.Objects {
			ox := o.X
			if (t.Side == "right") != t.Mirrored {
				ox = float64(d.Width) - ox - o.W
			}
			object := Object{ID: fmt.Sprintf("%s-object-%d", t.ID, i), Kind: o.Kind, Label: o.Label, Floor: t.Floor, X: float64(x) + ox, Y: float64(y) + o.Y, W: o.W, H: o.H, Solid: o.Solid, Room: id}
			if o.Kind == "sofa" {
				object.BlockH = 0.65
				object.Seat = &Point{object.X + 2.5, object.Y + 1.5}
			}
			if o.Kind == "chair" {
				object.Seat = &Point{object.X + 0.5, object.Y + 0.5}
			}
			l.Objects = append(l.Objects, object)
		}
	}
	compileInteriors(&l, state.Design)
	return l
}

func roomOrigin(t building.Tile) (int, int) {
	b := building.Bounds(t)
	return b.X, b.Y
}

func (p *Plugin) readSavedBuilding(o *Office) (bool, error) {
	raw, e := p.API.KVGet("building/" + o.TeamID)
	if e != nil {
		return false, errors.New("building storage unavailable")
	}
	if len(raw) > 0 {
		var r buildingRecord
		if json.Unmarshal(raw, &r) != nil {
			return false, errors.New("unsupported or corrupt building schema")
		}
		// Schema 2's implicit bay geometry remains implicit and unchanged until
		// an administrator edits/packs it. Only new/edited blocks use grid sizing.
		if r.State.Schema >= 2 && r.State.Schema < building.Schema {
			r.State.Schema = building.Schema
			r.State.RefreshFoundation()
		}
		if r.State.Validate() != nil || r.State.Revision < 1 {
			return false, errors.New("unsupported or corrupt building schema")
		}
		layout := compileBuilding(r.State, r.Legacy)
		if err := validateInteriors(layout, r.State.Design); err != nil {
			return false, err
		}
		if err := validateLayout(layout); err != nil {
			return false, fmt.Errorf("invalid saved building geometry: %w", err)
		}
		o.Legacy = r.Legacy
		p.applyBuilding(o, r.State, raw, layout)
		return true, nil
	}
	return false, nil
}

func (p *Plugin) loadBuilding(o *Office) error {
	if loaded, err := p.readSavedBuilding(o); err != nil {
		return err
	} else if loaded {
		return nil
	}
	if p.settings.Building == nil {
		return errors.New("building defaults unavailable")
	}
	state := building.New(*p.settings.Building)
	// Preserve custom geometry as an immutable legacy wing; new capacity grows on
	// modular floors. Older starter assignments migrate to new rooms with same IDs.
	if o.Layout.Expansion == nil && len(o.Layout.Desks) > 0 {
		legacy := o.Layout
		o.Legacy = &legacy
		state.NextFloor = 2
		for _, r := range legacy.Rooms {
			var n int
			if _, err := fmt.Sscanf(r.ID, "module-%d", &n); err == nil {
				state.NextTile = max(state.NextTile, n+1)
			}
		}
		for _, f := range legacy.Floors {
			var n int
			if _, err := fmt.Sscanf(f.ID, "floor-%d", &n); err == nil {
				state.NextFloor = max(state.NextFloor, n+1)
			}
		}
		for _, d := range legacy.Desks {
			state.External = append(state.External, building.Workstation{ID: d.ID, Floor: d.Floor, Tile: "legacy"})
			state.NextDesk = max(state.NextDesk, d.ID+1)
		}
	}
	state.Assignments = o.Assignments
	o.Building = &state
	return nil
}

func (p *Plugin) saveBuilding(o *Office, next building.State) error {
	next.RefreshFoundation()
	if err := next.Validate(); err != nil {
		return fmt.Errorf("%w: %v", errBuildingValidation, err)
	}
	layout := compileBuilding(next, o.Legacy)
	if err := validateInteriors(layout, next.Design); err != nil {
		return fmt.Errorf("%w: %v", errBuildingValidation, err)
	}
	if err := validateLayout(layout); err != nil {
		return fmt.Errorf("%w: %v", errBuildingValidation, err)
	}
	next.Revision = o.Building.Revision + 1
	raw, _ := json.Marshal(buildingRecord{next, o.Legacy})
	ok, e := p.API.KVCompareAndSet("building/"+o.TeamID, o.buildingRaw, raw)
	if e != nil {
		return errors.New("building storage unavailable; nothing was changed")
	}
	if !ok {
		// Another writer won. Adopt its authoritative record so a refresh/retry
		// can recover instead of remaining stuck on an obsolete CAS token.
		if loaded, err := p.readSavedBuilding(o); err != nil {
			return err
		} else if !loaded {
			return errors.New("authoritative building record disappeared; restore it before retrying")
		}
		return errBuildingConflict
	}
	p.applyBuilding(o, next, raw, layout)
	return nil
}

func (p *Plugin) applyBuilding(o *Office, next building.State, raw []byte, layout Layout) {
	oldDesks := o.Layout.Desks
	oldObjects := o.Layout.Objects
	movedRooms := []Room{}
	for _, old := range o.Layout.Rooms {
		for _, room := range layout.Rooms {
			if old.ID == room.ID && old.Floor == room.Floor && (old.X != room.X || old.Y != room.Y || old.W != room.W || old.H != room.H) {
				movedRooms = append(movedRooms, old)
			}
		}
	}
	o.Building = &next
	o.buildingRaw = raw
	o.Assignments = next.Assignments
	layout.Version = next.Revision
	layout.Building = &next
	o.Layout = layout
	blocks := map[string][]Object{}
	for _, f := range layout.Floors {
		blocks[f.ID] = layout.colliders(f.ID)
	}
	for uid, q := range o.Players {
		if next.Assignments[uid] == 0 {
			delete(o.Players, uid)
			continue
		}
		d := deskFor(o, next.Assignments[uid])
		displaced := false
		for _, r := range movedRooms {
			if q.Floor == r.Floor && q.X >= float64(r.X) && q.X < float64(r.X+r.W) && q.Y >= float64(r.Y) && q.Y < float64(r.Y+r.H) {
				displaced = true
			}
		}
		for _, old := range oldDesks {
			if old.ID == d.ID && old.Seat != d.Seat && q.Posture == "sitting" {
				displaced = true
			}
		}
		for _, old := range oldObjects {
			if old.ID == q.seatID && old.Seat != nil {
				for _, object := range layout.Objects {
					if object.ID == old.ID && object.Seat != nil && (*old.Seat != *object.Seat || old.Floor != object.Floor) {
						displaced = true
					}
				}
			}
		}
		geometry, exists := blocks[q.Floor]
		if displaced || q.DeskID != d.ID || !exists || !walkableWithBlocks(layout, geometry, q.X, q.Y) {
			q.DeskID = d.ID
			q.Floor = d.Floor
			q.X = d.Seat.X
			q.Y = d.Seat.Y
			q.path, q.dx, q.dy, q.Posture, q.seatID = nil, 0, 0, "sitting", ""
		}
		// Preserve routes and positions when growth is elsewhere. Replan only
		// routes that a removed room/wall actually made unsafe.
		for _, point := range q.path {
			if !walkableWithBlocks(layout, blocks[q.Floor], point.X, point.Y) {
				q.path = nil
				if q.Posture == "returning" {
					returnToDesk(o, q)
				} else {
					q.Posture, q.sitAtEnd, q.seatID = "standing", false, ""
				}
				break
			}
		}
		if q.Viewing {
			p.publish("reload", map[string]any{"team_id": o.TeamID}, &model.WebsocketBroadcast{UserId: uid, TeamId: o.TeamID})
		}
	}
	o.dirty = true
}

func (p *Plugin) provisionBuilding(o *Office, users []*model.User) error {
	next := building.Clone(*o.Building)
	pinned := map[string]bool{}
	pinnedFloors := map[string]bool{}
	for i, f := range next.Floors {
		if !f.Manual {
			minimumBays := 1
			for _, q := range o.Players {
				if q.Floor == f.ID && (q.Viewing || len(q.path) > 0) {
					pinnedFloors[f.ID] = true
					next.Floors[i].Manual = true
					minimumBays = max(minimumBays, int((q.Y-7)/building.BayStep)+1)
					for _, point := range q.path {
						minimumBays = max(minimumBays, int((point.Y-7)/building.BayStep)+1)
					}
				}
			}
			// Protect the visitor's floor and occupied route, not every unused
			// hallway tail. Otherwise an ordinary restart would change geometry.
			if pinnedFloors[f.ID] {
				next.Floors[i].Bays = min(f.Bays, minimumBays)
			}
		}
	}
	for i, t := range next.Tiles {
		if !t.Manual {
			b := building.Bounds(t)
			for _, q := range o.Players {
				if q.Viewing && q.Floor == t.Floor && q.X >= float64(b.X) && q.X < float64(b.X+b.W) && q.Y >= float64(b.Y) && q.Y < float64(b.Y+b.H) {
					pinned[t.ID] = true
					next.Tiles[i].Manual = true
				}
			}
		}
	}
	eligible := []building.Occupant{}
	for _, u := range users {
		eligible = append(eligible, building.Occupant{ID: u.Id, Kind: "human"})
	}
	// Retain explicitly provisioned future non-human occupants without assuming
	// their identities exist in the Mattermost membership provider.
	for _, occupant := range next.Occupants {
		if occupant.Kind == "agent" {
			eligible = append(eligible, occupant)
		}
	}
	legacyIDs := map[string]int{}
	for id, desk := range next.Assignments {
		legacyIDs[id] = desk
	}
	if err := next.Reconcile(eligible); err != nil {
		return err
	}
	for i, f := range next.Floors {
		if pinnedFloors[f.ID] {
			next.Floors[i].Manual = false
		}
	}
	for i, t := range next.Tiles {
		if pinned[t.ID] {
			next.Tiles[i].Manual = false
		}
	}
	// Apply the ID mapping simultaneously: sparse legacy IDs can overlap newly
	// allocated ones, so sequential renaming would corrupt other desk owners.
	if len(o.buildingRaw) == 0 && o.Legacy == nil {
		rename, reserved := map[int]int{}, map[int]bool{}
		for id, old := range legacyIDs {
			if _, ok := next.Assignments[id]; !ok || old < 1 {
				continue
			}
			rename[next.Assignments[id]] = old
			reserved[old] = true
			next.NextDesk = max(next.NextDesk, old+1)
		}
		for _, w := range next.Workstations() {
			if _, ok := rename[w.ID]; !ok && reserved[w.ID] {
				rename[w.ID] = next.NextDesk
				next.NextDesk++
			}
		}
		for ti := range next.Tiles {
			for di, id := range next.Tiles[ti].DeskIDs {
				if mapped, ok := rename[id]; ok {
					next.Tiles[ti].DeskIDs[di] = mapped
				}
			}
		}
		for id, d := range next.Assignments {
			if mapped, ok := rename[d]; ok {
				next.Assignments[id] = mapped
			}
		}
	}
	if len(o.buildingRaw) == 0 || !reflect.DeepEqual(next, *o.Building) {
		if err := p.saveBuilding(o, next); err != nil {
			return err
		}
	}
	return nil
}

var errBuildingConflict = errors.New("building revision conflict; reload and retry")
var errBuildingValidation = errors.New("unsafe building update")

func (p *Plugin) adminBuilding(w http.ResponseWriter, r *http.Request, uid string, o *Office) {
	if !p.isAdmin(uid) {
		fail(w, 403, "system administrator permission required")
		return
	}
	if o.Building == nil {
		fail(w, 409, "modular buildings are disabled for this office")
		return
	}
	if r.Method == "GET" {
		reply(w, map[string]any{"state": o.Building, "catalog": building.Catalog})
		return
	}
	if r.Method != "POST" {
		fail(w, 405, "method not allowed")
		return
	}
	var cmd struct {
		Revision int              `json:"revision"`
		Kind     string           `json:"kind"`
		Floor    string           `json:"floor"`
		Bay      int              `json:"bay"`
		Side     string           `json:"side"`
		Type     string           `json:"type"`
		ID       string           `json:"id"`
		Name     string           `json:"name"`
		UserID   string           `json:"user_id"`
		DeskID   int              `json:"desk_id"`
		Config   *building.Config `json:"config"`
		Mirrored bool             `json:"mirrored"`
		Y        int              `json:"y"`
		building.RoomSpec
	}
	if decode(w, r, &cmd) != nil {
		fail(w, 400, "invalid building command")
		return
	}
	if cmd.Revision != o.Building.Revision {
		fail(w, 409, "building changed; reload before editing")
		return
	}
	next := building.Clone(*o.Building)
	var err error
	switch cmd.Kind {
	case "place":
		var id string
		id, err = next.Place(cmd.Floor, cmd.Side, cmd.Type, cmd.Y, cmd.RoomSpec)
		if err == nil {
			for i := range next.Tiles {
				if next.Tiles[i].ID == id {
					next.Tiles[i].Mirrored = cmd.Mirrored
				}
			}
		}
	case "transform":
		err = next.Transform(cmd.ID, cmd.Side, cmd.Y, cmd.RoomSpec)
		if err == nil {
			for i := range next.Tiles {
				if next.Tiles[i].ID == cmd.ID {
					next.Tiles[i].Mirrored = cmd.Mirrored
				}
			}
		}
	case "compact":
		err = next.Compact(cmd.Floor)
	case "attach":
		var id string
		id, err = next.Attach(cmd.Floor, cmd.Bay, cmd.Side, cmd.Type, true)
		if err == nil {
			for i := range next.Tiles {
				if next.Tiles[i].ID == id {
					next.Tiles[i].Mirrored = cmd.Mirrored
				}
			}
		}
	case "replace":
		var old *building.Tile
		for _, t := range next.Tiles {
			if t.ID == cmd.ID {
				copy := t
				old = &copy
			}
		}
		if old == nil {
			err = errors.New("room missing")
			break
		}
		b := building.Bounds(*old)
		for _, q := range o.Players {
			if q.Floor == old.Floor && q.X >= float64(b.X) && q.X < float64(b.X+b.W) && q.Y >= float64(b.Y) && q.Y < float64(b.Y+b.H) {
				err = errors.New("a character is inside this room")
			}
		}
		if err == nil {
			err = next.Remove(cmd.ID)
		}
		if err == nil {
			var id string
			if old.Grid {
				id, err = next.Place(old.Floor, old.Side, cmd.Type, old.Y, cmd.RoomSpec)
			} else {
				id, err = next.Attach(old.Floor, old.Bay, old.Side, cmd.Type, true)
			}
			if err == nil {
				for i := range next.Tiles {
					if next.Tiles[i].ID == id {
						next.Tiles[i].Mirrored = cmd.Mirrored
						next.Tiles[i].RoomID = building.RoomID(*old)
					}
				}
			}
		}
	case "remove":
		for _, t := range next.Tiles {
			if t.ID == cmd.ID {
				b := building.Bounds(t)
				for _, q := range o.Players {
					if q.Viewing && q.Floor == t.Floor && q.X >= float64(b.X) && q.X < float64(b.X+b.W) && q.Y >= float64(b.Y) && q.Y < float64(b.Y+b.H) {
						err = errors.New("a character is inside this room")
					}
				}
			}
		}
		if err == nil {
			err = next.Remove(cmd.ID)
		}
	case "floor":
		next.AddFloor(true)
	case "extend":
		err = errors.New("the hallway spine grows automatically when rooms are placed")
	case "rename":
		if len(cmd.Name) < 1 || len(cmd.Name) > 60 {
			err = errors.New("use a name with 1–60 characters")
			break
		}
		found := false
		for i := range next.Tiles {
			if next.Tiles[i].ID == cmd.ID {
				next.Tiles[i].Name = cmd.Name
				next.Tiles[i].Manual = true
				found = true
			}
		}
		for i := range next.Floors {
			if next.Floors[i].ID == cmd.ID {
				next.Floors[i].Name = cmd.Name
				next.Floors[i].Manual = true
				found = true
			}
		}
		if !found {
			err = errors.New("room or floor missing")
		}
	case "assign":
		_, ok := next.Assignments[cmd.UserID]
		found := false
		for _, d := range next.Workstations() {
			found = found || d.ID == cmd.DeskID
		}
		if !ok || !found {
			err = errors.New("select an eligible occupant and workstation")
			break
		}
		old := next.Assignments[cmd.UserID]
		for id, d := range next.Assignments {
			if d == cmd.DeskID {
				next.Assignments[id] = old
			}
		}
		next.Assignments[cmd.UserID] = cmd.DeskID
	case "policy":
		if cmd.Config == nil {
			err = errors.New("policy missing")
		} else {
			err = cmd.Config.Validate()
			if err == nil {
				next.Config = *cmd.Config
			}
		}
	default:
		err = errors.New("unknown building operation")
	}
	if err != nil {
		fail(w, 400, err.Error())
		return
	}
	if err = p.saveBuilding(o, next); err != nil {
		code := 503
		if errors.Is(err, errBuildingConflict) {
			code = 409
		}
		if errors.Is(err, errBuildingValidation) {
			code = 400
		}
		fail(w, code, err.Error())
		return
	}
	reply(w, p.snapshot(o, uid))
}
