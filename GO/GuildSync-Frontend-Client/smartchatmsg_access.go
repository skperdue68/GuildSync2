package main

import (
	"context"
	"encoding/json"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"sync"
	"time"
)

// Capability is fetched natively using the stored GuildSync session. A webview
// boolean cannot grant access. No SmartChatMsg.lua reads/watches exist in step 3.
type SmartChatMsgAccess struct {
	generation     uint64
	sessionToken   string
	AccountContext string    `json:"accountContext"`
	Enabled        bool      `json:"enabled"`
	Available      bool      `json:"available"`
	LocalEnabled   bool      `json:"localEnabled"`
	CanPublish     bool      `json:"canPublish"`
	UserID         string    `json:"userId"`
	GuildID        string    `json:"guildId"`
	ValidUntil     time.Time `json:"validUntil"`
	Message        string    `json:"message"`
}
type smartChatMsgRuntime struct {
	mu               sync.Mutex
	generation       uint64
	cancel           context.CancelFunc
	access           SmartChatMsgAccess
	loadSession      func() (GuildSyncSession, error)
	preferencesPath  func() (string, error)
	esoStatus        func() ESORunningStatus
	manualMu         sync.Mutex
	manualGeneration uint64
	manualCancel     context.CancelFunc
	manualBusy       bool
	manualPlan       *scmManualPlan
	manualOwner      string
	syncMu           sync.Mutex
	syncGeneration   uint64
	syncWorker       *smartChatMsgSyncWorker
	syncStatus       SmartChatMsgSyncStatus
	syncScope        SmartChatMsgAccess
	syncOwner        string
	syncStoreMu      sync.Mutex
}

var smartChatMsgID = regexp.MustCompile(`^[1-9][0-9]{0,31}$`)

func (a *App) smartChatMsgRuntime() *smartChatMsgRuntime {
	a.mu.Lock()
	defer a.mu.Unlock()
	if a.smartChatMsg == nil {
		a.smartChatMsg = &smartChatMsgRuntime{loadSession: loadGuildSyncSession, preferencesPath: func() (string, error) {
			dir, err := os.UserConfigDir()
			return filepath.Join(dir, "GuildSync", "smartchatmsg-access.json"), err
		}}
	}
	return a.smartChatMsg
}
func (a *App) CancelSmartChatMsgAccess() bool {
	r := a.smartChatMsgRuntime()
	r.mu.Lock()
	defer r.mu.Unlock()
	r.generation++
	if r.cancel != nil {
		r.cancel()
		r.cancel = nil
	}
	r.access = SmartChatMsgAccess{Message: "SmartChatMsg capability is not confirmed."}
	return true
}
func (a *App) GetSmartChatMsgAccess() SmartChatMsgAccess {
	a.CancelSmartChatMsgAccess()
	r := a.smartChatMsgRuntime()
	r.mu.Lock()
	generation := r.generation
	ctx, cancel := context.WithTimeout(context.Background(), 6*time.Second)
	r.cancel = cancel
	r.mu.Unlock()
	defer cancel()
	unavailable := SmartChatMsgAccess{Message: "SmartChatMsg capability could not be confirmed. Sign in and connect to GuildSync."}
	session, err := r.loadSession()
	if err != nil || session.Token == "" || !session.LoggedIn || !session.Allowed || (!session.ExpiresAt.IsZero() && session.ExpiresAt.Before(time.Now())) {
		return unavailable
	}
	request, err := http.NewRequestWithContext(ctx, http.MethodGet, strings.TrimRight(session.AuthServerURL, "/")+"/api/guildsync/smartchatmsg/capability", nil)
	if err != nil {
		return unavailable
	}
	request.Header.Set("Authorization", "Bearer "+session.Token)
	client := http.Client{Timeout: 6 * time.Second, CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}
	response, err := client.Do(request)
	if err != nil {
		return unavailable
	}
	defer response.Body.Close()
	var result struct {
		OK         bool               `json:"ok"`
		Capability SmartChatMsgAccess `json:"capability"`
	}
	body, err := io.ReadAll(io.LimitReader(response.Body, 65537))
	if err != nil || len(body) > 65536 || response.StatusCode != 200 || json.Unmarshal(body, &result) != nil || !result.OK {
		return unavailable
	}
	r.mu.Lock()
	defer r.mu.Unlock()
	current, sessionErr := r.loadSession()
	if generation != r.generation || ctx.Err() != nil || sessionErr != nil || current.Token != session.Token {
		return unavailable
	}
	access := result.Capability
	access.generation = generation
	access.sessionToken = session.Token
	access.LocalEnabled = false
	if access.Available {
		if !session.ExpiresAt.IsZero() && access.ValidUntil.After(session.ExpiresAt) {
			access.ValidUntil = session.ExpiresAt
		}
		if !access.Enabled || !smartChatMsgID.MatchString(access.UserID) || !smartChatMsgID.MatchString(access.GuildID) ||
			!access.ValidUntil.After(time.Now()) || access.ValidUntil.After(time.Now().Add(time.Minute)) {
			return unavailable
		}
		path, pathErr := r.preferencesPath()
		if pathErr != nil {
			return unavailable
		}
		preferences, readErr := readSmartChatMsgPreferences(path)
		if readErr != nil {
			return unavailable
		}
		access.LocalEnabled = preferences[access.UserID+":"+access.GuildID]
	}
	r.access = access
	return access
}
func readSmartChatMsgPreferences(path string) (map[string]bool, error) {
	preferences := map[string]bool{}
	data, err := os.ReadFile(path)
	if os.IsNotExist(err) {
		return preferences, nil
	}
	if err != nil {
		return nil, err
	}
	if err = json.Unmarshal(data, &preferences); err != nil {
		return nil, err
	}
	if preferences == nil {
		preferences = map[string]bool{}
	}
	return preferences, nil
}
func writeSmartChatMsgPreferences(path string, preferences map[string]bool) error {
	data, err := json.MarshalIndent(preferences, "", "  ")
	if err != nil {
		return err
	}
	if err = os.MkdirAll(filepath.Dir(path), 0755); err != nil {
		return err
	}
	file, err := os.CreateTemp(filepath.Dir(path), ".smartchatmsg-access-*")
	if err != nil {
		return err
	}
	temp := file.Name()
	defer os.Remove(temp)
	if _, err = file.Write(data); err != nil {
		file.Close()
		return err
	}
	if err = file.Close(); err != nil {
		return err
	}
	return os.Rename(temp, path)
}
func (a *App) SetSmartChatMsgFileAccessEnabled(enabled bool) SmartChatMsgAccess {
	if !enabled {
		a.StopSmartChatMsgSync()
		a.CancelSmartChatMsgManualApply()
	}
	access := a.GetSmartChatMsgAccess()
	if !access.Enabled || !access.Available {
		return access
	}
	r := a.smartChatMsgRuntime()
	r.mu.Lock()
	defer r.mu.Unlock()
	if r.generation != access.generation || !r.access.Available || r.access.UserID != access.UserID || r.access.GuildID != access.GuildID || !r.access.ValidUntil.After(time.Now()) {
		return SmartChatMsgAccess{Message: "SmartChatMsg capability changed; retry."}
	}
	path, err := r.preferencesPath()
	var preferences map[string]bool
	if err == nil {
		preferences, err = readSmartChatMsgPreferences(path)
	}
	if err == nil {
		preferences[access.UserID+":"+access.GuildID] = enabled
		err = writeSmartChatMsgPreferences(path, preferences)
	}
	if err != nil {
		r.access = SmartChatMsgAccess{Message: "Could not save the desktop SmartChatMsg permission."}
		return r.access
	}
	access.LocalEnabled = enabled
	r.access = access
	return access
}

// Every future SmartChatMsg native file entry point must refresh capability first
// and use this gate. Expiry and cancellation deny access even with a saved opt-in.
func (a *App) smartChatMsgFileAccessAllowed() bool {
	r := a.smartChatMsgRuntime()
	r.mu.Lock()
	defer r.mu.Unlock()
	return r.access.Enabled && r.access.Available && r.access.LocalEnabled && r.access.ValidUntil.After(time.Now())
}

// Settings visibility and short UI leases must not cancel an automatic apply.
// Logout, disconnect and disabling access explicitly stop the native worker.
func (a *App) CancelSmartChatMsgSettingsAccess() bool {
	r := a.smartChatMsgRuntime()
	r.manualMu.Lock()
	automatic := r.manualOwner == "automatic"
	r.manualMu.Unlock()
	if automatic {
		return true
	}
	return a.CancelSmartChatMsgAccess()
}
func (a *App) GetSmartChatMsgSettingsAccess() SmartChatMsgAccess {
	r := a.smartChatMsgRuntime()
	r.manualMu.Lock()
	automatic := r.manualOwner == "automatic"
	r.manualMu.Unlock()
	if automatic {
		r.mu.Lock()
		defer r.mu.Unlock()
		return r.access
	}
	return a.GetSmartChatMsgAccess()
}
