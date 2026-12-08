package building

import "testing"

func assertSpineFits(t *testing.T, s State, floor string) {
	t.Helper()
	end := 7
	for _, room := range s.Tiles {
		if room.Floor == floor {
			b := Bounds(room)
			end = max(end, b.Y+b.H-1)
		}
	}
	for _, f := range s.Floors {
		if f.ID == floor && f.HallEnd != end {
			t.Fatalf("spine ends at %d, last room at %d", f.HallEnd, end)
		}
	}
	for _, part := range s.Foundation {
		if part.Floor == floor && part.Type == "hallway" && part.Y+part.Height-1 > end {
			t.Fatal("foundation extends beyond all rooms")
		}
	}
	if err := s.Validate(); err != nil {
		t.Fatal(err)
	}
}

func TestSpineAutomaticallyGrowsAndShrinksExactlyToRooms(t *testing.T) {
	s := New(DefaultConfig())
	floor := s.AddFloor(true)
	assertSpineFits(t, s, floor)
	initial := s.Floors[0].HallEnd
	id, err := s.Place(floor, "left", "individual", 32, RoomSpec{DeskCount: 1})
	if err != nil {
		t.Fatal(err)
	}
	assertSpineFits(t, s, floor)
	if s.Floors[0].HallEnd <= initial {
		t.Fatal("placing room did not grow spine")
	}
	if err = s.Transform(id, "right", 25, RoomSpec{DeskCount: 2}); err != nil {
		t.Fatal(err)
	}
	assertSpineFits(t, s, floor)
	if err = s.Remove(id); err != nil {
		t.Fatal(err)
	}
	assertSpineFits(t, s, floor)
	if s.Floors[0].HallEnd != initial {
		t.Fatal("removing last room left a hallway tail")
	}
	s.Floors[0].Bays = 6
	s.Floors[0].Manual = true
	s.RefreshFoundation()
	assertSpineFits(t, s, floor)
	if s.Floors[0].HallEnd != initial {
		t.Fatal("manual floor kept unnecessary corridor")
	}
}
