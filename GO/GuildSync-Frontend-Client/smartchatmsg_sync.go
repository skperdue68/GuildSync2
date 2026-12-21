package main

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"sync"
	"time"
)

type smartChatMsgSyncPreference struct {
	Enabled bool   `json:"enabled"`
	Account string `json:"account"`
}
type SmartChatMsgSyncStatus struct {
	Enabled         bool      `json:"enabled"`
	State           string    `json:"state"`
	Message         string    `json:"message"`
	Account         string    `json:"account"`
	GuildID         string    `json:"guildId"`
	Revision        string    `json:"revision"`
	PendingRevision string    `json:"pendingRevision"`
	LastSuccess     time.Time `json:"lastSuccess"`
}
type smartChatMsgSyncWorker struct {
	ctx                     context.Context
	cancel                  context.CancelFunc
	trigger                 chan struct{}
	token, account, guildID string
	userID                  string
	mu                      sync.Mutex
	status                  SmartChatMsgSyncStatus
	nextCheck, retryAt      time.Time
	pending                 bool
	loadSession             func() (GuildSyncSession, error)
	access                  func() SmartChatMsgAccess
	eso                     func() ESORunningStatus
	catalog                 func(context.Context, SmartChatMsgAccess, string) (SmartChatMsgCatalog, error)
	apply                   func(context.Context, SmartChatMsgAccess, SmartChatMsgCatalog, string, string) (bool, error)
}

func (w *smartChatMsgSyncWorker) snapshot() SmartChatMsgSyncStatus {
	w.mu.Lock()
	defer w.mu.Unlock()
	return w.status
}
func (w *smartChatMsgSyncWorker) set(state, message string) {
	w.mu.Lock()
	defer w.mu.Unlock()
	w.status.Enabled = true
	w.status.State = state
	w.status.Message = message
	w.status.Account = w.account
	w.status.GuildID = w.guildID
}
func (w *smartChatMsgSyncWorker) failed(message string) {
	w.retryAt = time.Now().Add(time.Minute)
	w.set("error", message)
}
func (w *smartChatMsgSyncWorker) cycle(force bool) {
	if w.ctx.Err() != nil {
		return
	}
	session, e := w.loadSession()
	if e != nil || !session.LoggedIn || !session.Allowed || session.Token != w.token || !session.ExpiresAt.IsZero() && session.ExpiresAt.Before(time.Now()) {
		w.set("stopped", "Account session changed; automatic updates stopped.")
		if w.cancel != nil {
			w.cancel()
		}
		return
	}
	now := time.Now()
	if !force && !w.pending && now.Before(w.nextCheck) {
		return
	}
	if !force && now.Before(w.retryAt) {
		return
	}
	eso := w.eso()
	blocked := esoStatusBlocksSavedVarsWrites(eso)
	if !force && now.Before(w.nextCheck) && (!w.pending || blocked) {
		if w.pending {
			if eso.Error != "" {
				w.set("detection_unknown", "ESO status is unknown. Published updates remain queued.")
			} else {
				w.set("waiting_for_eso", "Published updates are queued. Quit ESO to apply them.")
			}
		}
		return
	}
	access := w.access()
	if w.ctx.Err() != nil {
		return
	}
	if !access.Enabled || !access.Available || !access.LocalEnabled || access.GuildID != w.guildID || access.UserID != w.userID {
		w.failed("SmartChatMsg access is unavailable; no SavedVariables changes were made.")
		return
	}
	w.set("checking", "Checking the published database catalog…")
	catalog, e := w.catalog(w.ctx, access, w.token)
	if w.ctx.Err() != nil {
		return
	}
	if e != nil {
		w.failed("Published updates could not be retrieved. GuildSync will retry.")
		return
	}
	w.nextCheck = now.Add(time.Minute)
	w.retryAt = time.Time{}
	if catalog.GuildID != w.guildID || !scmRevision(catalog.Revision) {
		w.failed("Published catalog identity/revision is invalid.")
		return
	}
	if catalog.Revision == "0" && len(catalog.Commands) == 0 {
		w.pending = false
		w.set("up_to_date", "No published catalog exists yet; local data was not changed.")
		return
	}
	w.mu.Lock()
	w.status.PendingRevision = catalog.Revision
	w.mu.Unlock()
	w.pending = true
	eso = w.eso()
	if esoStatusBlocksSavedVarsWrites(eso) {
		if eso.Error != "" {
			w.set("detection_unknown", "ESO status is unknown. Published updates remain queued.")
		} else {
			w.set("waiting_for_eso", "Published updates are queued. Quit ESO to apply them.")
		}
		return
	}
	changed, e := w.apply(w.ctx, access, catalog, w.account, w.token)
	if w.ctx.Err() != nil {
		return
	}
	if e != nil {
		w.failed(e.Error())
		return
	}
	w.pending = false
	w.mu.Lock()
	w.status.Revision = catalog.Revision
	w.status.PendingRevision = ""
	w.status.LastSuccess = time.Now().UTC()
	w.mu.Unlock()
	if changed {
		w.set("applied", "Published updates applied. Local enabled/disabled choices were preserved.")
	} else {
		w.set("up_to_date", "Published definitions are up to date; no file rewrite was needed.")
	}
}
func (w *smartChatMsgSyncWorker) run() {
	w.cycle(true)
	ticker := time.NewTicker(5 * time.Second)
	defer ticker.Stop()
	for {
		select {
		case <-w.ctx.Done():
			return
		case <-ticker.C:
			w.cycle(false)
		case <-w.trigger:
			w.cycle(true)
		}
	}
}
func smartChatMsgSyncPreferencesPath(r *smartChatMsgRuntime) (string, error) {
	path, e := r.preferencesPath()
	if e != nil {
		return "", e
	}
	return filepath.Join(filepath.Dir(path), "smartchatmsg-sync.json"), nil
}
func readSmartChatMsgSyncPreferences(r *smartChatMsgRuntime) (map[string]smartChatMsgSyncPreference, error) {
	path, e := smartChatMsgSyncPreferencesPath(r)
	if e != nil {
		return nil, e
	}
	file, e := os.Open(path)
	if os.IsNotExist(e) {
		return map[string]smartChatMsgSyncPreference{}, nil
	}
	if e != nil {
		return nil, e
	}
	defer file.Close()
	bytes, e := io.ReadAll(io.LimitReader(file, 65537))
	if e != nil || len(bytes) > 65536 {
		return nil, fmt.Errorf("automatic-update preferences exceed their limit")
	}
	var values map[string]smartChatMsgSyncPreference
	if e = json.Unmarshal(bytes, &values); e != nil {
		return nil, e
	}
	if values == nil {
		values = map[string]smartChatMsgSyncPreference{}
	}
	return values, nil
}
func writeSmartChatMsgSyncPreference(r *smartChatMsgRuntime, access SmartChatMsgAccess, value smartChatMsgSyncPreference) error {
	values, e := readSmartChatMsgSyncPreferences(r)
	if e != nil {
		return e
	}
	values[access.UserID+":"+access.GuildID] = value
	bytes, e := json.MarshalIndent(values, "", "  ")
	if e != nil || len(bytes) > 65536 {
		return fmt.Errorf("automatic-update preferences exceed their limit")
	}
	path, e := smartChatMsgSyncPreferencesPath(r)
	if e != nil {
		return e
	}
	if e = os.MkdirAll(filepath.Dir(path), 0700); e != nil {
		return e
	}
	file, e := os.CreateTemp(filepath.Dir(path), ".smartchatmsg-sync-*")
	if e != nil {
		return e
	}
	temp := file.Name()
	defer os.Remove(temp)
	if _, e = file.Write(bytes); e != nil {
		file.Close()
		return e
	}
	if e = file.Sync(); e != nil {
		file.Close()
		return e
	}
	if e = file.Close(); e != nil {
		return e
	}
	return os.Rename(temp, path)
}
func (a *App) smartChatMsgESOStatus() ESORunningStatus {
	r := a.smartChatMsgRuntime()
	if r.esoStatus != nil {
		return r.esoStatus()
	}
	ctx, cancel := context.WithTimeout(context.Background(), 2*time.Second)
	defer cancel()
	return esoProcessStatus(runtime.GOOS, func(name string, args ...string) ([]byte, error) { return scmProcessCommand(ctx, name, args...) })
}
func (a *App) StopSmartChatMsgSync() bool { a.stopSmartChatMsgSync(); return true }
func (a *App) stopSmartChatMsgSync() uint64 {
	r := a.smartChatMsgRuntime()
	r.syncMu.Lock()
	r.syncGeneration++
	generation := r.syncGeneration
	worker := r.syncWorker
	r.syncWorker = nil
	r.syncOwner = ""
	r.syncStatus = SmartChatMsgSyncStatus{State: "stopped", Message: "Automatic updates are stopped."}
	if worker != nil {
		worker.cancel()
	}
	r.syncMu.Unlock()
	a.CancelSmartChatMsgAccess()
	return generation
}
func (a *App) GetSmartChatMsgSyncStatus() SmartChatMsgSyncStatus {
	r := a.smartChatMsgRuntime()
	session, e := r.loadSession()
	r.syncMu.Lock()
	defer r.syncMu.Unlock()
	if e != nil || !session.LoggedIn || !session.Allowed || session.Token == "" || session.Token != r.syncOwner {
		return SmartChatMsgSyncStatus{State: "stopped", Message: "Connect using your own approved account to check automatic updates."}
	}
	if r.syncWorker != nil {
		return r.syncWorker.snapshot()
	}
	return r.syncStatus
}
func (a *App) StartSmartChatMsgSync() SmartChatMsgSyncStatus {
	return a.startSmartChatMsgSync(0, false)
}
func (a *App) startSmartChatMsgSync(expected uint64, guarded bool) SmartChatMsgSyncStatus {
	r := a.smartChatMsgRuntime()
	r.syncMu.Lock()
	if guarded && r.syncGeneration != expected {
		r.syncMu.Unlock()
		return a.GetSmartChatMsgSyncStatus()
	}
	r.syncGeneration++
	generation := r.syncGeneration
	prior := r.syncWorker
	r.syncWorker = nil
	r.syncOwner = ""
	r.syncStatus = SmartChatMsgSyncStatus{State: "stopped", Message: "Automatic updates are stopped."}
	if prior != nil {
		prior.cancel()
	}
	r.syncMu.Unlock()
	a.CancelSmartChatMsgAccess()
	access := a.GetSmartChatMsgAccess()
	session, e := r.loadSession()
	if e != nil || !access.Enabled || !access.Available || !access.LocalEnabled || session.Token == "" || session.Token != access.sessionToken {
		return a.GetSmartChatMsgSyncStatus()
	}
	values, e := readSmartChatMsgSyncPreferences(r)
	if e != nil {
		return SmartChatMsgSyncStatus{State: "error", Message: "Automatic-update preferences could not be read."}
	}
	preference := values[access.UserID+":"+access.GuildID]
	r.syncMu.Lock()
	defer r.syncMu.Unlock()
	if r.syncGeneration != generation {
		return SmartChatMsgSyncStatus{State: "stopped", Message: "Automatic-update startup was cancelled."}
	}
	r.mu.Lock()
	valid := r.generation == access.generation && r.access.Available && r.access.LocalEnabled && r.access.ValidUntil.After(time.Now())
	r.mu.Unlock()
	if !valid {
		return SmartChatMsgSyncStatus{State: "stopped", Message: "Automatic-update capability changed during startup."}
	}
	r.syncOwner = session.Token
	r.syncScope = access
	r.syncStatus = SmartChatMsgSyncStatus{State: "disabled", Message: "Automatic published updates are off.", Account: preference.Account, GuildID: access.GuildID}
	if !preference.Enabled || preference.Account == "" {
		return r.syncStatus
	}
	ctx, cancel := context.WithCancel(context.Background())
	worker := &smartChatMsgSyncWorker{ctx: ctx, cancel: cancel, trigger: make(chan struct{}, 1), token: session.Token, account: preference.Account, guildID: access.GuildID, userID: access.UserID, loadSession: r.loadSession, access: a.GetSmartChatMsgAccess, eso: a.smartChatMsgESOStatus, catalog: a.fetchSmartChatMsgCatalog, apply: a.applySmartChatMsgCatalog, status: SmartChatMsgSyncStatus{Enabled: true, State: "starting", Message: "Starting automatic published updates…", Account: preference.Account, GuildID: access.GuildID}}
	r.syncWorker = worker
	go worker.run()
	return worker.snapshot()
}
func (a *App) SetSmartChatMsgAutomaticUpdates(enabled bool, account string) SmartChatMsgSyncStatus {
	if !enabled {
		r := a.smartChatMsgRuntime()
		session, e := r.loadSession()
		r.syncMu.Lock()
		scope, owner := r.syncScope, r.syncOwner
		r.syncMu.Unlock()
		generation := a.stopSmartChatMsgSync()
		if e == nil && owner != "" && session.Token == owner && smartChatMsgID.MatchString(scope.UserID) && smartChatMsgID.MatchString(scope.GuildID) {
			r.syncMu.Lock()
			if r.syncGeneration != generation {
				r.syncMu.Unlock()
				return a.GetSmartChatMsgSyncStatus()
			}
			r.mu.Lock()
			e = writeSmartChatMsgSyncPreference(r, scope, smartChatMsgSyncPreference{Account: account})
			r.mu.Unlock()
			if e != nil {
				r.syncMu.Unlock()
				return SmartChatMsgSyncStatus{State: "error", Message: "Updates stopped, but the disabled preference could not be saved."}
			}
			r.syncOwner = owner
			r.syncScope = scope
			r.syncStatus = SmartChatMsgSyncStatus{State: "disabled", Message: "Automatic published updates are off.", Account: account, GuildID: scope.GuildID}
			status := r.syncStatus
			r.syncMu.Unlock()
			return status
		}
	}

	requestGeneration := a.stopSmartChatMsgSync()
	r := a.smartChatMsgRuntime()
	if enabled {
		preview := a.PreviewSmartChatMsg(account)
		if !preview.OK {
			return SmartChatMsgSyncStatus{State: "error", Message: "Preview local data and select a valid ESO account before enabling automatic updates."}
		}
		account = preview.Account
	}
	access := a.GetSmartChatMsgAccess()
	if !access.Enabled || !access.Available || enabled && !access.LocalEnabled {
		return SmartChatMsgSyncStatus{State: "error", Message: "Integration/file access could not be confirmed. Automatic updates are stopped for this session."}
	}
	r.syncMu.Lock()
	if r.syncGeneration != requestGeneration {
		r.syncMu.Unlock()
		return a.GetSmartChatMsgSyncStatus()
	}
	r.mu.Lock()
	if r.generation != access.generation || !r.access.ValidUntil.After(time.Now()) {
		r.mu.Unlock()
		r.syncMu.Unlock()
		return SmartChatMsgSyncStatus{State: "error", Message: "Account capability changed; retry."}
	}
	e := writeSmartChatMsgSyncPreference(r, access, smartChatMsgSyncPreference{Enabled: enabled, Account: account})
	r.mu.Unlock()
	r.syncMu.Unlock()
	if e != nil {
		return SmartChatMsgSyncStatus{State: "error", Message: "Automatic-update preference could not be saved."}
	}
	return a.startSmartChatMsgSync(requestGeneration, true)
}
func (a *App) CheckSmartChatMsgUpdates() SmartChatMsgSyncStatus {
	r := a.smartChatMsgRuntime()
	r.syncMu.Lock()
	worker := r.syncWorker
	if worker != nil {
		select {
		case worker.trigger <- struct{}{}:
		default:
		}
	}
	r.syncMu.Unlock()
	return a.GetSmartChatMsgSyncStatus()
}
func (a *App) fetchSmartChatMsgCatalog(ctx context.Context, access SmartChatMsgAccess, token string) (SmartChatMsgCatalog, error) {
	var empty SmartChatMsgCatalog
	r := a.smartChatMsgRuntime()
	session, e := r.loadSession()
	if e != nil || session.Token != token {
		return empty, fmt.Errorf("account session changed")
	}
	request, e := http.NewRequestWithContext(ctx, http.MethodGet, strings.TrimRight(session.AuthServerURL, "/")+"/api/guildsync/smartchatmsg/catalog", nil)
	if e != nil {
		return empty, e
	}
	request.Header.Set("Authorization", "Bearer "+token)
	client := http.Client{Timeout: 8 * time.Second, CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}
	response, e := client.Do(request)
	if e != nil {
		return empty, e
	}
	defer response.Body.Close()
	data, e := io.ReadAll(io.LimitReader(response.Body, 2*1024*1024+1))
	if e != nil || len(data) > 2*1024*1024 || response.StatusCode != 200 {
		return empty, fmt.Errorf("published catalog unavailable")
	}
	var reply struct {
		OK      bool                `json:"ok"`
		Catalog SmartChatMsgCatalog `json:"catalog"`
	}
	decoder := json.NewDecoder(bytes.NewReader(data))
	decoder.UseNumber()
	if e = decoder.Decode(&reply); e != nil || !reply.OK || reply.Catalog.GuildID != access.GuildID || !scmRevision(reply.Catalog.Revision) {
		return empty, fmt.Errorf("invalid catalog identity/revision")
	}
	return reply.Catalog, nil
}
