package building

import (
	_ "embed"
	"encoding/json"
	"errors"
	"fmt"
	"math"
)

//go:embed interiors.json
var interiorCatalogJSON []byte

type Material struct {
	ID    string `json:"id"`
	Name  string `json:"name"`
	Color string `json:"color"`
}
type FurnitureDefinition struct {
	ID    string  `json:"id"`
	Name  string  `json:"name"`
	W     float64 `json:"w"`
	H     float64 `json:"h"`
	Solid bool    `json:"solid"`
}

var InteriorCatalog struct {
	Floors    []Material            `json:"floors"`
	Walls     []Material            `json:"walls"`
	Furniture []FurnitureDefinition `json:"furniture"`
}

func init() {
	if err := json.Unmarshal(interiorCatalogJSON, &InteriorCatalog); err != nil {
		panic(err)
	}
}

type Surface struct {
	Floor string `json:"floor"`
	Wall  string `json:"wall"`
}

// Positions are room-local, so moving a room retains its decoration. Stable
// workstation IDs keep ownership separate from furniture location.
type FurniturePlacement struct {
	RoomID string  `json:"room_id"`
	X      float64 `json:"x"`
	Y      float64 `json:"y"`
}
type Design struct {
	Surfaces   map[string]Surface            `json:"surfaces"`
	Placements map[string]FurniturePlacement `json:"placements"`
	Items      map[string]string             `json:"items"`
	NextID     int                           `json:"next_id"`
}

func NewDesign() *Design {
	return &Design{Surfaces: map[string]Surface{}, Placements: map[string]FurniturePlacement{}, Items: map[string]string{}, NextID: 1}
}
func ValidMaterial(id string, walls bool) bool {
	choices := InteriorCatalog.Floors
	if walls {
		choices = InteriorCatalog.Walls
	}
	for _, m := range choices {
		if m.ID == id {
			return true
		}
	}
	return false
}
func FurnitureDefinitionFor(id string) (FurnitureDefinition, bool) {
	for _, d := range InteriorCatalog.Furniture {
		if d.ID == id {
			return d, true
		}
	}
	return FurnitureDefinition{}, false
}
func (d *Design) Validate() error {
	if d == nil {
		return nil
	}
	if len(d.Surfaces) > 1000 || len(d.Placements) > 5000 || len(d.Items) > 500 || d.NextID < 1 || d.Surfaces == nil || d.Placements == nil || d.Items == nil {
		return errors.New("invalid interior record or limits exceeded")
	}
	for room, s := range d.Surfaces {
		if room == "" || !ValidMaterial(s.Floor, false) || !ValidMaterial(s.Wall, true) {
			return errors.New("choose a supported floor and wall material")
		}
	}
	for id, p := range d.Placements {
		if id == "" || p.RoomID == "" || math.IsNaN(p.X) || math.IsNaN(p.Y) || math.IsInf(p.X, 0) || math.IsInf(p.Y, 0) ||
			p.X < 1 || p.Y < 1 || p.X > 128 || p.Y > 128 || p.X*2 != math.Trunc(p.X*2) || p.Y*2 != math.Trunc(p.Y*2) {
			return errors.New("furniture must snap to the room grid")
		}
	}
	for id, kind := range d.Items {
		var n int
		if _, err := fmt.Sscanf(id, "furniture-%d", &n); err != nil || n < 1 || n >= d.NextID || id != fmt.Sprintf("furniture-%d", n) {
			return errors.New("invalid furniture identifier")
		}
		if _, ok := FurnitureDefinitionFor(kind); !ok {
			return errors.New("unknown furniture type")
		}
		if _, ok := d.Placements[id]; !ok {
			return errors.New("added furniture needs a position")
		}
	}
	return nil
}
