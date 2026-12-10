package main

import (
	"encoding/json"
	"errors"
	"fmt"
	"github.com/Elevator-Robot/mattermost-plugin-virtual-hq/internal/building"
	"math"
	"net/http"
	"os"
	"path/filepath"
	"regexp"
	"slices"
	"sort"
	"strings"
	"time"
	"unicode"
	"unicode/utf8"

	"github.com/mattermost/mattermost/server/public/model"
	"github.com/mattermost/mattermost/server/public/plugin"
)

var slugPattern = regexp.MustCompile(`^[a-z][a-z0-9_-]{0,63}$`)
var clientPattern = regexp.MustCompile(`^[a-zA-Z0-9_-]{16,80}$`)

func slug(s string) bool { return slugPattern.MatchString(s) }
func main()              { plugin.ClientMain(&Plugin{}) }

func (p *Plugin) OnActivate() error {
	c := p.API.GetConfig()
	if c.ClusterSettings.Enable != nil && *c.ClusterSettings.Enable {
		return errors.New("Virtual HQ currently requires a single Mattermost application node; refusing non-authoritative cluster state")
	}
	p.offices = map[string]*Office{}
	p.limits = map[string]*bucket{}
	p.stop, p.done = make(chan struct{}), make(chan struct{})
	var err error
	p.bundle, err = p.API.GetBundlePath()
	if err != nil {
		return err
	}
	var storageErr *model.AppError
	p.settingsRaw, storageErr = p.API.KVGet("settings/v1")
	if storageErr != nil {
		return errors.New("office configuration storage unavailable")
	}
	p.settings = Settings{Version: 1, Enabled: true, InactivitySeconds: 300, Features: Features{true, true, true}, Accessories: []int{0, 1, 2, 3}, EligibleTeamIDs: []string{}, RoomChannels: map[string]map[string]string{}}
	policy := building.DefaultConfig()
	p.settings.Building = &policy
	if len(p.settingsRaw) > 0 {
		if err = json.Unmarshal(p.settingsRaw, &p.settings); err != nil {
			return fmt.Errorf("invalid saved office configuration: %w", err)
		}
	} else {
		if team, e := p.API.GetTeamByName("elevator-robot"); e == nil && team.DeleteAt == 0 {
			p.settings.EligibleTeamIDs = []string{team.Id}
		}
		raw, _ := json.Marshal(p.settings)
		ok, e := p.API.KVCompareAndSet("settings/v1", nil, raw)
		if e != nil || !ok {
			return errors.New("could not initialize office settings")
		}
		p.settingsRaw = raw
	}
	if err = p.OnConfigurationChange(); err != nil {
		return err
	}
	go p.run()
	return nil
}

func (p *Plugin) OnConfigurationChange() error {
	config := struct{ Enabled bool }{true}
	if err := p.API.LoadPluginConfiguration(&config); err != nil {
		return err
	}
	p.mu.Lock()
	p.master = config.Enabled
	p.mu.Unlock()
	return nil
}

func (p *Plugin) OnDeactivate() error {
	if p.stop != nil {
		close(p.stop)
		<-p.done
	}
	return nil
}

func (p *Plugin) isAdmin(uid string) bool {
	return p.API.HasPermissionTo(uid, model.PermissionManageSystem)
}

func (p *Plugin) authorize(uid, tid string) error {
	if !model.IsValidId(tid) {
		return errors.New("invalid team")
	}
	p.mu.Lock()
	allowed := p.master && p.settings.Enabled && slices.Contains(p.settings.EligibleTeamIDs, tid)
	p.mu.Unlock()
	if !allowed {
		return errors.New("this office is disabled or this team is not eligible")
	}
	u, e := p.API.GetUser(uid)
	if e != nil || u == nil || u.DeleteAt != 0 || u.IsBot || u.IsGuest() {
		return errors.New("office access requires an active, non-guest human account")
	}
	m, e := p.API.GetTeamMember(tid, uid)
	if e != nil || m == nil || m.DeleteAt != 0 || !p.API.HasPermissionToTeam(uid, tid, model.PermissionViewMembers) {
		return errors.New("team membership and permission to view members are required")
	}
	return nil
}

func (p *Plugin) permit(uid string, now time.Time) bool {
	p.mu.Lock()
	defer p.mu.Unlock()
	b := p.limits[uid]
	if b == nil {
		b = &bucket{tokens: 40, at: now}
		p.limits[uid] = b
	}
	b.tokens = math.Min(40, b.tokens+now.Sub(b.at).Seconds()*16)
	b.at = now
	if b.tokens < 1 {
		return false
	}
	b.tokens--
	return true
}

// Caller holds mu. Per-team rosters are sanitized here, never serialized model.Users.
func (p *Plugin) office(tid string) (*Office, error) {
	if o := p.offices[tid]; o != nil {
		return o, nil
	}
	o := &Office{TeamID: tid, Assignments: map[string]int{}, Players: map[string]*Player{}, dirty: true}
	// Once migrated, the atomic building record is authoritative. Old recovery
	// keys and later changes to new-office defaults cannot override it.
	if loaded, err := p.readSavedBuilding(o); err != nil {
		return nil, err
	} else if loaded {
		if err := p.refreshRoster(o); err != nil {
			return nil, err
		}
		p.offices[tid] = o
		return o, nil
	}
	raw, e := p.API.KVGet("desks/" + tid)
	if e != nil {
		return nil, errors.New("desk storage unavailable")
	}
	if len(raw) > 0 && json.Unmarshal(raw, &o.Assignments) != nil {
		return nil, errors.New("desk assignments are unreadable")
	}
	raw, e = p.API.KVGet("layout/" + tid)
	if e != nil {
		return nil, errors.New("layout storage unavailable")
	}
	if len(raw) > 0 {
		if json.Unmarshal(raw, &o.Layout) != nil || validateLayout(o.Layout) != nil {
			return nil, errors.New("saved layout is invalid; contact an administrator")
		}
	} else {
		o.Layout = starterLayout(4)
	}
	if p.settings.Building != nil {
		if err := p.loadBuilding(o); err != nil {
			return nil, err
		}
	}
	if err := p.refreshRoster(o); err != nil {
		return nil, err
	}
	p.offices[tid] = o
	return o, nil
}

func (p *Plugin) refreshRoster(o *Office) error {
	users := []*model.User{}
	for page := 0; ; page++ {
		batch, e := p.API.GetUsersInTeam(o.TeamID, page, 200)
		if e != nil {
			return errors.New("team roster unavailable")
		}
		for _, u := range batch {
			if u.DeleteAt == 0 && !u.IsBot && !u.IsGuest() {
				users = append(users, u)
			}
		}
		if len(batch) < 200 {
			break
		}
	}
	if o.Building == nil && len(users) > 48 {
		return errors.New("current office supports up to 48 eligible members; configure a larger layout before expansion")
	}
	sort.Slice(users, func(i, j int) bool { return users[i].Id < users[j].Id })
	if o.Building != nil {
		if err := p.provisionBuilding(o, users); err != nil {
			return err
		}
	}
	valid := map[string]bool{}
	for _, u := range users {
		valid[u.Id] = true
	}
	expanded := false
	previousLayout := o.Layout
	if o.Building == nil && len(users) > len(o.Layout.Desks) && o.Layout.Expansion != nil {
		version := o.Layout.Version + 1
		oldDesks := o.Layout.Desks
		o.Layout = starterLayout(len(users))
		// Preserve the established order/positions of existing personal desks.
		usedIDs := map[int]bool{}
		for i, d := range oldDesks {
			o.Layout.Desks[i].ID = d.ID
			usedIDs[d.ID] = true
		}
		nextID := 1
		for i := len(oldDesks); i < len(o.Layout.Desks); i++ {
			for usedIDs[nextID] {
				nextID++
			}
			o.Layout.Desks[i].ID = nextID
			usedIDs[nextID] = true
		}
		o.Layout.Version = version
		expanded = true
	}
	if o.Building == nil && o.Layout.Expansion != nil && fitStarterDeskIDs(&o.Layout, o.Assignments, valid) {
		o.Layout.Version++
		expanded = true
	}
	if expanded {
		// Nonsequential legacy IDs need a stored slot order so a restart cannot
		// move established personal desks. Administrator layouts remain untouched.
		sparse := false
		for i, d := range o.Layout.Desks {
			sparse = sparse || d.ID != i+1
		}
		if sparse {
			raw, _ := json.Marshal(o.Layout)
			if e := p.API.KVSet("layout/"+o.TeamID, raw); e != nil {
				o.Layout = previousLayout
				return errors.New("could not preserve starter desk positions")
			}
		}
	}
	used := map[int]bool{}
	assignments := map[string]int{}
	for uid, d := range o.Assignments {
		if valid[uid] {
			assignments[uid] = d
			used[d] = true
		}
	}
	for _, u := range users {
		if assignments[u.Id] == 0 {
			for _, d := range o.Layout.Desks {
				if !used[d.ID] {
					assignments[u.Id] = d.ID
					used[d.ID] = true
					break
				}
			}
			if assignments[u.Id] == 0 {
				return errors.New("no available desk; an administrator must expand the layout")
			}
		}
	}
	raw, _ := json.Marshal(assignments)
	old, _ := json.Marshal(o.Assignments)
	if o.Building == nil && string(raw) != string(old) {
		if e := p.API.KVSet("desks/"+o.TeamID, raw); e != nil {
			return errors.New("could not persist desk assignments")
		}
		o.Assignments = assignments
	}
	nameFormat := "username"
	if c := p.API.GetConfig(); c.TeamSettings.TeammateNameDisplay != nil {
		if c.PrivacySettings.ShowFullName == nil || *c.PrivacySettings.ShowFullName {
			nameFormat = *c.TeamSettings.TeammateNameDisplay
		}
	}
	for _, u := range users {
		if q := o.Players[u.Id]; q != nil {
			q.Name, q.Username = u.GetDisplayName(nameFormat), u.Username
			if q.DeskID != assignments[u.Id] {
				q.DeskID = assignments[u.Id]
				returnToDesk(o, q)
			}
			continue
		}
		d := deskFor(o, assignments[u.Id])
		a := Avatar{Skin: int(u.Id[0]) % 6, Hair: int(u.Id[1]) % 4, HairColor: int(u.Id[2]) % 6, Shirt: int(u.Id[3]) % 8}
		b, e := p.API.KVGet("avatar/" + u.Id)
		if e != nil {
			return errors.New("character storage unavailable")
		}
		if len(b) > 0 {
			if json.Unmarshal(b, &a) != nil {
				return errors.New("invalid saved character")
			}
		}
		o.Players[u.Id] = &Player{UserID: u.Id, Name: u.GetDisplayName(nameFormat), Username: u.Username, Avatar: a, DeskID: d.ID, Floor: d.Floor, X: d.Seat.X, Y: d.Seat.Y, Status: "offline", Posture: "sitting", Direction: 3}
	}
	for uid := range o.Players {
		if !valid[uid] {
			delete(o.Players, uid)
		}
	}
	o.dirty = true
	if expanded {
		for uid, q := range o.Players {
			if q.Viewing {
				p.publish("reload", map[string]any{"team_id": o.TeamID}, &model.WebsocketBroadcast{UserId: uid, TeamId: o.TeamID})
			}
		}
	}
	return nil
}

func (p *Plugin) snapshot(o *Office, uid string) Snapshot {
	result := Snapshot{TeamID: o.TeamID, SelfID: uid, Admin: p.isAdmin(uid), Layout: o.Layout, Sequence: o.seq, ServerTime: time.Now().UnixMilli(), Features: p.settings.Features, Accessories: p.settings.Accessories, Wardrobe: wardrobe(p.settings), Timeout: p.settings.InactivitySeconds, Channels: map[string]ChannelLink{}, Players: []*Player{}}
	for _, q := range o.Players {
		copy := *q
		copy.Avatar = effectiveAvatar(copy.Avatar, p.settings)
		result.Players = append(result.Players, &copy)
	}
	sort.Slice(result.Players, func(i, j int) bool { return result.Players[i].DeskID < result.Players[j].DeskID })
	for room, cid := range p.settings.RoomChannels[o.TeamID] {
		c, e := p.API.GetChannel(cid)
		if e != nil || c.TeamId != o.TeamID || c.DeleteAt != 0 {
			continue
		}
		if m, e := p.API.GetChannelMember(cid, uid); e == nil && m != nil && p.API.HasPermissionToChannel(uid, cid, model.PermissionReadChannel) {
			result.Channels[room] = ChannelLink{ID: cid, Name: c.DisplayName, Slug: c.Name}
		}
	}
	return result
}

func (p *Plugin) ServeHTTP(_ *plugin.Context, w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "no-store")
	w.Header().Set("X-Content-Type-Options", "nosniff")
	w.Header().Set("Content-Type", "application/json")
	uid := r.Header.Get("Mattermost-User-ID")
	if !model.IsValidId(uid) {
		fail(w, 401, "sign in to Mattermost")
		return
	}
	if strings.HasPrefix(r.URL.Path, "/game-assets/") && r.Method == "GET" {
		p.serveAsset(w, r)
		return
	}
	if !p.permit(uid, time.Now()) {
		w.Header().Set("Retry-After", "1")
		fail(w, 429, "office request rate exceeded")
		return
	}
	if r.Method != "GET" && r.Header.Get("X-Requested-With") != "XMLHttpRequest" {
		fail(w, 403, "same-origin request header required")
		return
	}
	if r.URL.Path == "/api/admin" {
		p.admin(w, r, uid)
		return
	}
	parts := strings.Split(strings.Trim(r.URL.Path, "/"), "/")
	if len(parts) < 3 || len(parts) > 4 || parts[0] != "api" || parts[1] != "office" {
		fail(w, 404, "not found")
		return
	}
	tid := parts[2]
	if err := p.authorize(uid, tid); err != nil {
		fail(w, 403, err.Error())
		return
	}
	p.mu.Lock()
	defer p.mu.Unlock()
	o, err := p.office(tid)
	if err != nil {
		fail(w, 503, err.Error())
		return
	}
	q := o.Players[uid]
	if q == nil {
		if err = p.refreshRoster(o); err != nil || o.Players[uid] == nil {
			fail(w, 403, "eligible office character not available")
			return
		}
		q = o.Players[uid]
	}
	if len(parts) == 3 && r.Method == "GET" {
		reply(w, p.snapshot(o, uid))
		return
	}
	if len(parts) != 4 {
		fail(w, 405, "method not allowed")
		return
	}
	if parts[3] == "room-channels" {
		p.roomChannels(w, r, uid, o)
		return
	}
	if parts[3] == "interiors" {
		p.adminInteriors(w, r, uid, o)
		return
	}
	if parts[3] == "layout" || parts[3] == "desks" || parts[3] == "building" {
		p.adminOffice(w, r, uid, o, parts[3])
		return
	}
	if r.Method != "POST" {
		fail(w, 405, "method not allowed")
		return
	}
	if parts[3] == "avatar" {
		var a Avatar
		if decode(w, r, &a) != nil || a != effectiveAvatar(a, p.settings) {
			fail(w, 400, "invalid character options")
			return
		}
		raw, _ := json.Marshal(a)
		if e := p.API.KVSet("avatar/"+uid, raw); e != nil {
			fail(w, 503, "character could not be saved")
			return
		}
		for _, office := range p.offices {
			if player := office.Players[uid]; player != nil {
				player.Avatar = a
				if player.Viewing {
					player.lastActivity = time.Now()
				}
				office.dirty = true
			}
		}
		reply(w, a)
		return
	}
	var action Action
	if decode(w, r, &action) != nil || !clientPattern.MatchString(action.ClientID) {
		fail(w, 400, "invalid office action")
		return
	}
	now := time.Now()
	if parts[3] == "join" {
		q.clientID, q.seq, q.Viewing = action.ClientID, 0, true
		q.lastSeen, q.lastActivity = now, now
		q.dx, q.dy, q.path = 0, 0, nil
		o.dirty = true
		p.presence(o)
		reply(w, p.snapshot(o, uid))
		return
	}
	if !q.Viewing || q.clientID != action.ClientID {
		fail(w, 409, "office session changed; re-enter the office")
		return
	}
	q.lastSeen = now
	switch parts[3] {
	case "input":
		if action.DX < -1 || action.DX > 1 || action.DY < -1 || action.DY > 1 || action.Seq <= q.seq || action.Seq-q.seq > 10000 {
			fail(w, 400, "invalid or stale movement intent")
			return
		}
		q.seq, q.lastInput = action.Seq, now
		q.dx, q.dy = float64(action.DX), float64(action.DY)
		if q.dx != 0 || q.dy != 0 {
			q.path, q.Posture, q.seatID, q.lastActivity = nil, "standing", "", now
		}
		reply(w, map[string]any{"ok": true, "seq": q.seq})
	case "action":
		if err = p.act(o, q, action, now); err != nil {
			fail(w, 400, err.Error())
			return
		}
		reply(w, map[string]bool{"ok": true})
	default:
		fail(w, 404, "not found")
	}
}

func (p *Plugin) serveAsset(w http.ResponseWriter, r *http.Request) {
	name := strings.TrimPrefix(r.URL.Path, "/game-assets/")
	allowed := map[string]string{
		"engine.js": "webapp/dist/engine.js", "engine.js.LEGAL.txt": "webapp/dist/engine.js.LEGAL.txt",
		"office.png": "assets/office.png", "office.json": "assets/office.json",
		"characters.png": "assets/characters.png", "icon.svg": "assets/icon.svg",
	}
	file, ok := allowed[name]
	if !ok {
		fail(w, 404, "not found")
		return
	}
	path := filepath.Join(p.bundle, file)
	if _, e := os.Stat(path); e != nil {
		fail(w, 404, "asset unavailable")
		return
	}
	w.Header().Del("Content-Type")
	w.Header().Set("Cache-Control", "private, max-age=3600")
	http.ServeFile(w, r, path)
}

func decode(w http.ResponseWriter, r *http.Request, value any) error {
	if !strings.HasPrefix(r.Header.Get("Content-Type"), "application/json") {
		return errors.New("JSON required")
	}
	r.Body = http.MaxBytesReader(w, r.Body, 256*1024)
	d := json.NewDecoder(r.Body)
	d.DisallowUnknownFields()
	if err := d.Decode(value); err != nil {
		return err
	}
	var extra any
	if err := d.Decode(&extra); err == nil || err.Error() != "EOF" {
		return errors.New("one JSON value required")
	}
	return nil
}
func reply(w http.ResponseWriter, value any) { _ = json.NewEncoder(w).Encode(value) }
func fail(w http.ResponseWriter, code int, message string) {
	w.WriteHeader(code)
	reply(w, map[string]string{"error": message})
}

func cleanSpeech(s string) bool {
	if utf8.RuneCountInString(s) < 1 || utf8.RuneCountInString(s) > 120 || len(s) > 600 || strings.TrimSpace(s) == "" {
		return false
	}
	for _, c := range s {
		if unicode.IsControl(c) || (unicode.Is(unicode.Cf, c) && c != '\u200d' && c != '\ufe0f') {
			return false
		}
	}
	return true
}
