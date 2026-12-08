package main

import (
	"encoding/json"
	"slices"

	"github.com/mattermost/mattermost/server/public/model"
)

// Mattermost's plugin API crosses a Gob/net-rpc boundary before JSON encoding.
// Custom structs inside interface{} (including []Player) are NOT registered in
// the host process. Sending them corrupts the RPC connection. Normalize once to
// the SDK-registered map[string]any / []any / scalar vocabulary before sending.
func eventPayload(data map[string]any) (map[string]any, error) {
	raw, err := json.Marshal(data)
	if err != nil {
		return nil, err
	}
	var wire map[string]any
	if err = json.Unmarshal(raw, &wire); err != nil {
		return nil, err
	}
	return wire, nil
}

func (p *Plugin) publish(event string, data map[string]any, scope *model.WebsocketBroadcast) {
	wire, err := eventPayload(data)
	if err != nil {
		p.API.LogWarn("Virtual HQ event could not be serialized", "event", event)
		return
	}
	p.API.PublishWebSocketEvent(event, wire, scope)
}

func (p *Plugin) reconcileMembership(tid string) {
	p.mu.Lock()
	defer p.mu.Unlock()
	if !p.master || !p.settings.Enabled || !slices.Contains(p.settings.EligibleTeamIDs, tid) {
		return
	}
	o, err := p.office(tid)
	if err == nil {
		err = p.refreshRoster(o)
	}
	if err != nil {
		p.API.LogWarn("Office membership reconciliation deferred", "team_id", tid, "error", err.Error())
	}
}
