package main

import (
	"math"
	"testing"
	"time"
)

func TestPlayerCollisionSweepsAndOverlapRecovery(t *testing.T) {
	self := &Player{UserID: "self", Floor: "hq", X: 10.5, Y: 10.5}
	other := &Player{UserID: "other", Floor: "hq", X: 12.5, Y: 10.5, Posture: "sitting", Status: "offline"}
	o := &Office{Players: map[string]*Player{"self": self, "other": other}}
	for _, tc := range []struct {
		name     string
		from, to Point
		want     bool
	}{
		{"contact", Point{11.5, 10.5}, Point{12, 10.5}, false},
		{"tunneling", Point{10.5, 10.5}, Point{14.5, 10.5}, false},
		{"diagonal crossing", Point{11.5, 9.5}, Point{13.5, 11.5}, false},
		{"passing alongside", Point{10.5, 11.5}, Point{14.5, 11.5}, true},
		{"existing overlap can separate", Point{12.4, 10.5}, Point{11.8, 10.5}, true},
		{"existing overlap cannot deepen", Point{12.2, 10.5}, Point{12.4, 10.5}, false},
		{"existing overlap cannot cross through", Point{12.2, 10.5}, Point{13, 10.5}, false},
	} {
		t.Run(tc.name, func(t *testing.T) {
			if got := playersClear(o, self, "hq", tc.from, tc.to); got != tc.want {
				t.Fatalf("clear = %v, want %v", got, tc.want)
			}
		})
	}
	other.Floor = "upstairs"
	if !playersClear(o, self, "hq", Point{10.5, 10.5}, Point{14.5, 10.5}) {
		t.Fatal("another floor blocked movement")
	}
}

func TestAuthoritativeKeyboardMovementStopsAtOtherPlayer(t *testing.T) {
	p, _, tid, alice, bob := setup(t)
	getSnapshot(t, p, tid, alice)
	o := p.offices[tid]
	q, other := o.Players[alice], o.Players[bob]
	q.X, q.Y, other.X, other.Y = 10.5, 10.5, 12.5, 10.5
	q.path, q.Posture = nil, "standing"
	q.Viewing = true
	now := time.Now()
	for i := range 30 {
		at := now.Add(time.Duration(i) * 100 * time.Millisecond)
		q.lastInput, q.lastSeen, q.lastActivity, q.dx = at, at, at, 1
		p.advance(o, at, 0.1)
		if math.Hypot(q.X-other.X, q.Y-other.Y) < playerSeparation-1e-8 {
			t.Fatal("keyboard movement overlapped another player")
		}
	}
	if q.X <= 10.5 || q.X > other.X-playerSeparation {
		t.Fatalf("player failed to approach and stop: x=%f", q.X)
	}
}

func TestAutomaticWalkingReplansAroundNewPlayerObstruction(t *testing.T) {
	p, _, tid, alice, bob := setup(t)
	getSnapshot(t, p, tid, alice)
	o := p.offices[tid]
	q, other := o.Players[alice], o.Players[bob]
	q.X, q.Y, other.X, other.Y = 10.5, 10.5, 24.5, 10.5
	q.Viewing, other.Viewing = false, false
	goal := Point{14.5, 10.5}
	q.path = findOfficePath(o, q, goal)
	other.X = 12.5 // Move onto the existing route after it was planned.
	for range 100 {
		p.advance(o, time.Now(), 0.1)
		if math.Hypot(q.X-other.X, q.Y-other.Y) < playerSeparation-1e-8 {
			t.Fatal("automatic walking crossed a player")
		}
	}
	if math.Hypot(q.X-goal.X, q.Y-goal.Y) > 0.02 {
		t.Fatalf("failed to reroute through the other hallway lane: %+v", q)
	}
	if route := findOfficePath(o, q, Point{other.X, other.Y}); len(route) != 0 {
		t.Fatal("accepted an occupied destination")
	}
}

func TestFinalWaypointCannotSnapThroughPlayer(t *testing.T) {
	p, _, tid, alice, bob := setup(t)
	getSnapshot(t, p, tid, alice)
	o := p.offices[tid]
	q, other := o.Players[alice], o.Players[bob]
	q.X, q.Y, other.X, other.Y = 11.5, 10.5, 12.5, 10.5
	q.Viewing, other.Viewing = false, false
	q.path = []Point{{13.5, 10.5}}
	p.advance(o, time.Now(), 1)
	if q.X != 11.5 {
		t.Fatal("final waypoint snapped through another player")
	}
}

func TestHeadOnPlayersCannotSwapOrOverlap(t *testing.T) {
	p, _, tid, alice, bob := setup(t)
	getSnapshot(t, p, tid, alice)
	o := p.offices[tid]
	a, b := o.Players[alice], o.Players[bob]
	a.X, a.Y, b.X, b.Y = 10.5, 10.5, 12.5, 10.5
	a.Viewing, b.Viewing = true, true
	a.path, b.path = nil, nil
	now := time.Now()
	for i := range 30 {
		at := now.Add(time.Duration(i) * 100 * time.Millisecond)
		for _, q := range []*Player{a, b} {
			q.lastSeen, q.lastActivity, q.lastInput = at, at, at
		}
		a.dx, b.dx = 1, -1
		p.advance(o, at, 0.1)
		if a.X >= b.X || math.Hypot(a.X-b.X, a.Y-b.Y) < playerSeparation-1e-8 {
			t.Fatal("head-on players overlapped or swapped places")
		}
	}
	spot, ok := availableArrival(o, a, "hq", Point{b.X, b.Y})
	if !ok || math.Hypot(spot.X-b.X, spot.Y-b.Y) < playerSeparation {
		t.Fatal("floor arrival used an occupied point")
	}
}
