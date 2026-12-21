package main

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"os"
	"strings"
	"sync/atomic"
	"testing"
	"time"
)

func scmWorkerFixture(t *testing.T) (*smartChatMsgSyncWorker, *int, *int, *ESORunningStatus, *time.Time) {
	t.Helper()
	checks, applies := 0, 0
	eso := ESORunningStatus{}
	now := time.Now()
	ctx, cancel := context.WithCancel(context.Background())
	t.Cleanup(cancel)
	w := &smartChatMsgSyncWorker{ctx: ctx, cancel: cancel, trigger: make(chan struct{}, 1), record: smartChatMsgSyncPreference{Enabled: true, Account: "@one", IntervalSeconds: 60, InstalledRevision: "1"}, now: func() time.Time { return now }, valid: func() bool { return true }, eso: func() ESORunningStatus { return eso }, revision: func(context.Context) (scmRevisionInfo, error) {
		checks++
		return scmRevisionInfo{GuildID: "761817", Revision: "2", Exists: true}, nil
	}, persist: func(smartChatMsgSyncPreference) error { return nil }, install: func(context.Context, string) SmartChatMsgApplyResult {
		applies++
		return SmartChatMsgApplyResult{OK: true, InstalledRevision: "2"}
	}}
	return w, &checks, &applies, &eso, &now
}
func TestSmartChatMsgAutomaticNewerOnlyAndBoundedPolling(t *testing.T) {
	w, checks, applies, _, now := scmWorkerFixture(t)
	w.cycle(false)
	if *checks != 1 || *applies != 1 || w.record.InstalledRevision != "2" || w.snapshot().State != "up_to_date" {
		t.Fatal(w.snapshot(), *checks, *applies)
	}
	w.cycle(false)
	if *checks != 1 {
		t.Fatal("unbounded polling")
	}
	*now = now.Add(time.Minute)
	w.cycle(false)
	if *checks != 2 || *applies != 1 {
		t.Fatal("unchanged revision was downloaded/applied")
	}
}
func TestSmartChatMsgAutomaticPendingESOAndUnknownSurvivesRestart(t *testing.T) {
	for _, unknown := range []bool{false, true} {
		w, _, applies, eso, now := scmWorkerFixture(t)
		*eso = ESORunningStatus{Running: true}
		if unknown {
			*eso = ESORunningStatus{Error: "unknown"}
		}
		var durable smartChatMsgSyncPreference
		w.persist = func(p smartChatMsgSyncPreference) error { durable = p; return nil }
		w.cycle(false)
		if *applies != 0 || durable.PendingRevision != "2" || w.snapshot().State != "waiting_for_eso" {
			t.Fatal(w.snapshot(), durable)
		}
		replacement, _, nextApplies, nextESO, _ := scmWorkerFixture(t)
		replacement.record = durable
		*nextESO = ESORunningStatus{}
		replacement.cycle(false)
		if *nextApplies != 1 || replacement.record.PendingRevision != "" {
			t.Fatal("restart did not finish pending update")
		}
		_ = now
	}
}
func TestSmartChatMsgAutomaticRetriesBoundedAndReviewSticky(t *testing.T) {
	w, checks, applies, _, now := scmWorkerFixture(t)
	w.revision = func(context.Context) (scmRevisionInfo, error) {
		*checks++
		return scmRevisionInfo{}, errors.New("offline")
	}
	for i := 0; i < 5; i++ {
		w.cycle(true)
		*now = now.Add(time.Hour)
	}
	if !w.record.NeedsReview || w.record.Attempts != 5 {
		t.Fatal(w.record)
	}
	w.cycle(true)
	if *checks != 5 || *applies != 0 {
		t.Fatal("review retried automatically")
	}
}
func TestSmartChatMsgAutomaticConflictPersistenceFailureAndRevocation(t *testing.T) {
	for _, mode := range []string{"conflict", "unconfirmed", "storage", "revoked"} {
		t.Run(mode, func(t *testing.T) {
			w, _, applies, _, _ := scmWorkerFixture(t)
			switch mode {
			case "conflict", "unconfirmed":
				w.install = func(context.Context, string) SmartChatMsgApplyResult { return SmartChatMsgApplyResult{State: mode} }
			case "storage":
				w.persist = func(smartChatMsgSyncPreference) error { return errors.New("disk full") }
			case "revoked":
				w.revision = func(context.Context) (scmRevisionInfo, error) { return scmRevisionInfo{}, scmSyncAuthorizationError{} }
			}
			w.cycle(false)
			if w.record.InstalledRevision != "1" || *applies != 0 {
				t.Fatal("unsafe apply acknowledged")
			}
			if mode == "revoked" {
				if w.ctx.Err() == nil {
					t.Fatal("revoked worker kept running")
				}
			} else if w.snapshot().State != "needs_review" {
				t.Fatal(w.snapshot())
			}
		})
	}
}
func TestSmartChatMsgAutomaticIgnoresOldOrMissingAndStopsInvalidSession(t *testing.T) {
	w, _, applies, _, _ := scmWorkerFixture(t)
	w.revision = func(context.Context) (scmRevisionInfo, error) {
		return scmRevisionInfo{Revision: "0", Exists: true}, nil
	}
	w.cycle(false)
	if !w.record.NeedsReview || *applies != 0 {
		t.Fatal("rollback accepted")
	}
	w, _, applies, _, _ = scmWorkerFixture(t)
	w.valid = func() bool { return false }
	w.cycle(false)
	if w.ctx.Err() == nil || *applies != 0 {
		t.Fatal("changed session not cancelled")
	}
}
func TestSmartChatMsgAutomaticUsesManualPathAndPreservesRecentChoices(t *testing.T) {
	a, path, r, _ := scmManualTestApp(t)
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	result := a.installSmartChatMsgAutomatically(ctx, "@one")
	if !result.OK || result.InstalledRevision != "1" {
		t.Fatal(result)
	}
	data, _ := os.ReadFile(path)
	if !strings.Contains(string(data), "guildSyncPublications") {
		t.Fatal("missing verified marker")
	}
	r.manualMu.Lock()
	if r.manualPlan != nil || r.manualBusy {
		t.Fatal("automatic plan leaked")
	}
	r.manualMu.Unlock()
}
func TestSmartChatMsgAutomaticDoesNotReplaceUserReview(t *testing.T) {
	a, _, _, _ := scmManualTestApp(t)
	p := a.PrepareSmartChatMsgUpdate("@one")
	if !p.OK {
		t.Fatal(p.Message)
	}
	result := a.installSmartChatMsgAutomatically(context.Background(), "@one")
	if result.OK || result.State != "busy" {
		t.Fatal(result)
	}
	if !a.ApplySmartChatMsgUpdate(p.PlanID).OK {
		t.Fatal("user review overwritten")
	}
}
func TestSmartChatMsgDurableStateBoundedAndNoCredentials(t *testing.T) {
	a, _, r, _ := scmManualTestApp(t)
	access := a.GetSmartChatMsgAccess()
	record := smartChatMsgSyncPreference{Enabled: true, Account: "@one", IntervalSeconds: 60, PendingRevision: "3", Attempts: 2, NeedsReview: true}
	if e := writeSmartChatMsgSyncPreference(r, access, record); e != nil {
		t.Fatal(e)
	}
	values, e := readSmartChatMsgSyncPreferences(r)
	if e != nil || values[access.UserID+":"+access.GuildID].PendingRevision != "3" {
		t.Fatal(values, e)
	}
	path, _ := smartChatMsgSyncPreferencesPath(r)
	data, _ := os.ReadFile(path)
	if strings.Contains(string(data), "session") {
		t.Fatal("token persisted")
	}
	os.WriteFile(path, []byte(strings.Repeat(" ", 65537)), 0600)
	if _, e = readSmartChatMsgSyncPreferences(r); e == nil {
		t.Fatal("unbounded state")
	}
}

func TestSmartChatMsgAutomaticManualBusyDoesNotIncreasePolling(t *testing.T) {
	w, checks, _, _, now := scmWorkerFixture(t)
	w.install = func(context.Context, string) SmartChatMsgApplyResult { return SmartChatMsgApplyResult{State: "busy"} }
	w.cycle(false)
	*now = now.Add(5 * time.Second)
	w.cycle(false)
	if *checks != 1 {
		t.Fatal("manual review increased revision polling")
	}
}
func TestSmartChatMsgAutomaticFailureBackoffSurvivesCheckNow(t *testing.T) {
	w, checks, _, _, _ := scmWorkerFixture(t)
	w.revision = func(context.Context) (scmRevisionInfo, error) {
		*checks++
		return scmRevisionInfo{}, errors.New("offline")
	}
	w.cycle(true)
	w.cycle(true)
	if *checks != 1 || w.record.Attempts != 1 || w.record.NextRetryAt.IsZero() {
		t.Fatal("Check Now bypassed backoff")
	}
}
func TestSmartChatMsgAutomaticUnknownDoesNotExhaustRetries(t *testing.T) {
	w, _, applies, eso, now := scmWorkerFixture(t)
	*eso = ESORunningStatus{Error: "unknown"}
	for i := 0; i < 20; i++ {
		w.cycle(false)
		*now = now.Add(time.Minute)
	}
	if *applies != 0 || w.record.Attempts != 0 || w.record.NeedsReview || w.record.PendingRevision != "2" {
		t.Fatal(w.record)
	}
}
func TestSmartChatMsgAutomaticNoPublishedCatalogDoesNotInstall(t *testing.T) {
	w, _, applies, _, _ := scmWorkerFixture(t)
	w.record.InstalledRevision = ""
	w.revision = func(context.Context) (scmRevisionInfo, error) {
		return scmRevisionInfo{Revision: "0", Exists: false}, nil
	}
	w.cycle(false)
	if *applies != 0 || w.record.PendingRevision != "" || w.record.NeedsReview {
		t.Fatal(w.record)
	}
}

func scmAwaitSync(t *testing.T, a *App, state string) SmartChatMsgSyncStatus {
	t.Helper()
	until := time.Now().Add(3 * time.Second)
	for time.Now().Before(until) {
		s := a.GetSmartChatMsgSyncStatus()
		if s.State == state {
			return s
		}
		time.Sleep(5 * time.Millisecond)
	}
	t.Fatal("state not reached", state, a.GetSmartChatMsgSyncStatus())
	return SmartChatMsgSyncStatus{}
}
func TestSmartChatMsgAutomaticEndToEndSubscriptionReconnectAndDisable(t *testing.T) {
	a, path, r, catalog := scmManualTestApp(t)
	var running atomic.Bool
	running.Store(true)
	var gets, heads atomic.Int64
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, req *http.Request) {
		if req.Header.Get("Authorization") != "Bearer session" {
			w.WriteHeader(401)
			return
		}
		switch {
		case strings.HasSuffix(req.URL.Path, "/catalog"):
			gets.Add(1)
			json.NewEncoder(w).Encode(map[string]any{"ok": true, "catalog": catalog})
		case strings.HasSuffix(req.URL.Path, "/revision"):
			heads.Add(1)
			json.NewEncoder(w).Encode(map[string]any{"ok": true, "revision": scmRevisionInfo{GuildID: catalog.GuildID, Revision: catalog.Revision, Exists: true, AccountContext: "own-account-v1"}})
		default:
			json.NewEncoder(w).Encode(map[string]any{"ok": true, "capability": SmartChatMsgAccess{Enabled: true, Available: true, UserID: "123", GuildID: catalog.GuildID, AccountContext: "own-account-v1", ValidUntil: time.Now().Add(10 * time.Second)}})
		}
	}))
	defer server.Close()
	r.loadSession = func() (GuildSyncSession, error) {
		return GuildSyncSession{LoggedIn: true, Allowed: true, Token: "session", AuthServerURL: server.URL}, nil
	}
	r.esoStatus = func() ESORunningStatus { return ESORunningStatus{Running: running.Load()} }
	defer a.StopSmartChatMsgSync()
	a.ConfigureSmartChatMsgAutomaticUpdates(true, "@one", 1)
	status := scmAwaitSync(t, a, "waiting_for_eso")
	if status.IntervalSeconds != 30 || gets.Load() != 0 {
		t.Fatal("catalog downloaded while pending", status, gets.Load())
	}
	a.StopSmartChatMsgSync()
	values, e := readSmartChatMsgSyncPreferences(r)
	if e != nil || values["123:"+catalog.GuildID].PendingRevision != catalog.Revision {
		t.Fatal("pending state lost", values, e)
	}
	a.StartSmartChatMsgSync()
	scmAwaitSync(t, a, "waiting_for_eso")
	running.Store(false)
	a.CheckSmartChatMsgUpdates()
	scmAwaitSync(t, a, "up_to_date")
	if gets.Load() != 2 {
		t.Fatal("automatic did not use the two manual catalog rechecks", gets.Load())
	}
	data, _ := os.ReadFile(path)
	if string(data) == scmFixture {
		t.Fatal("update not installed")
	}
	a.StopSmartChatMsgSync()
	a.StartSmartChatMsgSync()
	scmAwaitSync(t, a, "up_to_date")
	if gets.Load() != 2 {
		t.Fatal("unchanged revision downloaded again")
	}
	status = a.ConfigureSmartChatMsgAutomaticUpdates(false, "@one", 60)
	if status.Enabled || status.State != "disabled" {
		t.Fatal(status)
	}
	prior := heads.Load()
	a.StartSmartChatMsgSync()
	if a.GetSmartChatMsgSyncStatus().Enabled || heads.Load() != prior {
		t.Fatal("disabled subscription restarted")
	}
}
func TestSmartChatMsgAutomaticStopCancelsInFlightDownload(t *testing.T) {
	a, path, r, catalog := scmManualTestApp(t)
	entered := make(chan struct{})
	exited := make(chan struct{})
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, req *http.Request) {
		switch {
		case strings.HasSuffix(req.URL.Path, "/catalog"):
			close(entered)
			<-req.Context().Done()
			close(exited)
		case strings.HasSuffix(req.URL.Path, "/revision"):
			json.NewEncoder(w).Encode(map[string]any{"ok": true, "revision": scmRevisionInfo{GuildID: catalog.GuildID, Revision: catalog.Revision, Exists: true, AccountContext: "own-account-v1"}})
		default:
			json.NewEncoder(w).Encode(map[string]any{"ok": true, "capability": SmartChatMsgAccess{Enabled: true, Available: true, UserID: "123", GuildID: catalog.GuildID, AccountContext: "own-account-v1", ValidUntil: time.Now().Add(10 * time.Second)}})
		}
	}))
	defer server.Close()
	r.loadSession = func() (GuildSyncSession, error) {
		return GuildSyncSession{LoggedIn: true, Allowed: true, Token: "session", AuthServerURL: server.URL}, nil
	}
	defer a.StopSmartChatMsgSync()
	a.ConfigureSmartChatMsgAutomaticUpdates(true, "@one", 60)
	select {
	case <-entered:
	case <-time.After(3 * time.Second):
		t.Fatal("download not started")
	}
	a.StopSmartChatMsgSync()
	select {
	case <-exited:
	case <-time.After(3 * time.Second):
		t.Fatal("download not cancelled")
	}
	data, _ := os.ReadFile(path)
	if string(data) != scmFixture {
		t.Fatal("stopped worker wrote the file")
	}
}
