package main

import (
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"testing"
	"time"
)

func TestSmartChatMsgDefaultDoesNotPermitOrRegisterFileAccess(t *testing.T) {
	a := &App{}
	r := a.smartChatMsgRuntime()
	r.loadSession = func() (GuildSyncSession, error) { return GuildSyncSession{}, errors.New("signed out") }
	if a.GetSmartChatMsgAccess().Available || a.smartChatMsgFileAccessAllowed() {
		t.Fatal("signed out capability granted")
	}
	for _, file := range getSavedVarsWatchFiles() {
		if file.Key == "smartchatmsg" || file.FileName == "SmartChatMsg.lua" {
			t.Fatal("step 3 must not register a SmartChatMsg watcher")
		}
	}
}

func TestSmartChatMsgNativeUsesVerifiedBackendAndPreservesScopedOptIn(t *testing.T) {
	available := true
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != "/api/guildsync/smartchatmsg/capability" || r.Header.Get("Authorization") != "Bearer session" {
			t.Error("native verification was not authenticated")
			w.WriteHeader(401)
			return
		}
		json.NewEncoder(w).Encode(map[string]any{"ok": true, "capability": SmartChatMsgAccess{Enabled: true, Available: available, UserID: "123", GuildID: "761817", ValidUntil: time.Now().Add(10 * time.Second)}})
	}))
	defer server.Close()
	a := &App{}
	r := a.smartChatMsgRuntime()
	subject := "123"
	r.loadSession = func() (GuildSyncSession, error) {
		return GuildSyncSession{LoggedIn: true, Allowed: true, Token: "session", AuthServerURL: server.URL, User: GuildSyncUser{DiscordUserID: subject}}, nil
	}
	path := filepath.Join(t.TempDir(), "prefs.json")
	r.preferencesPath = func() (string, error) { return path, nil }
	if a.GetSmartChatMsgAccess().LocalEnabled {
		t.Fatal("opt-in must default off")
	}
	if !a.SetSmartChatMsgFileAccessEnabled(true).LocalEnabled || !a.smartChatMsgFileAccessAllowed() {
		t.Fatal("verified opt-in did not activate")
	}
	available = false
	if a.GetSmartChatMsgAccess().Available || a.smartChatMsgFileAccessAllowed() {
		t.Fatal("revocation did not close native gate")
	}
	available = true
	if !a.GetSmartChatMsgAccess().LocalEnabled {
		t.Fatal("capability disable must not erase local preference")
	}
	a.CancelSmartChatMsgAccess()
	if a.smartChatMsgFileAccessAllowed() {
		t.Fatal("cancellation retained access")
	}
}

func TestSmartChatMsgNativeIgnoresStaleResponseAfterCancellation(t *testing.T) {
	started, release := make(chan struct{}), make(chan struct{})
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		close(started)
		<-release
		json.NewEncoder(w).Encode(map[string]any{"ok": true, "capability": SmartChatMsgAccess{Enabled: true, Available: true, UserID: "123", GuildID: "761817", ValidUntil: time.Now().Add(10 * time.Second)}})
	}))
	defer server.Close()
	a := &App{}
	r := a.smartChatMsgRuntime()
	r.loadSession = func() (GuildSyncSession, error) {
		return GuildSyncSession{LoggedIn: true, Allowed: true, Token: "session", AuthServerURL: server.URL}, nil
	}
	r.preferencesPath = func() (string, error) {
		t.Error("cancelled request read local preferences")
		return "", errors.New("stop")
	}
	done := make(chan SmartChatMsgAccess, 1)
	go func() { done <- a.GetSmartChatMsgAccess() }()
	<-started
	a.CancelSmartChatMsgAccess()
	close(release)
	if (<-done).Available || a.smartChatMsgFileAccessAllowed() {
		t.Fatal("stale reply restored native access")
	}
}
