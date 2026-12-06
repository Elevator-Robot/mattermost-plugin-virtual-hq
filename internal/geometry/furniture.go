// Package geometry shares artwork-aligned floor footprints with the web client.
package geometry

import (
	_ "embed"
	"encoding/json"
	"math"
)

//go:embed furniture.json
var artwork []byte

type Rect struct{ X, Y, W, H float64 }
type Profile struct {
	Width, Height float64
	Footprint     Rect
}

var profiles = func() map[string]Profile {
	var result map[string]Profile
	if err := json.Unmarshal(artwork, &result); err != nil {
		panic(err)
	}
	return result
}()

// Furniture is bottom-anchored and scaled by width, exactly like the renderer.
// Height is the placement anchor, not the visible sprite's aspect ratio.
func Furniture(kind string, x, y, w, h, blockH float64) Rect {
	p, ok := profiles[kind]
	if !ok {
		if blockH > 0 {
			h = blockH
		}
		return Rect{x, y, w, h}
	}
	scale := w / p.Width
	r := Rect{x + p.Footprint.X*scale, y + h - (p.Height-p.Footprint.Y)*scale, p.Footprint.W * scale, p.Footprint.H * scale}
	if blockH > 0 {
		r.H = math.Min(r.H, blockH)
	}
	return r
}

// A round foot avoids the square exclusion halo at furniture corners.
func Overlaps(r Rect, x, y, radius float64) bool {
	dx := math.Max(r.X-x, math.Max(0, x-r.X-r.W))
	dy := math.Max(r.Y-y, math.Max(0, y-r.Y-r.H))
	return dx*dx+dy*dy < radius*radius-1e-12
}

// SweptOverlaps also catches shallow footprints lying between path grid centers.
func SweptOverlaps(r Rect, ax, ay, bx, by, radius float64) bool {
	if math.Max(ax, bx)+radius <= r.X || math.Min(ax, bx)-radius >= r.X+r.W ||
		math.Max(ay, by)+radius <= r.Y || math.Min(ay, by)-radius >= r.Y+r.H {
		return false
	}
	if Overlaps(r, ax, ay, radius) || Overlaps(r, bx, by, radius) {
		return true
	}
	dx, dy := bx-ax, by-ay
	lo, hi := 0.0, 1.0
	for _, axis := range [][4]float64{{ax, dx, r.X, r.X + r.W}, {ay, dy, r.Y, r.Y + r.H}} {
		if axis[1] == 0 {
			if axis[0] < axis[2] || axis[0] > axis[3] {
				lo = 2
			}
			continue
		}
		a, b := (axis[2]-axis[0])/axis[1], (axis[3]-axis[0])/axis[1]
		lo, hi = math.Max(lo, math.Min(a, b)), math.Min(hi, math.Max(a, b))
	}
	if lo <= hi {
		return true
	}
	length := dx*dx + dy*dy
	if length == 0 {
		return false
	}
	for _, corner := range [][2]float64{{r.X, r.Y}, {r.X + r.W, r.Y}, {r.X, r.Y + r.H}, {r.X + r.W, r.Y + r.H}} {
		t := math.Max(0, math.Min(1, ((corner[0]-ax)*dx+(corner[1]-ay)*dy)/length))
		ex, ey := ax+t*dx-corner[0], ay+t*dy-corner[1]
		if ex*ex+ey*ey < radius*radius-1e-12 {
			return true
		}
	}
	return false
}
