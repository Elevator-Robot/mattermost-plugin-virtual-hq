package main

import "math"

// A small feet-level circle, not the full sprite, leaves room to pass in halls.
const playerSeparation = 0.56

func playersClear(o *Office, self *Player, floor string, from, to Point) bool {
	for _, other := range o.Players {
		if other == self || other.Floor != floor {
			continue
		}
		dx, dy := to.X-from.X, to.Y-from.Y
		start := math.Hypot(from.X-other.X, from.Y-other.Y)
		end := math.Hypot(to.X-other.X, to.Y-other.Y)
		// Legacy/synchronization overlaps must allow moving apart, never deeper.
		if start < playerSeparation && end > start+1e-9 &&
			(from.X-other.X)*dx+(from.Y-other.Y)*dy >= 0 {
			continue
		}
		t := 0.0
		if length := dx*dx + dy*dy; length > 0 {
			t = math.Max(0, math.Min(1, ((other.X-from.X)*dx+(other.Y-from.Y)*dy)/length))
		}
		if math.Hypot(from.X+t*dx-other.X, from.Y+t*dy-other.Y) < playerSeparation-1e-9 {
			return false
		}
	}
	return true
}

func findOfficePath(o *Office, self *Player, goal Point) []Point {
	return findPathChecking(o.Layout, self.Floor, Point{self.X, self.Y}, goal, func(from, to Point) bool {
		return playersClear(o, self, self.Floor, from, to)
	})
}

func replanAroundPlayers(o *Office, self *Player) {
	if len(self.path) > 0 {
		if route := findOfficePath(o, self, self.path[len(self.path)-1]); len(route) > 0 {
			self.path = route
		}
		// If temporarily blocked, wait and retry; never teleport through anyone.
	}
}

func availableArrival(o *Office, self *Player, floor string, preferred Point) (Point, bool) {
	blocks := o.Layout.colliders(floor)
	clear := func(point Point) bool {
		return walkableWithBlocks(o.Layout, blocks, point.X, point.Y) && playersClear(o, self, floor, point, point)
	}
	if clear(preferred) {
		return preferred, true
	}
	best, distance := Point{}, math.Inf(1)
	for y := 1; y < o.Layout.Height-1; y++ {
		for x := 1; x < o.Layout.Width-1; x++ {
			point := Point{float64(x) + 0.5, float64(y) + 0.5}
			if d := math.Hypot(point.X-preferred.X, point.Y-preferred.Y); d < distance && clear(point) {
				best, distance = point, d
			}
		}
	}
	return best, !math.IsInf(distance, 1)
}
