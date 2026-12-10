package main

import (
	"github.com/Elevator-Robot/mattermost-plugin-virtual-hq/internal/building"
	"sync"
	"time"

	"github.com/mattermost/mattermost/server/public/plugin"
)

const pluginID = "com.elevatorrobot.virtual-hq"
const speed = 3.6 // tiles/second; identical in the prediction client

type Point struct {
	X float64 `json:"x"`
	Y float64 `json:"y"`
}
type Floor struct {
	ID    string `json:"id"`
	Name  string `json:"name"`
	Spawn Point  `json:"spawn"`
}
type Room struct {
	ID    string `json:"id"`
	Name  string `json:"name"`
	Floor string `json:"floor"`
	X     int    `json:"x"`
	Y     int    `json:"y"`
	W     int    `json:"w"`
	H     int    `json:"h"`
	Style string `json:"style"`
	Door  string `json:"door"`
}
type Object struct {
	ID     string  `json:"id"`
	Kind   string  `json:"kind"`
	Label  string  `json:"label"`
	Floor  string  `json:"floor"`
	X      float64 `json:"x"`
	Y      float64 `json:"y"`
	W      float64 `json:"w"`
	H      float64 `json:"h"`
	Solid  bool    `json:"solid"`
	BlockH float64 `json:"block_h,omitempty"`
	Room   string  `json:"room,omitempty"`
	Seat   *Point  `json:"seat,omitempty"`
	DeskID int     `json:"desk_id,omitempty"`
}
type Desk struct {
	ID    int    `json:"id"`
	Floor string `json:"floor"`
	X     int    `json:"x"`
	Y     int    `json:"y"`
	Seat  Point  `json:"seat"`
}
type Expansion struct {
	Columns []int `json:"columns"`
	StartY  int   `json:"start_y"`
	RowStep int   `json:"row_step"`
	MaxRows int   `json:"max_rows"`
}
type Layout struct {
	Version   int                         `json:"version"`
	Name      string                      `json:"name"`
	Width     int                         `json:"width"`
	Height    int                         `json:"height"`
	TileSize  int                         `json:"tile_size"`
	Floors    []Floor                     `json:"floors"`
	Rooms     []Room                      `json:"rooms"`
	Objects   []Object                    `json:"objects"`
	Desks     []Desk                      `json:"desks"`
	Expansion *Expansion                  `json:"expansion,omitempty"`
	Building  *building.State             `json:"building,omitempty"`
	Furniture []FurnitureGroup            `json:"furniture,omitempty"`
	Surfaces  map[string]building.Surface `json:"surfaces,omitempty"`
}
type Avatar struct {
	Skin      int `json:"skin"`
	Hair      int `json:"hair"`
	HairColor int `json:"hair_color"`
	Shirt     int `json:"shirt"`
	Style     int `json:"style"`
	Accessory int `json:"accessory"`
}
type Features struct {
	Speech    bool `json:"speech"`
	Reactions bool `json:"reactions"`
	Calls     bool `json:"calls"`
}
type Settings struct {
	Version           int                          `json:"version"`
	Enabled           bool                         `json:"enabled"`
	EligibleTeamIDs   []string                     `json:"eligible_team_ids"`
	InactivitySeconds int                          `json:"inactivity_seconds"`
	Features          Features                     `json:"features"`
	Accessories       []int                        `json:"accessories"`
	Wardrobe          map[string][]int             `json:"wardrobe"`
	RoomChannels      map[string]map[string]string `json:"room_channels"`
	Building          *building.Config             `json:"building,omitempty"`
}
type Player struct {
	UserID    string  `json:"user_id"`
	Name      string  `json:"name"`
	Username  string  `json:"username"`
	DeskID    int     `json:"desk_id"`
	Avatar    Avatar  `json:"avatar"`
	Status    string  `json:"status"`
	Floor     string  `json:"floor"`
	X         float64 `json:"x"`
	Y         float64 `json:"y"`
	Direction int     `json:"direction"`
	Posture   string  `json:"posture"`
	Viewing   bool    `json:"viewing"`
	// No session timing, input, or activity history is exposed or persisted.
	clientID     string
	seq          int64
	dx, dy       float64
	lastInput    time.Time
	lastSeen     time.Time
	lastActivity time.Time
	lastSocial   time.Time
	path         []Point
	sitAtEnd     bool
	seatID       string
}
type Office struct {
	TeamID      string
	Layout      Layout
	Assignments map[string]int
	Players     map[string]*Player
	seq         int64
	dirty       bool
	lastSent    map[string]Player
	Building    *building.State
	buildingRaw []byte
	Legacy      *Layout
}
type ChannelLink struct {
	ID   string `json:"id"`
	Name string `json:"name"`
	Slug string `json:"slug"`
}
type Snapshot struct {
	TeamID      string                 `json:"team_id"`
	SelfID      string                 `json:"self_id"`
	Admin       bool                   `json:"admin"`
	Layout      Layout                 `json:"layout"`
	Players     []*Player              `json:"players"`
	Sequence    int64                  `json:"sequence"`
	ServerTime  int64                  `json:"server_time"`
	Features    Features               `json:"features"`
	Accessories []int                  `json:"accessories"`
	Wardrobe    map[string][]int       `json:"wardrobe"`
	Timeout     int                    `json:"inactivity_seconds"`
	Channels    map[string]ChannelLink `json:"channels"`
}
type Action struct {
	ClientID string  `json:"client_id"`
	Kind     string  `json:"kind"`
	Seq      int64   `json:"seq"`
	DX       int     `json:"dx"`
	DY       int     `json:"dy"`
	X        float64 `json:"x"`
	Y        float64 `json:"y"`
	Target   string  `json:"target"`
	Text     string  `json:"text"`
}
type bucket struct {
	tokens float64
	at     time.Time
}
type Plugin struct {
	plugin.MattermostPlugin
	mu          sync.Mutex
	offices     map[string]*Office
	limits      map[string]*bucket
	settings    Settings
	settingsRaw []byte
	master      bool
	stop        chan struct{}
	done        chan struct{}
	bundle      string
}
