package building

// Each architectural tile occupies one bay; its usable room is purpose-sized.
// Mirror switches furniture orientation without moving the corridor connection.
// Rendering uses existing original, locally bundled sprite names.
var Catalog = map[string]Definition{
	"individual": {ID: "individual", Name: "Private office", Width: 8, Height: 7, Style: "oak", Capacity: 1, Rotations: []int{0}, Mirror: true, Desks: []Point{{2, 1}}},
	"shared":     {ID: "shared", Name: "Shared office", Width: 10, Height: RoomHeight, Style: "oak", Capacity: 4, Rotations: []int{0}, Mirror: true, Desks: []Point{{1, 1}, {6, 1}, {1, 6}, {6, 6}}},
	"open":       {ID: "open", Name: "Open workspace", Width: RoomWidth, Height: RoomHeight, Style: "tile", Capacity: 6, Rotations: []int{0}, Mirror: true, Desks: []Point{{2, 1}, {6, 1}, {10, 1}, {2, 6}, {6, 6}, {10, 6}}},
	"meeting": {ID: "meeting", Name: "Meeting room", Width: 10, Height: 8, Style: "carpet", Rotations: []int{0}, Mirror: true,
		Objects: []Furnishing{{"table", "Meeting table", 3, 2, 4, 2, true}, {"whiteboard", "Ideas", 2, 1, 4, 1, true},
			{"chair", "Meeting chair", 3, 5, 1, 1, false}, {"chair", "Meeting chair", 5, 5, 1, 1, false}, {"chair", "Meeting chair", 7, 5, 1, 1, false}}},
	"break": {ID: "break", Name: "Breakroom", Width: 10, Height: 8, Style: "oak", Rotations: []int{0}, Mirror: true,
		Objects: []Furnishing{{"coffee", "Coffee", 7, 1, 2, 2, true}, {"sofa", "Lounge seating", 2, 4, 5, 1.5, true}}},
	"empty":   {ID: "empty", Name: "Empty room", Width: 8, Height: 7, Style: "oak", Rotations: []int{0}, Mirror: true},
	"hallway": {ID: "hallway", Name: "Hallway extension", Width: 6, Height: RoomHeight, Style: "oak", Rotations: []int{0}},
	"reception": {ID: "reception", Name: "Reception and elevator", Width: 12, Height: 8, Style: "slate", Rotations: []int{0},
		Objects: []Furnishing{
			{"elevator", "Elevator · choose a floor", 4, 1, 3, 1.5, true},
			{"reception", "Welcome to the office", 1, 3, 3, 1.5, true},
			{"robot", "Your friendly office robot", 9, 3, 1, 1, false},
			{"plant", "", 1, 6, 1, 1, true},
		}},
}

func init() {
	for id, d := range Catalog {
		if id != "hallway" && id != "reception" {
			d.Rotations = []int{0, 90, 180, 270}
		}
		d.EmployeeCapacity = d.Capacity
		switch id {
		case "meeting":
			d.EmployeeCapacity = 8
		case "break":
			d.EmployeeCapacity = 6
		case "hallway":
			d.EmployeeCapacity = 16
		case "reception":
			d.EmployeeCapacity = 8
		}
		d.Connections = []Connection{{"left", d.Height / 2, 3}, {"right", d.Height / 2, 3}}
		d.Boundaries = []Rect{{0, 0, d.Width, 1}, {0, d.Height - 1, d.Width, 1}, {0, 0, 1, d.Height}, {d.Width - 1, 0, 1, d.Height}}
		d.Walkable = []Rect{{1, 1, d.Width - 2, d.Height - 2}}
		d.Assets = []string{d.Style, "wall"}
		d.Behavior = "customize"
		if d.Capacity > 0 {
			d.Assets = append(d.Assets, "desk", "chair")
			d.Behavior = "workstation"
		}
		for _, o := range d.Objects {
			d.Assets = append(d.Assets, o.Kind)
		}
		if id == "meeting" {
			d.Behavior = "conversation"
		}
		if id == "break" {
			d.Behavior = "coffee"
		}
		if id == "hallway" {
			d.Connections = append(d.Connections, Connection{"top", 3, 4}, Connection{"bottom", 3, 4})
			d.Walkable = []Rect{{1, 0, 4, d.Height}}
			d.Behavior = "passage"
		}
		if id == "reception" {
			d.Connections = []Connection{{"bottom", 6, 3}}
			d.Assets = append(d.Assets, "elevator", "reception", "robot")
			d.Behavior = "arrival"
		}
		Catalog[id] = d
	}
}
