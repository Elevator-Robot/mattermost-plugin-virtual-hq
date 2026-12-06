package main

import (
	"encoding/json"
	"errors"
	"net/http"
	"slices"

	"github.com/mattermost/mattermost/server/public/model"
)

func (p *Plugin) admin(w http.ResponseWriter, r *http.Request, uid string) {
	if !p.isAdmin(uid) {
		fail(w, 403, "system administrator permission required")
		return
	}
	p.mu.Lock()
	defer p.mu.Unlock()
	switch r.Method {
	case "GET":
		type teamChoice struct {
			ID   string `json:"id"`
			Name string `json:"name"`
		}
		teams, e := p.API.GetTeams()
		if e != nil {
			fail(w, 503, "team list unavailable")
			return
		}
		choices := []teamChoice{}
		for _, t := range teams {
			if t.DeleteAt == 0 {
				choices = append(choices, teamChoice{t.Id, t.DisplayName})
			}
		}
		reply(w, map[string]any{"settings": p.settings, "teams": choices, "master_enabled": p.master})
	case "POST":
		var settings Settings
		if decode(w, r, &settings) != nil {
			fail(w, 400, "invalid settings JSON")
			return
		}
		if settings.Version != p.settings.Version {
			fail(w, 409, "configuration changed; reload before saving")
			return
		}
		if err := p.validateSettings(settings); err != nil {
			fail(w, 400, err.Error())
			return
		}
		settings.Version++
		raw, _ := json.Marshal(settings)
		ok, e := p.API.KVCompareAndSet("settings/v1", p.settingsRaw, raw)
		if e != nil {
			fail(w, 503, "configuration storage unavailable")
			return
		}
		if !ok {
			fail(w, 409, "configuration changed; restart plugin and reload")
			return
		}
		p.settings, p.settingsRaw = settings, raw
		for _, o := range p.offices {
			// Tell only current authorized viewers to reload; never send room/channel IDs.
			for userID, q := range o.Players {
				if q.Viewing {
					p.publish("reload", map[string]any{"team_id": o.TeamID}, &model.WebsocketBroadcast{UserId: userID, TeamId: o.TeamID})
				}
				if !settings.Enabled || !slices.Contains(settings.EligibleTeamIDs, o.TeamID) {
					q.Viewing, q.clientID = false, ""
					returnToDesk(o, q)
				}
			}
			o.dirty = true
		}
		reply(w, map[string]any{"settings": settings})
	default:
		fail(w, 405, "method not allowed")
	}
}

func (p *Plugin) validateSettings(s Settings) error {
	if s.Building != nil {
		if err := s.Building.Validate(); err != nil {
			return err
		}
	}
	if len(s.EligibleTeamIDs) > 20 || s.InactivitySeconds < 60 || s.InactivitySeconds > 3600 || len(s.Accessories) < 1 || len(s.Accessories) > 4 || !slices.Contains(s.Accessories, 0) || len(s.RoomChannels) > 20 {
		return errors.New("use 1–60 inactivity minutes, up to 20 teams, and include the no-accessory option")
	}
	seen := map[string]bool{}
	for _, tid := range s.EligibleTeamIDs {
		if !model.IsValidId(tid) || seen[tid] {
			return errors.New("invalid or duplicate eligible team")
		}
		t, e := p.API.GetTeam(tid)
		if e != nil || t.DeleteAt != 0 {
			return errors.New("eligible team does not exist")
		}
		seen[tid] = true
	}
	accessories := map[int]bool{}
	for _, a := range s.Accessories {
		if a < 0 || a > 3 || accessories[a] {
			return errors.New("unknown accessory")
		}
		accessories[a] = true
	}
	limits := map[string]int{"skin": 6, "hair": 4, "hair_color": 6, "shirt": 8, "style": 3}
	for key, values := range s.Wardrobe {
		limit, ok := limits[key]
		if !ok || len(values) < 1 || len(values) > limit {
			return errors.New("wardrobe options must use a known category with at least one available choice")
		}
		seen := map[int]bool{}
		for _, value := range values {
			if value < 0 || value >= limit || seen[value] {
				return errors.New("invalid or duplicate wardrobe choice")
			}
			seen[value] = true
		}
	}
	for tid, channels := range s.RoomChannels {
		if !model.IsValidId(tid) || len(channels) > 40 {
			return errors.New("invalid room association")
		}
		for room, cid := range channels {
			if !slug(room) || !model.IsValidId(cid) {
				return errors.New("invalid room or channel ID")
			}
			c, e := p.API.GetChannel(cid)
			if e != nil || c.TeamId != tid || c.DeleteAt != 0 || (c.Type != model.ChannelTypeOpen && c.Type != model.ChannelTypePrivate) {
				return errors.New("associated channel must be an active public/private channel in the same team")
			}
		}
	}
	return nil
}

// ServeHTTP holds mu. Layout replacement is versioned and rejects unreachable desks.
func (p *Plugin) adminOffice(w http.ResponseWriter, r *http.Request, uid string, o *Office, operation string) {
	if !p.isAdmin(uid) {
		fail(w, 403, "system administrator permission required")
		return
	}
	if operation == "building" {
		p.adminBuilding(w, r, uid, o)
		return
	}
	if o.Building != nil && (operation == "layout" || operation == "desks") {
		fail(w, 409, "use versioned building commands for a modular office")
		return
	}
	if operation == "layout" && r.Method == "PUT" {
		var l Layout
		if decode(w, r, &l) != nil {
			fail(w, 400, "invalid layout JSON")
			return
		}
		if l.Version != o.Layout.Version {
			fail(w, 409, "layout changed; reload before saving")
			return
		}
		if l.Building != nil {
			fail(w, 400, "modular building state cannot be imported through the static layout editor")
			return
		}
		if err := validateLayout(l); err != nil {
			fail(w, 400, err.Error())
			return
		}
		for _, id := range o.Assignments {
			found := false
			for _, d := range l.Desks {
				if d.ID == id {
					found = true
				}
			}
			if !found {
				fail(w, 400, "cannot remove an assigned desk; reassign it first")
				return
			}
		}
		// Custom layout editing opts out of the predefined starter expansion rules.
		l.Expansion = nil
		l.Version++
		raw, _ := json.Marshal(l)
		if e := p.API.KVSet("layout/"+o.TeamID, raw); e != nil {
			fail(w, 503, "layout could not be saved")
			return
		}
		o.Layout = l
		for userID, q := range o.Players {
			d := deskFor(o, q.DeskID)
			q.Floor, q.X, q.Y, q.Posture, q.path, q.dx, q.dy = d.Floor, d.Seat.X, d.Seat.Y, "sitting", nil, 0, 0
			if q.Viewing {
				p.publish("reload", map[string]any{"team_id": o.TeamID}, &model.WebsocketBroadcast{UserId: userID, TeamId: o.TeamID})
			}
		}
		o.dirty = true
		reply(w, l)
		return
	}
	if operation == "desks" && r.Method == "POST" {
		var assignment struct {
			UserID string `json:"user_id"`
			DeskID int    `json:"desk_id"`
		}
		if decode(w, r, &assignment) != nil || o.Players[assignment.UserID] == nil {
			fail(w, 400, "select an eligible desk owner")
			return
		}
		found := false
		for _, d := range o.Layout.Desks {
			if d.ID == assignment.DeskID {
				found = true
			}
		}
		if !found {
			fail(w, 400, "desk does not exist")
			return
		}
		copy := map[string]int{}
		for k, v := range o.Assignments {
			copy[k] = v
		}
		old := copy[assignment.UserID]
		for userID, id := range copy {
			if id == assignment.DeskID {
				copy[userID] = old
			}
		}
		copy[assignment.UserID] = assignment.DeskID
		raw, _ := json.Marshal(copy)
		if e := p.API.KVSet("desks/"+o.TeamID, raw); e != nil {
			fail(w, 503, "desk assignment could not be saved")
			return
		}
		o.Assignments = copy
		for userID, q := range o.Players {
			if q.DeskID != copy[userID] {
				q.DeskID = copy[userID]
				returnToDesk(o, q)
			}
		}
		reply(w, copy)
		return
	}
	fail(w, 405, "method not allowed")
}
