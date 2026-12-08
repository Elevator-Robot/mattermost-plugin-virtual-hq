package main

import (
	"bytes"
	"context"
	"encoding/json"
	"testing"

	"github.com/mattermost/mattermost/server/public/model"
)

func roomLinkSetup(t *testing.T) (*Plugin, *fakeAPI, string, string, string) {
	p, a, tid, admin, user := modularSetup(t)
	getSnapshot(t, p, tid, admin)
	p.settingsRaw, _ = json.Marshal(p.settings)
	a.store["settings/v1"] = bytes.Clone(p.settingsRaw)
	return p, a, tid, admin, user
}
func addRoomChannel(a *fakeAPI, tid, name string, kind model.ChannelType) string {
	id := model.NewId()
	a.channels[id] = &model.Channel{Id: id, TeamId: tid, Name: name, DisplayName: name, Type: kind}
	return id
}
func TestRoomLinksAreExplicitVersionedAndPreserveOtherSettings(t *testing.T) {
	p, a, tid, admin, user := roomLinkSetup(t)
	path := "/api/office/" + tid + "/room-channels"
	public := addRoomChannel(a, tid, "team-chat", model.ChannelTypeOpen)
	private := addRoomChannel(a, tid, "private-chat", model.ChannelTypePrivate)
	original := bytes.Clone(a.store["settings/v1"])
	call(t, p, "GET", path+"?room=engineering", user, nil, 403)
	call(t, p, "POST", path, user, map[string]any{"version": 1, "room_id": "engineering", "channel_id": public}, 403)
	var details struct {
		Linked  bool                `json:"linked"`
		Choices []roomChannelChoice `json:"choices"`
	}
	json.Unmarshal(call(t, p, "GET", path+"?room=engineering", admin, nil, 200), &details)
	if details.Linked || len(details.Choices) != 2 {
		t.Fatal("rooms linked by default or channel choices missing")
	}
	if !bytes.Equal(original, a.store["settings/v1"]) {
		t.Fatal("listing channels changed settings")
	}
	before := p.settings
	command := map[string]any{"version": p.settings.Version, "room_id": "engineering", "channel_id": public}
	var linked Snapshot
	json.Unmarshal(call(t, p, "POST", path, admin, command, 200), &linked)
	if linked.Channels["engineering"].ID != public {
		t.Fatal("explicit link not reflected in chat snapshot")
	}
	if p.settings.InactivitySeconds != before.InactivitySeconds || p.settings.Features != before.Features {
		t.Fatal("linking overwrote unrelated settings")
	}
	// A stale edit cannot replace another administrator's link.
	command["channel_id"] = private
	call(t, p, "POST", path, admin, command, 409)
	command["version"] = p.settings.Version
	call(t, p, "POST", path, admin, command, 200)
	// Unlink only this room; keep other explicit links and channel messages.
	p.settings.RoomChannels[tid]["reception"] = public
	p.settingsRaw, _ = json.Marshal(p.settings)
	a.store["settings/v1"] = bytes.Clone(p.settingsRaw)
	command["version"] = p.settings.Version
	command["channel_id"] = ""
	call(t, p, "POST", path, admin, command, 200)
	if p.settings.RoomChannels[tid]["engineering"] != "" || p.settings.RoomChannels[tid]["reception"] != public {
		t.Fatal("unlink affected the wrong rooms")
	}
	var stored Settings
	json.Unmarshal(a.store["settings/v1"], &stored)
	if stored.RoomChannels[tid]["engineering"] != "" || stored.RoomChannels[tid]["reception"] != public {
		t.Fatal("link removal was not persisted")
	}
}

type privateRoomLinkAPI struct {
	*fakeAPI
	hidden string
}

func (a *privateRoomLinkAPI) GetChannelMember(cid, uid string) (*model.ChannelMember, *model.AppError) {
	if cid == a.hidden {
		return nil, denied()
	}
	return a.fakeAPI.GetChannelMember(cid, uid)
}
func TestRoomLinkChoicesRespectTeamMembershipPrivacyAndArchival(t *testing.T) {
	p, a, tid, admin, _ := roomLinkSetup(t)
	path := "/api/office/" + tid + "/room-channels"
	allowed := addRoomChannel(a, tid, "visible", model.ChannelTypeOpen)
	hidden := addRoomChannel(a, tid, "SECRET-NAME", model.ChannelTypePrivate)
	foreign := addRoomChannel(a, model.NewId(), "foreign", model.ChannelTypeOpen)
	archived := addRoomChannel(a, tid, "archived", model.ChannelTypeOpen)
	a.channels[archived].DeleteAt = 1
	dm := addRoomChannel(a, tid, "direct", model.ChannelTypeDirect)
	p.API = &privateRoomLinkAPI{a, hidden}
	p.settings.RoomChannels[tid] = map[string]string{"engineering": hidden}
	p.settingsRaw, _ = json.Marshal(p.settings)
	a.store["settings/v1"] = bytes.Clone(p.settingsRaw)
	raw := call(t, p, "GET", path+"?room=engineering", admin, nil, 200)
	var details struct {
		Linked  bool                `json:"linked"`
		Channel *roomChannelChoice  `json:"channel"`
		Choices []roomChannelChoice `json:"choices"`
	}
	json.Unmarshal(raw, &details)
	if !details.Linked || details.Channel != nil || len(details.Choices) != 1 || details.Choices[0].ID != allowed {
		t.Fatal("unsafe channel choices")
	}
	if bytes.Contains(raw, []byte("SECRET-NAME")) || bytes.Contains(raw, []byte(hidden)) {
		t.Fatal("private channel metadata leaked")
	}
	for _, cid := range []string{hidden, foreign, archived, dm} {
		call(t, p, "POST", path, admin, map[string]any{"version": p.settings.Version, "room_id": "engineering", "channel_id": cid}, 403)
	}
	call(t, p, "POST", path, admin, map[string]any{"version": p.settings.Version, "room_id": "missing-room", "channel_id": allowed}, 404)
	call(t, p, "POST", path, admin, map[string]any{"version": p.settings.Version, "room_id": "engineering", "channel_id": "not-an-id"}, 400)
	// An administrator can remove an inaccessible link without learning its ID.
	call(t, p, "POST", path, admin, map[string]any{"version": p.settings.Version, "room_id": "engineering", "channel_id": ""}, 200)
}

func TestRoomLinkStorageFailuresAndCASRecovery(t *testing.T) {
	p, a, tid, admin, _ := roomLinkSetup(t)
	path := "/api/office/" + tid + "/room-channels"
	cid := addRoomChannel(a, tid, "chat", model.ChannelTypeOpen)
	original := bytes.Clone(a.store["settings/v1"])
	command := map[string]any{"version": p.settings.Version, "room_id": "engineering", "channel_id": cid}
	a.failKV = true
	call(t, p, "POST", path, admin, command, 503)
	if p.settings.RoomChannels[tid]["engineering"] != "" || !bytes.Equal(original, a.store["settings/v1"]) {
		t.Fatal("failed save changed the link")
	}
	a.failKV = false
	winner := p.settings
	winner.Version++
	winner.InactivitySeconds = 600
	a.store["settings/v1"], _ = json.Marshal(winner)
	call(t, p, "POST", path, admin, command, 409)
	if p.settings.Version != winner.Version || p.settings.InactivitySeconds != 600 {
		t.Fatal("stale writer did not adopt authoritative settings")
	}
	command["version"] = p.settings.Version
	call(t, p, "POST", path, admin, command, 200)
	if p.settings.InactivitySeconds != 600 {
		t.Fatal("link save lost the winning settings")
	}
}

func TestPreviewRoomsStartAndGrowWithoutChannelLinks(t *testing.T) {
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	h := newModularPreview(t, ctx)
	if len(h.api.channels) == 0 {
		t.Fatal("preview should offer synthetic channels to explicitly choose")
	}
	before := bytes.Clone(h.api.store["settings/v1"])
	h.p.mu.Lock()
	defer h.p.mu.Unlock()
	for _, count := range []int{4, 50, 4} {
		o, err := h.members(count)
		if err != nil {
			t.Fatal(err)
		}
		if len(h.p.settings.RoomChannels[h.teamID]) != 0 || len(h.p.snapshot(o, h.selfID).Channels) != 0 {
			t.Fatal("preview auto-linked a room")
		}
	}
	if !bytes.Equal(before, h.api.store["settings/v1"]) {
		t.Fatal("membership growth changed chat link defaults")
	}
}
