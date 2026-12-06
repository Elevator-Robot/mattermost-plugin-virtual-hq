package building

import (
	"fmt"
	"reflect"
	"testing"
)

func employees(n int) []Occupant {
	out := []Occupant{}
	for i := range n {
		out = append(out, Occupant{fmt.Sprintf("employee-%04d", i), "human"})
	}
	return out
}
func TestRepresentativeOrganizations(t *testing.T) {
	for _, n := range []int{1, 4, 5, 20, 50, 100, 500} {
		t.Run(fmt.Sprint(n), func(t *testing.T) {
			s := New(DefaultConfig())
			if err := s.Reconcile(employees(n)); err != nil {
				t.Fatal(err)
			}
			if err := s.Validate(); err != nil {
				t.Fatal(err)
			}
			if len(s.Assignments) != n {
				t.Fatal("missing workstation")
			}
			before := Clone(s)
			if err := s.Reconcile(employees(n)); err != nil {
				t.Fatal(err)
			}
			if !reflect.DeepEqual(before, s) {
				t.Fatal("duplicate event changed state")
			}
			if n > 32 && len(s.Floors) < 2 {
				t.Fatal("floor did not expand")
			}
		})
	}
}
func TestOffboardingPreservesManualFacilitiesAndRemainingOwners(t *testing.T) {
	s := New(DefaultConfig())
	_ = s.Reconcile(employees(100))
	owner := s.Assignments["employee-0000"]
	upper := s.Floors[len(s.Floors)-1].ID
	_, err := s.Attach(upper, 2, "right", "meeting", true)
	if err != nil {
		t.Fatal(err)
	}
	if err = s.Reconcile(employees(1)); err != nil {
		t.Fatal(err)
	}
	if s.Assignments["employee-0000"] != owner {
		t.Fatal("existing employee moved")
	}
	found := false
	for _, f := range s.Floors {
		if f.ID == upper {
			found = true
		}
	}
	if !found {
		t.Fatal("manually customized floor removed")
	}
	for _, tile := range s.Tiles {
		if !tile.Manual && tile.Floor != s.Floors[0].ID {
			t.Fatal("empty generated room survived")
		}
	}
	if err = s.Validate(); err != nil {
		t.Fatal(err)
	}
}
func TestRegistryPlacementAndProtectedFoundation(t *testing.T) {
	s := New(DefaultConfig())
	floor := s.AddFloor(true)
	if _, err := s.Attach(floor, 0, "left", "empty", true); err == nil {
		t.Fatal("overlap accepted")
	}
	if err := s.Remove(s.Tiles[0].ID); err == nil {
		t.Fatal("foundation removed")
	}
	for kind, d := range Catalog {
		if len(d.Connections) == 0 || len(d.Assets) == 0 || len(d.Walkable) == 0 || len(d.Boundaries) == 0 {
			t.Fatalf("missing tile contract: %s", kind)
		}
	}
	if _, err := s.Attach(floor, 1, "left", "individual", true); err != nil {
		t.Fatal(err)
	}
	if err := s.Reconcile(append(employees(1), Occupant{"agent:assistant", "agent"})); err != nil {
		t.Fatal(err)
	}
	if s.Occupants["agent:assistant"].Kind != "agent" {
		t.Fatal("nonhuman identity lost")
	}
	if err := s.Validate(); err != nil {
		t.Fatal(err)
	}
}
func BenchmarkReconcile500(b *testing.B) {
	people := employees(500)
	for b.Loop() {
		s := New(DefaultConfig())
		if err := s.Reconcile(people); err != nil {
			b.Fatal(err)
		}
	}
}
