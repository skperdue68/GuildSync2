package main

import (
	"encoding/json"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"time"
)

// Never persist credentials, catalog bodies, or a prepared write plan.
// Pending revisions must be prepared again against the actual local file.
type smartChatMsgSyncPreference struct {
	ReviewMessage     string    `json:"reviewMessage,omitempty"`
	Enabled           bool      `json:"enabled"`
	Account           string    `json:"account"`
	FilePath          string    `json:"filePath"`
	IntervalSeconds   int       `json:"intervalSeconds"`
	InstalledRevision string    `json:"installedRevision"`
	PendingRevision   string    `json:"pendingRevision"`
	Attempts          int       `json:"attempts"`
	NextRetryAt       time.Time `json:"nextRetryAt"`
	NeedsReview       bool      `json:"needsReview"`
	LastSuccess       time.Time `json:"lastSuccess"`
}

func scmSyncInterval(seconds int) int {
	if seconds == 0 {
		return 60
	}
	if seconds < 30 {
		return 30
	}
	if seconds > 3600 {
		return 3600
	}
	return seconds
}
func smartChatMsgSyncPreferencesPath(r *smartChatMsgRuntime) (string, error) {
	path, e := r.preferencesPath()
	return filepath.Join(filepath.Dir(path), "smartchatmsg-sync.json"), e
}
func readSmartChatMsgSyncPreferences(r *smartChatMsgRuntime) (map[string]smartChatMsgSyncPreference, error) {
	r.syncStoreMu.Lock()
	defer r.syncStoreMu.Unlock()
	return scmReadSyncState(r)
}
func scmReadSyncState(r *smartChatMsgRuntime) (map[string]smartChatMsgSyncPreference, error) {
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
	data, e := io.ReadAll(io.LimitReader(file, 65537))
	if e != nil || len(data) > 65536 {
		return nil, fmt.Errorf("automatic update state exceeds limit")
	}
	var values map[string]smartChatMsgSyncPreference
	if e = json.Unmarshal(data, &values); e != nil {
		return nil, e
	}
	if values == nil {
		values = map[string]smartChatMsgSyncPreference{}
	}
	if len(values) > 100 {
		return nil, fmt.Errorf("too many subscriptions")
	}
	for key, v := range values {
		if len(key) > 66 || len(v.ReviewMessage) > 2048 || len(v.Account) > 128 || len(v.FilePath) > 4096 || v.Attempts < 0 || v.Attempts > 5 || v.InstalledRevision != "" && !scmRevision(v.InstalledRevision) || v.PendingRevision != "" && !scmRevision(v.PendingRevision) {
			return nil, fmt.Errorf("invalid automatic update state")
		}
	}
	return values, nil
}
func writeSmartChatMsgSyncPreference(r *smartChatMsgRuntime, access SmartChatMsgAccess, value smartChatMsgSyncPreference) error {
	r.syncStoreMu.Lock()
	defer r.syncStoreMu.Unlock()
	values, e := scmReadSyncState(r)
	if e != nil {
		return e
	}
	if !smartChatMsgID.MatchString(access.UserID) || !smartChatMsgID.MatchString(access.GuildID) {
		return fmt.Errorf("invalid subscription scope")
	}
	values[access.UserID+":"+access.GuildID] = value
	data, e := json.MarshalIndent(values, "", "  ")
	if e != nil || len(data) > 65536 || len(values) > 100 {
		return fmt.Errorf("automatic update state exceeds limit")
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
	defer os.Remove(file.Name())
	if _, e = file.Write(data); e != nil {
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
	return os.Rename(file.Name(), path)
}
