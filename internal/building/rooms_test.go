package building

import (
	"reflect"
	"testing"
)

func TestContentSizedBlocksAndTransactionalTransforms(t *testing.T) {
	s := New(DefaultConfig())
	floor := s.AddFloor(true)
	s.Floors[0].Bays = 6
	s.RefreshFoundation()
	id, err := s.Place(floor, "left", "shared", 25, RoomSpec{DeskCount: 2})
	if err != nil {
		t.Fatal(err)
	}
	original := s.Tiles[len(s.Tiles)-1]
	if b := Bounds(original); b.W != 10 || b.H != 7 {
		t.Fatalf("not content sized: %+v", b)
	}
	s.Assignments["human"] = original.DeskIDs[1]
	s.Occupants["human"] = Occupant{"human", "human"}
	if err = s.Transform(id, "right", 25, RoomSpec{DeskCount: 5}); err != nil {
		t.Fatal(err)
	}
	moved := s.Tiles[len(s.Tiles)-1]
	if moved.DeskIDs[1] != original.DeskIDs[1] || Bounds(moved).W != 14 {
		t.Fatal("growth changed assignment or did not grow")
	}
	if err = s.Transform(id, "right", 25, RoomSpec{DeskCount: 1, Rotation: 90}); err != nil {
		t.Fatal(err)
	}
	if s.Tiles[len(s.Tiles)-1].DeskIDs[0] != original.DeskIDs[1] {
		t.Fatal("shrink dropped an assigned non-prefix desk")
	}
	before := Clone(s)
	if err = s.Transform(id, "right", 8, RoomSpec{DeskCount: 1}); err == nil {
		t.Fatal("overlap accepted")
	}
	if !reflect.DeepEqual(before, s) {
		t.Fatal("failed transform mutated state")
	}
	if _, err = s.Place(floor, "left", "shared", 45, RoomSpec{DeskCount: 24, Width: 7, Height: 7}); err == nil {
		t.Fatal("undersized room accepted")
	}
	if !reflect.DeepEqual(before, s) {
		t.Fatal("failed placement consumed identifiers")
	}
	if err = s.Validate(); err != nil {
		t.Fatal(err)
	}
}

func TestCompactBlocksRetainIdentityAndShareWalls(t *testing.T) {
	s := New(DefaultConfig())
	floor := s.AddFloor(true)
	id, err := s.Attach(floor, 2, "left", "individual", true)
	if err != nil {
		t.Fatal(err)
	}
	before := Clone(s)
	logical := RoomID(s.Tiles[len(s.Tiles)-1])
	if err = s.Compact(floor); err != nil {
		t.Fatal(err)
	}
	if !reflect.DeepEqual(before.Assignments, s.Assignments) {
		t.Fatal("assignments changed")
	}
	for _, tile := range s.Tiles {
		if tile.ID == id {
			b := Bounds(tile)
			if b.Y != 14 || RoomID(tile) != logical {
				t.Fatal("room not packed or link identity changed")
			}
		}
	}
	if err = s.Validate(); err != nil {
		t.Fatal(err)
	}
}
