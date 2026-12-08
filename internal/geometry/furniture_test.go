package geometry

import (
	"math"
	"testing"
)

func TestArtworkFootprintsStayWithinTheirScaledSprites(t *testing.T) {
	for kind, p := range profiles {
		for _, w := range []float64{0.75, 1, 2, 4, 5} {
			r := Furniture(kind, 10, 20, w, 2, 0)
			top := 22 - p.Height*w/p.Width
			if r.X < 10 || r.X+r.W > 10+w+1e-9 || r.Y < top || r.Y+r.H > 22+1e-9 || r.W <= 0 || r.H <= 0 {
				t.Fatalf("%s footprint outside visible sprite: %+v", kind, r)
			}
		}
	}
}

func TestCoffeeAndPlantDoNotBlockEmptyPlacementRectangles(t *testing.T) {
	coffee := Furniture("coffee", 10, 10, 2, 2, 0)
	if Overlaps(coffee, 11, 10.5, 0.21) || !Overlaps(coffee, 11, 11.65, 0.21) {
		t.Fatal("coffee must allow its empty upper placement area but block its cabinet")
	}
	plant := Furniture("plant", 10, 10, 1, 2, 0)
	if Overlaps(plant, 10.5, 10.5, 0.21) || !Overlaps(plant, 10.5, 11.6, 0.21) {
		t.Fatal("plant collision must follow its pot, not its tall foliage rectangle")
	}
	sofa := Furniture("sofa", 10, 10, 5, 1.5, 0.65)
	if Overlaps(sofa, 12.5, 11.5, 0.21) || !Overlaps(sofa, 12.5, 11, 0.21) {
		t.Fatal("sofa body must be solid without blocking its existing seat")
	}
}

func TestRoundFootCanPassFurnitureCornersWithoutEnteringSolidBodies(t *testing.T) {
	r := Rect{10, 10, 2, 1}
	if Overlaps(r, 9.84, 9.84, 0.21) || !Overlaps(r, 9.86, 9.86, 0.21) || !Overlaps(r, 11, 10.5, 0.21) {
		t.Fatal("round foot corner clearance is incorrect")
	}
	if got := Furniture("void", 2, 3, 4, 5, 0); got != (Rect{2, 3, 4, 5}) {
		t.Fatal("architecture collision must not shrink")
	}
	if math.Abs(Furniture("desk", 0, 0, 3, 2, 0).X-0.125) > 1e-9 {
		t.Fatal("desk footprint must exclude transparent side padding")
	}
}

func TestPathSegmentsCannotCrossThinFurnitureBetweenWalkableEndpoints(t *testing.T) {
	r := Rect{10, 10.9, 2, 0.1}
	if Overlaps(r, 11, 10.5, 0.21) || Overlaps(r, 11, 11.5, 0.21) || !SweptOverlaps(r, 11, 10.5, 11, 11.5, 0.21) {
		t.Fatal("thin furniture must block a route crossing its base")
	}
	if SweptOverlaps(r, 9.5, 10.5, 9.5, 11.5, 0.21) {
		t.Fatal("route beside furniture must stay clear")
	}
}
