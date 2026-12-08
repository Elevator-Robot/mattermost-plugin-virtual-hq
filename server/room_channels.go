package main

import (
	"encoding/json"
	"net/http"
	"sort"

	"github.com/mattermost/mattermost/server/public/model"
)

type roomChannelChoice struct {
	ID          string            `json:"id"`
	Name        string            `json:"name"`
	DisplayName string            `json:"display_name"`
	Type        model.ChannelType `json:"type"`
}

func (p *Plugin) readableRoomChannel(uid, tid, cid string) (*model.Channel, bool) {
	c, e := p.API.GetChannel(cid)
	if e != nil || c == nil || c.TeamId != tid || c.DeleteAt != 0 || (c.Type != model.ChannelTypeOpen && c.Type != model.ChannelTypePrivate) {
		return nil, false
	}
	m, e := p.API.GetChannelMember(cid, uid)
	if e != nil || m == nil || !p.API.HasPermissionToChannel(uid, cid, model.PermissionReadChannel) {
		return nil, false
	}
	return c, true
}

// ServeHTTP holds mu and has already checked office/team eligibility. Room links
// are explicit admin edits; neither creating rooms nor listing choices links one.
func (p *Plugin) roomChannels(w http.ResponseWriter, r *http.Request, uid string, o *Office) {
	if !p.isAdmin(uid) {
		fail(w, 403, "system administrator permission required")
		return
	}
	roomID := r.URL.Query().Get("room")
	var command struct {
		Version   int    `json:"version"`
		RoomID    string `json:"room_id"`
		ChannelID string `json:"channel_id"`
	}
	if r.Method == "POST" {
		if decode(w, r, &command) != nil {
			fail(w, 400, "invalid room channel link")
			return
		}
		roomID = command.RoomID
	} else if r.Method != "GET" {
		fail(w, 405, "method not allowed")
		return
	}
	found := false
	for _, room := range o.Layout.Rooms {
		found = found || room.ID == roomID
	}
	if !found {
		fail(w, 404, "room not found")
		return
	}
	if r.Method == "GET" {
		channels, e := p.API.GetChannelsForTeamForUser(o.TeamID, uid, false)
		if e != nil {
			fail(w, 503, "channel choices unavailable")
			return
		}
		choices := []roomChannelChoice{}
		var current *roomChannelChoice
		cid := p.settings.RoomChannels[o.TeamID][roomID]
		for _, c := range channels {
			if c == nil {
				continue
			}
			// Membership and read permission are independently enforced, even if
			// the upstream listing unexpectedly includes a foreign/private entry.
			channel, ok := p.readableRoomChannel(uid, o.TeamID, c.Id)
			if !ok {
				continue
			}
			choice := roomChannelChoice{channel.Id, channel.Name, channel.DisplayName, channel.Type}
			choices = append(choices, choice)
			if channel.Id == cid {
				copy := choice
				current = &copy
			}
		}
		sort.Slice(choices, func(i, j int) bool {
			if choices[i].DisplayName == choices[j].DisplayName {
				return choices[i].ID < choices[j].ID
			}
			return choices[i].DisplayName < choices[j].DisplayName
		})
		reply(w, map[string]any{"version": p.settings.Version, "room_id": roomID, "linked": cid != "", "channel": current, "choices": choices})
		return
	}
	if command.Version != p.settings.Version {
		fail(w, 409, "room links changed; reload before saving")
		return
	}
	if command.ChannelID != "" {
		if !model.IsValidId(command.ChannelID) {
			fail(w, 400, "choose a valid chat channel")
			return
		}
		if _, ok := p.readableRoomChannel(uid, o.TeamID, command.ChannelID); !ok {
			fail(w, 403, "choose an active public or private channel you belong to in this team")
			return
		}
	}
	if p.settings.RoomChannels[o.TeamID][roomID] == command.ChannelID {
		reply(w, p.snapshot(o, uid))
		return
	}
	next := p.settings
	next.RoomChannels = map[string]map[string]string{}
	for tid, links := range p.settings.RoomChannels {
		next.RoomChannels[tid] = map[string]string{}
		for room, cid := range links {
			next.RoomChannels[tid][room] = cid
		}
	}
	if next.RoomChannels[o.TeamID] == nil {
		next.RoomChannels[o.TeamID] = map[string]string{}
	}
	if command.ChannelID == "" {
		delete(next.RoomChannels[o.TeamID], roomID)
	} else {
		next.RoomChannels[o.TeamID][roomID] = command.ChannelID
	}
	if len(next.RoomChannels[o.TeamID]) > 40 || len(next.RoomChannels) > 20 {
		fail(w, 400, "room link limit reached")
		return
	}
	next.Version++
	raw, _ := json.Marshal(next)
	ok, e := p.API.KVCompareAndSet("settings/v1", p.settingsRaw, raw)
	if e != nil {
		fail(w, 503, "room link could not be saved; nothing changed")
		return
	}
	if !ok {
		// Adopt the winning record so a refreshed picker can recover without a
		// plugin restart. Never retry the user's write against a newer version.
		winner, err := p.API.KVGet("settings/v1")
		var settings Settings
		if err == nil && json.Unmarshal(winner, &settings) == nil && p.validateSettings(settings) == nil {
			p.settings, p.settingsRaw = settings, winner
		}
		fail(w, 409, "room links changed; reload before saving")
		return
	}
	p.settings, p.settingsRaw = next, raw
	for userID, q := range o.Players {
		if q.Viewing {
			p.publish("reload", map[string]any{"team_id": o.TeamID}, &model.WebsocketBroadcast{UserId: userID, TeamId: o.TeamID})
		}
	}
	o.dirty = true
	reply(w, p.snapshot(o, uid))
}
