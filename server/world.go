package main

import (
	"errors"
	"math"
	"slices"
	"time"

	"github.com/mattermost/mattermost/server/public/model"
	"github.com/mattermost/mattermost/server/public/plugin"
)

func (p *Plugin) run() {
	defer close(p.done)
	tick := time.NewTicker(100 * time.Millisecond)
	status := time.NewTicker(15 * time.Second)
	roster := time.NewTicker(time.Minute)
	defer tick.Stop()
	defer status.Stop()
	defer roster.Stop()
	for {
		select {
		case <-p.stop:
			return
		case now := <-tick.C:
			p.mu.Lock()
			if p.master && p.settings.Enabled {
				for _, o := range p.offices {
					if !slices.Contains(p.settings.EligibleTeamIDs, o.TeamID) {
						continue
					}
					p.advance(o, now, 0.1)
					p.broadcast(o)
				}
			}
			p.mu.Unlock()
		case <-status.C:
			p.mu.Lock()
			for _, o := range p.offices {
				if viewers(o) > 0 {
					p.presence(o)
				}
			}
			p.mu.Unlock()
		case now := <-roster.C:
			p.mu.Lock()
			if p.master && p.settings.Enabled && p.settings.Building != nil {
				for _, tid := range p.settings.EligibleTeamIDs {
					if _, err := p.office(tid); err != nil {
						p.API.LogWarn("Office initialization deferred", "team_id", tid)
					}
				}
			}
			for _, o := range p.offices {
				if p.master && p.settings.Enabled && slices.Contains(p.settings.EligibleTeamIDs, o.TeamID) && (viewers(o) > 0 || o.Building != nil) {
					if err := p.refreshRoster(o); err != nil {
						p.API.LogWarn("Virtual HQ roster refresh failed", "team_id", o.TeamID, "error", err.Error())
					}
				}
			}
			for uid, b := range p.limits {
				if now.Sub(b.at) > 5*time.Minute {
					delete(p.limits, uid)
				}
			}
			p.mu.Unlock()
		}
	}
}

func viewers(o *Office) int {
	n := 0
	for _, q := range o.Players {
		if q.Viewing {
			n++
		}
	}
	return n
}

func (p *Plugin) presence(o *Office) {
	ids := make([]string, 0, len(o.Players))
	for uid, q := range o.Players {
		if q.Viewing {
			m, e := p.API.GetTeamMember(o.TeamID, uid)
			if e != nil || m == nil || m.DeleteAt != 0 || !p.API.HasPermissionToTeam(uid, o.TeamID, model.PermissionViewMembers) {
				q.Viewing, q.clientID = false, ""
				returnToDesk(o, q)
				continue
			}
		}
		ids = append(ids, uid)
	}
	statuses, e := p.API.GetUserStatusesByIds(ids)
	if e != nil {
		return // Preserve the last known status; never infer it from office input.
	}
	for _, s := range statuses {
		if q := o.Players[s.UserId]; q != nil && q.Status != s.Status {
			q.Status = s.Status
			o.dirty = true
		}
	}
}

func returnToDesk(o *Office, q *Player) {
	d := deskFor(o, q.DeskID)
	q.dx, q.dy, q.seatID = 0, 0, ""
	if q.Floor != d.Floor {
		// Cross-floor travel cannot be walked: arrive at the home floor's elevator first.
		for _, f := range o.Layout.Floors {
			if f.ID == d.Floor {
				arrival, ok := availableArrival(o, q, d.Floor, f.Spawn)
				if !ok {
					return
				}
				q.Floor, q.X, q.Y = d.Floor, arrival.X, arrival.Y
			}
		}
	}
	q.path = findOfficePath(o, q, d.Seat)
	if len(q.path) == 0 {
		q.path = findPath(o.Layout, q.Floor, Point{q.X, q.Y}, d.Seat)
	}
	q.sitAtEnd, q.Posture = true, "returning"
	if len(q.path) == 0 {
		// Only malformed/unreachable state should need this safety fallback.
		if playersClear(o, q, d.Floor, d.Seat, d.Seat) {
			q.X, q.Y, q.Posture, q.Direction = d.Seat.X, d.Seat.Y, "sitting", 3
		} else {
			q.path = []Point{d.Seat}
		}
	}
	o.dirty = true
}

func (p *Plugin) advance(o *Office, now time.Time, dt float64) {
	active := false
	for _, q := range o.Players {
		if q.Viewing || len(q.path) > 0 {
			active = true
			break
		}
	}
	if !active {
		return
	}
	blocks := map[string][]Object{}
	for _, f := range o.Layout.Floors {
		blocks[f.ID] = o.Layout.colliders(f.ID)
	}
	ids := make([]string, 0, len(o.Players))
	for id := range o.Players {
		ids = append(ids, id)
	}
	slices.Sort(ids)
	for _, id := range ids {
		q := o.Players[id]
		if q.Viewing && now.Sub(q.lastSeen) > 35*time.Second {
			q.Viewing, q.clientID = false, ""
			returnToDesk(o, q)
		}
		if q.Viewing && q.Posture != "returning" && now.Sub(q.lastActivity) >= time.Duration(p.settings.InactivitySeconds)*time.Second {
			d := deskFor(o, q.DeskID)
			if q.Posture != "sitting" || q.Floor != d.Floor || math.Hypot(q.X-d.Seat.X, q.Y-d.Seat.Y) > 0.1 {
				returnToDesk(o, q)
			}
		}
		if now.Sub(q.lastInput) > 450*time.Millisecond {
			q.dx, q.dy = 0, 0 // Lost key-up/network packets must not cause runaway movement.
		}
		dx, dy := q.dx, q.dy
		if len(q.path) > 0 {
			target := q.path[0]
			dx, dy = target.X-q.X, target.Y-q.Y
			dist := math.Hypot(dx, dy)
			if dist <= speed*dt {
				if !playersClear(o, q, q.Floor, Point{q.X, q.Y}, target) {
					replanAroundPlayers(o, q)
					continue
				}
				q.X, q.Y, q.path = target.X, target.Y, q.path[1:]
				o.dirty = true
				if len(q.path) == 0 {
					q.Posture = "standing"
					if q.sitAtEnd {
						q.Posture, q.Direction = "sitting", 3
						for _, object := range o.Layout.Objects {
							if object.ID == q.seatID && object.Kind == "sofa" {
								q.Direction = 0
							}
						}
					}
					q.sitAtEnd = false
				}
				continue
			}
		}
		length := math.Hypot(dx, dy)
		if length == 0 {
			continue
		}
		dx, dy = dx/length*speed*dt, dy/length*speed*dt
		ox, oy := q.X, q.Y
		clearX := playersClear(o, q, q.Floor, Point{q.X, q.Y}, Point{q.X + dx, q.Y})
		if clearX && walkableWithBlocks(o.Layout, blocks[q.Floor], q.X+dx, q.Y) {
			q.X += dx
		}
		clearY := playersClear(o, q, q.Floor, Point{q.X, q.Y}, Point{q.X, q.Y + dy})
		if clearY && walkableWithBlocks(o.Layout, blocks[q.Floor], q.X, q.Y+dy) {
			q.Y += dy
		}
		if q.X == ox && q.Y == oy {
			if !clearX || !clearY {
				replanAroundPlayers(o, q)
			} else {
				q.path = nil
			}
			continue
		}
		if !clearX || !clearY {
			replanAroundPlayers(o, q)
		}
		q.Direction = direction(dx, dy)
		if q.Posture != "returning" {
			q.Posture = "standing"
		}
		o.dirty = true
	}
}

func direction(dx, dy float64) int {
	if math.Abs(dx) > math.Abs(dy) {
		if dx > 0 {
			return 2
		}
		return 1
	}
	if dy < 0 {
		return 3
	}
	return 0
}

func (p *Plugin) broadcast(o *Office) {
	if !o.dirty || viewers(o) == 0 {
		return
	}
	o.seq++
	// Full rosters only when identity/appearance/presence changes. Ordinary movement
	// carries just changed positions, never repeated names or character preferences.
	list := make([]Player, 0, len(o.Players))
	type motion struct {
		UserID    string  `json:"user_id"`
		X         float64 `json:"x"`
		Y         float64 `json:"y"`
		Direction int     `json:"direction"`
		Posture   string  `json:"posture"`
		Viewing   bool    `json:"viewing"`
		Floor     string  `json:"floor"`
	}
	positions := []motion{}
	full := len(o.lastSent) != len(o.Players)
	for _, q := range o.Players {
		copy := *q
		copy.Avatar = effectiveAvatar(copy.Avatar, p.settings)
		list = append(list, copy)
		old, exists := o.lastSent[q.UserID]
		if !exists || old.Name != q.Name || old.Username != q.Username || old.Avatar != q.Avatar || old.Status != q.Status || old.DeskID != q.DeskID {
			full = true
		}
		if !exists || old.X != q.X || old.Y != q.Y || old.Direction != q.Direction || old.Posture != q.Posture || old.Viewing != q.Viewing || old.Floor != q.Floor {
			positions = append(positions, motion{q.UserID, q.X, q.Y, q.Direction, q.Posture, q.Viewing, q.Floor})
		}
	}
	data := map[string]any{"team_id": o.TeamID, "sequence": o.seq, "server_time": time.Now().UnixMilli()}
	if full {
		data["players"] = list
	} else if len(positions) > 0 {
		data["positions"] = positions
	} else {
		o.dirty = false
		return
	}
	wire, err := eventPayload(data)
	if err != nil {
		o.dirty = false
		p.API.LogWarn("Virtual HQ state could not be serialized")
		return
	}
	for uid, q := range o.Players {
		if q.Viewing {
			p.API.PublishWebSocketEvent("state", wire, &model.WebsocketBroadcast{UserId: uid, TeamId: o.TeamID, ReliableClusterSend: false})
		}
	}
	o.lastSent = map[string]Player{}
	for _, q := range o.Players {
		o.lastSent[q.UserID] = *q
	}
	o.dirty = false
}

func (p *Plugin) act(o *Office, q *Player, a Action, now time.Time) error {
	switch a.Kind {
	case "heartbeat":
		return nil
	case "activity":
		q.lastActivity = now
		return nil
	case "leave":
		q.Viewing, q.clientID = false, ""
		returnToDesk(o, q)
		return nil
	case "return":
		q.lastActivity = now
		returnToDesk(o, q)
	case "stand":
		q.Posture, q.path, q.sitAtEnd, q.seatID = "standing", nil, false, ""
		q.lastActivity = now
	case "walk":
		if !walkable(o.Layout, q.Floor, a.X, a.Y) {
			return errors.New("that destination is not walkable")
		}
		path := findOfficePath(o, q, Point{a.X, a.Y})
		if len(path) == 0 {
			return errors.New("no walkable route to that destination")
		}
		q.path, q.dx, q.dy, q.sitAtEnd, q.Posture, q.seatID = path, 0, 0, false, "walking", ""
		q.lastActivity = now
	case "sit":
		var seat *Point
		if a.Target == "desk" {
			d := deskFor(o, q.DeskID)
			if q.Floor != d.Floor {
				return errors.New("return to your desk to change floors")
			}
			seat = &d.Seat
		} else {
			for _, object := range o.Layout.Objects {
				if object.ID == a.Target && object.Floor == q.Floor && object.Seat != nil {
					seat = object.Seat
				}
			}
		}
		if seat == nil || math.Hypot(q.X-seat.X, q.Y-seat.Y) > 4 {
			return errors.New("approach an available seat first")
		}
		for _, other := range o.Players {
			// "desk" resolves to this user's uniquely assigned desk, not one
			// shared seat identifier. Only communal object seats need a lease.
			if a.Target != "desk" && other.UserID != q.UserID && other.Floor == q.Floor && (other.Posture == "sitting" || other.sitAtEnd) && other.seatID == a.Target {
				return errors.New("this seat is occupied")
			}
		}
		path := findOfficePath(o, q, *seat)
		if len(path) == 0 {
			return errors.New("seat is unreachable")
		}
		q.path, q.sitAtEnd, q.seatID, q.dx, q.dy = path, true, a.Target, 0, 0
		q.Posture, q.lastActivity = "walking", now
	case "wave", "reaction", "speech", "coffee", "celebrate":
		if a.Kind == "speech" && (!p.settings.Features.Speech || !cleanSpeech(a.Text)) {
			return errors.New("speech is disabled or exceeds 120 characters")
		}
		if a.Kind != "speech" && !p.settings.Features.Reactions {
			return errors.New("reactions are disabled")
		}
		if now.Sub(q.lastSocial) < 2*time.Second {
			return errors.New("give your teammates a moment between reactions")
		}
		text := a.Text
		switch a.Kind {
		case "wave":
			text = "👋"
		case "reaction":
			if !slices.Contains([]string{"👋", "☕", "✨", "💡", "🎉", "❤️", "👍"}, text) {
				return errors.New("unknown reaction")
			}
		case "coffee", "celebrate":
			kind := "coffee"
			text = "☕"
			if a.Kind == "celebrate" {
				kind, text = "arcade", "🎉"
			}
			near := false
			for _, object := range o.Layout.Objects {
				if object.Kind == kind && object.Floor == q.Floor && math.Hypot(q.X-(object.X+object.W/2), q.Y-(object.Y+object.H)) <= 4 {
					near = true
				}
			}
			if !near {
				return errors.New("approach the interactive object first")
			}
		}
		q.lastSocial, q.lastActivity = now, now
		for uid, viewer := range o.Players {
			if viewer.Viewing && viewer.Floor == q.Floor {
				p.publish("social", map[string]any{"team_id": o.TeamID, "user_id": q.UserID, "text": text, "kind": a.Kind, "expires_at": now.Add(6 * time.Second).UnixMilli()}, &model.WebsocketBroadcast{UserId: uid, TeamId: o.TeamID})
			}
		}
	case "floor":
		near := false
		for _, object := range o.Layout.Objects {
			if object.Kind == "elevator" && object.Floor == q.Floor && math.Hypot(q.X-(object.X+object.W/2), q.Y-(object.Y+object.H)) <= 4 {
				near = true
			}
		}
		if !near {
			return errors.New("approach the elevator first")
		}
		found := false
		for _, f := range o.Layout.Floors {
			if f.ID == a.Target {
				if q.Floor != f.ID {
					arrival, ok := availableArrival(o, q, f.ID, f.Spawn)
					if !ok {
						return errors.New("that floor has no unoccupied arrival point")
					}
					q.Floor, q.X, q.Y = f.ID, arrival.X, arrival.Y
				}
				q.path, q.dx, q.dy, q.Posture = nil, 0, 0, "standing"
				found = true
			}
		}
		if !found {
			return errors.New("floor unavailable")
		}
		q.lastActivity = now
	default:
		return errors.New("unknown office interaction")
	}
	o.dirty = true
	return nil
}

// Membership hooks revoke recipients immediately; periodic refresh catches missed hooks.
func (p *Plugin) UserHasLeftTeam(_ *plugin.Context, member *model.TeamMember, _ *model.User) {
	if member == nil {
		return
	}
	p.mu.Lock()
	if o := p.offices[member.TeamId]; o != nil {
		delete(o.Players, member.UserId)
		o.dirty = true
	}
	p.mu.Unlock()
	p.reconcileMembership(member.TeamId)
}
func (p *Plugin) UserHasJoinedTeam(_ *plugin.Context, member *model.TeamMember, _ *model.User) {
	if member != nil {
		p.reconcileMembership(member.TeamId)
	}
}

func (p *Plugin) UserHasBeenDeactivated(_ *plugin.Context, user *model.User) {
	if user == nil {
		return
	}
	p.mu.Lock()
	teams := append([]string(nil), p.settings.EligibleTeamIDs...)
	for _, o := range p.offices {
		delete(o.Players, user.Id)
		o.dirty = true
	}
	p.mu.Unlock()
	for _, tid := range teams {
		p.reconcileMembership(tid)
	}
}
