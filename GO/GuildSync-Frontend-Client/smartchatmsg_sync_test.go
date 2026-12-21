package main

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

func TestSmartChatMsgWorkerQueuesUntilESOClosesAndRefetches(t *testing.T) {
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	running := true
	reads, writes := 0, 0
	w := &smartChatMsgSyncWorker{ctx: ctx, token: "s", account: "@one", guildID: "9007199254740993", loadSession: func() (GuildSyncSession, error) {
		return GuildSyncSession{LoggedIn: true, Allowed: true, Token: "s"}, nil
	}, access: func() SmartChatMsgAccess {
		return SmartChatMsgAccess{Enabled: true, Available: true, LocalEnabled: true, GuildID: "9007199254740993"}
	}, eso: func() ESORunningStatus { return ESORunningStatus{Running: running} }, catalog: func(context.Context, SmartChatMsgAccess, string) (SmartChatMsgCatalog, error) {
		reads++
		c := scmTestCatalog()
		if reads > 1 {
			c.Revision = "2"
		}
		return c, nil
	}, apply: func(_ context.Context, _ SmartChatMsgAccess, c SmartChatMsgCatalog, _ string, _ string) (bool, error) {
		writes++
		if c.Revision != "2" {
			t.Fatal("queued stale catalog was applied")
		}
		return true, nil
	}}
	w.cycle(true)
	if reads != 1 || writes != 0 || w.snapshot().State != "waiting_for_eso" {
		t.Fatal("running ESO was not queued")
	}
	running = false
	w.cycle(false)
	if reads != 2 || writes != 1 {
		t.Fatal("closure did not refetch/apply latest")
	}
	cancel()
	w.cycle(true)
	if writes != 1 {
		t.Fatal("cancelled worker wrote")
	}
}
func TestSmartChatMsgAtomicApplyPreservesSourceOnESOStartOrEdit(t *testing.T) {
	dir := t.TempDir()
	savedVarsDirMu.Lock()
	old := savedVarsDirValue
	savedVarsDirValue = dir
	savedVarsDirMu.Unlock()
	defer func() { savedVarsDirMu.Lock(); savedVarsDirValue = old; savedVarsDirMu.Unlock() }()
	path := filepath.Join(dir, "SmartChatMsg.lua")
	if e := os.WriteFile(path, []byte(scmFixture), 0600); e != nil {
		t.Fatal(e)
	}
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		json.NewEncoder(w).Encode(map[string]any{"ok": true, "capability": SmartChatMsgAccess{Enabled: true, Available: true, UserID: "123", GuildID: "9007199254740993", ValidUntil: time.Now().Add(10 * time.Second)}})
	}))
	defer server.Close()
	a := &App{}
	r := a.smartChatMsgRuntime()
	r.loadSession = func() (GuildSyncSession, error) {
		return GuildSyncSession{LoggedIn: true, Allowed: true, Token: "s", AuthServerURL: server.URL}, nil
	}
	prefs := filepath.Join(t.TempDir(), "access.json")
	r.preferencesPath = func() (string, error) { return prefs, nil }
	a.SetSmartChatMsgFileAccessEnabled(true)
	if e := writeSmartChatMsgSyncPreference(r, SmartChatMsgAccess{UserID: "123", GuildID: "9007199254740993"}, smartChatMsgSyncPreference{Enabled: true, Account: "@one"}); e != nil {
		t.Fatal(e)
	}
	checks := 0
	r.esoStatus = func() ESORunningStatus {
		checks++
		if checks > 1 {
			return ESORunningStatus{Running: true}
		}
		return ESORunningStatus{}
	}
	_, e := a.applySmartChatMsgCatalog(context.Background(), a.GetSmartChatMsgAccess(), scmTestCatalog(), "@one", "s")
	if e == nil {
		t.Fatal("ESO started before commit but write succeeded")
	}
	data, _ := os.ReadFile(path)
	if string(data) != scmFixture {
		t.Fatal("source changed while ESO started")
	}
	r.esoStatus = func() ESORunningStatus { return ESORunningStatus{} }
	changed, e := a.applySmartChatMsgCatalog(context.Background(), a.GetSmartChatMsgAccess(), scmTestCatalog(), "@one", "s")
	if e != nil || !changed {
		t.Fatal("closed ESO did not apply", e)
	}
	data, _ = os.ReadFile(path)
	if !strings.Contains(string(data), "guildSyncPublications") {
		t.Fatal("publication marker missing")
	}
}

func scmSyncTestApp(t *testing.T) (*App, string, *smartChatMsgRuntime) {
	t.Helper()
	dir := t.TempDir()
	savedVarsDirMu.Lock()
	prior := savedVarsDirValue
	savedVarsDirValue = dir
	savedVarsDirMu.Unlock()
	t.Cleanup(func() { savedVarsDirMu.Lock(); savedVarsDirValue = prior; savedVarsDirMu.Unlock() })
	path := filepath.Join(dir, "SmartChatMsg.lua")
	if e := os.WriteFile(path, []byte(scmFixture), 0600); e != nil {
		t.Fatal(e)
	}
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, request *http.Request) {
		if strings.HasSuffix(request.URL.Path, "/catalog") {
			json.NewEncoder(w).Encode(map[string]any{"ok": true, "catalog": scmTestCatalog()})
			return
		}
		json.NewEncoder(w).Encode(map[string]any{"ok": true, "capability": SmartChatMsgAccess{Enabled: true, Available: true, UserID: "123", GuildID: "9007199254740993", ValidUntil: time.Now().Add(10 * time.Second)}})
	}))
	t.Cleanup(server.Close)
	a := &App{}
	r := a.smartChatMsgRuntime()
	r.loadSession = func() (GuildSyncSession, error) {
		return GuildSyncSession{LoggedIn: true, Allowed: true, Token: "s", AuthServerURL: server.URL}, nil
	}
	prefs := filepath.Join(t.TempDir(), "access.json")
	r.preferencesPath = func() (string, error) { return prefs, nil }
	r.esoStatus = func() ESORunningStatus { return ESORunningStatus{} }
	if !a.SetSmartChatMsgFileAccessEnabled(true).LocalEnabled {
		t.Fatal("test consent setup failed")
	}
	if e := writeSmartChatMsgSyncPreference(r, SmartChatMsgAccess{UserID: "123", GuildID: "9007199254740993"}, smartChatMsgSyncPreference{Enabled: true, Account: "@one"}); e != nil {
		t.Fatal(e)
	}
	t.Cleanup(func() { a.StopSmartChatMsgSync() })
	return a, path, r
}
func TestSmartChatMsgApplyFailureGuardsLeaveOriginalIntact(t *testing.T) {
	for _, mode := range []string{"unknown", "start-at-commit", "edit", "backup", "lock", "cancel", "cancel-at-final", "preference"} {
		t.Run(mode, func(t *testing.T) {
			a, path, r := scmSyncTestApp(t)
			ctx, cancel := context.WithCancel(context.Background())
			defer cancel()
			checks := 0
			expected := scmFixture
			if mode == "backup" {
				if e := os.WriteFile(filepath.Join(filepath.Dir(path), "GuildSyncBackups"), []byte("preserve"), 0600); e != nil {
					t.Fatal(e)
				}
			}
			if mode == "lock" {
				os.WriteFile(filepath.Join(filepath.Dir(path), ".GuildSync-SmartChatMsg.lock"), []byte("another writer"), 0600)
			}
			if mode == "preference" {
				writeSmartChatMsgSyncPreference(r, SmartChatMsgAccess{UserID: "123", GuildID: "9007199254740993"}, smartChatMsgSyncPreference{Enabled: false, Account: "@one"})
			}
			r.esoStatus = func() ESORunningStatus {
				checks++
				if mode == "unknown" {
					return ESORunningStatus{Error: "detector failed"}
				}
				if mode == "start-at-commit" && checks >= 4 {
					return ESORunningStatus{Running: true}
				}
				if mode == "edit" && checks == 2 {
					expected = scmFixture + "\n-- external edit\n"
					if e := os.WriteFile(path, []byte(expected), 0600); e != nil {
						t.Fatal(e)
					}
				}
				if mode == "cancel" && checks == 3 || mode == "cancel-at-final" && checks == 4 {
					cancel()
				}
				return ESORunningStatus{}
			}
			if _, e := a.applySmartChatMsgCatalog(ctx, a.GetSmartChatMsgAccess(), scmTestCatalog(), "@one", "s"); e == nil {
				t.Fatal("unsafe write was accepted")
			}
			data, e := os.ReadFile(path)
			if e != nil || string(data) != expected {
				t.Fatal("original/concurrent edit was overwritten")
			}
			if mode == "lock" {
				data, _ := os.ReadFile(filepath.Join(filepath.Dir(path), ".GuildSync-SmartChatMsg.lock"))
				if string(data) != "another writer" {
					t.Fatal("foreign lock was removed")
				}
			}
		})
	}
}
func TestSmartChatMsgBackupsAreBoundedAndDoNotRemoveOtherFiles(t *testing.T) {
	path := filepath.Join(t.TempDir(), "SmartChatMsg.lua")
	for i := 0; i < 7; i++ {
		if e := scmBackup(path, []byte("original"), 0600); e != nil {
			t.Fatal(e)
		}
	}
	dir := filepath.Join(filepath.Dir(path), "GuildSyncBackups", "SmartChatMsg")
	entries, e := os.ReadDir(dir)
	if e != nil || len(entries) != 5 {
		t.Fatal("backup limit not enforced")
	}
	other := filepath.Join(dir, "keep.txt")
	os.WriteFile(other, []byte("keep"), 0600)
	if e = scmBackup(path, []byte("next"), 0600); e != nil {
		t.Fatal(e)
	}
	if data, _ := os.ReadFile(other); string(data) != "keep" {
		t.Fatal("unrelated backup file deleted")
	}
}
func TestSmartChatMsgWorkerUnknownESOAndCancelledCatalogNeverApply(t *testing.T) {
	for _, mode := range []string{"unknown", "cancelled", "revoked"} {
		ctx, cancel := context.WithCancel(context.Background())
		writes := 0
		w := &smartChatMsgSyncWorker{ctx: ctx, token: "s", account: "@one", guildID: "9007199254740993", loadSession: func() (GuildSyncSession, error) {
			return GuildSyncSession{LoggedIn: true, Allowed: true, Token: "s"}, nil
		}, access: func() SmartChatMsgAccess {
			return SmartChatMsgAccess{Enabled: mode != "revoked", Available: true, LocalEnabled: true, GuildID: "9007199254740993"}
		}, eso: func() ESORunningStatus {
			if mode == "unknown" {
				return ESORunningStatus{Error: "unknown"}
			}
			return ESORunningStatus{}
		}, catalog: func(context.Context, SmartChatMsgAccess, string) (SmartChatMsgCatalog, error) {
			if mode == "cancelled" {
				cancel()
			}
			return scmTestCatalog(), nil
		}, apply: func(context.Context, SmartChatMsgAccess, SmartChatMsgCatalog, string, string) (bool, error) {
			writes++
			return true, nil
		}}
		w.cycle(true)
		cancel()
		if writes != 0 {
			t.Fatal("unhealthy/cancelled worker applied data")
		}
		if mode == "unknown" && w.snapshot().State != "detection_unknown" {
			t.Fatal("unknown ESO did not remain queued")
		}
	}
}
func TestSmartChatMsgStartupCannotReopenAfterStop(t *testing.T) {
	a, _, r := scmSyncTestApp(t)
	r.esoStatus = func() ESORunningStatus { return ESORunningStatus{Running: true} }
	r.syncMu.Lock()
	generation := r.syncGeneration
	r.syncMu.Unlock()
	a.StopSmartChatMsgSync()
	status := a.startSmartChatMsgSync(generation, true)
	if status.Enabled {
		t.Fatal("cancelled enable request restarted worker")
	}
	r.syncMu.Lock()
	worker := r.syncWorker
	r.syncMu.Unlock()
	if worker != nil {
		t.Fatal("stopped worker was recreated")
	}
}

func TestSmartChatMsgDefaultOffAndOfflineDisable(t *testing.T) {
	a, path, r := scmSyncTestApp(t)
	access := a.GetSmartChatMsgAccess()
	if e := writeSmartChatMsgSyncPreference(r, access, smartChatMsgSyncPreference{Account: "@one"}); e != nil {
		t.Fatal(e)
	}
	if status := a.StartSmartChatMsgSync(); status.Enabled || status.State != "disabled" {
		t.Fatal("automatic updates did not stay off")
	}
	if data, _ := os.ReadFile(path); string(data) != scmFixture {
		t.Fatal("disabled startup read/changed target")
	}
	r.loadSession = func() (GuildSyncSession, error) {
		return GuildSyncSession{LoggedIn: true, Allowed: true, Token: "s", AuthServerURL: "http://127.0.0.1:1"}, nil
	}
	if status := a.SetSmartChatMsgAutomaticUpdates(false, "@one"); status.Enabled || status.State != "disabled" {
		t.Fatal("offline disable failed")
	}
	values, e := readSmartChatMsgSyncPreferences(r)
	if e != nil || values[access.UserID+":"+access.GuildID].Enabled {
		t.Fatal("disabled preference was not persisted")
	}
}
func TestSmartChatMsgLateStartupReplyCannotRestartWorker(t *testing.T) {
	a, _, r := scmSyncTestApp(t)
	started, release := make(chan struct{}), make(chan struct{})
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, request *http.Request) {
		close(started)
		<-release
		json.NewEncoder(w).Encode(map[string]any{"ok": true, "capability": SmartChatMsgAccess{Enabled: true, Available: true, UserID: "123", GuildID: "9007199254740993", ValidUntil: time.Now().Add(10 * time.Second)}})
	}))
	defer server.Close()
	r.loadSession = func() (GuildSyncSession, error) {
		return GuildSyncSession{LoggedIn: true, Allowed: true, Token: "s", AuthServerURL: server.URL}, nil
	}
	done := make(chan SmartChatMsgSyncStatus, 1)
	go func() { done <- a.StartSmartChatMsgSync() }()
	<-started
	a.StopSmartChatMsgSync()
	close(release)
	if status := <-done; status.Enabled {
		t.Fatal("late startup reply enabled worker")
	}
	r.syncMu.Lock()
	worker := r.syncWorker
	r.syncMu.Unlock()
	if worker != nil {
		t.Fatal("worker restarted after cancellation")
	}
}

func TestSmartChatMsgAutomaticWorkerAppliesPublishedCatalogEndToEnd(t *testing.T) {
	a, path, _ := scmSyncTestApp(t)
	status := a.StartSmartChatMsgSync()
	if !status.Enabled {
		t.Fatal("consented worker did not start", status)
	}
	deadline := time.Now().Add(3 * time.Second)
	for time.Now().Before(deadline) {
		status = a.GetSmartChatMsgSyncStatus()
		if status.State == "applied" {
			break
		}
		if status.State == "error" {
			t.Fatal("worker apply failed", status.Message)
		}
		time.Sleep(5 * time.Millisecond)
	}
	if status.State != "applied" || status.Revision != "1" {
		t.Fatal("published revision was not applied", status)
	}
	data, e := os.ReadFile(path)
	if e != nil {
		t.Fatal(e)
	}
	preview, e := parseSmartChatMsgPreview(string(data), "@one", "9007199254740993")
	if e != nil || preview.LocalChoices.Messages["m1"].Enabled == nil || *preview.LocalChoices.Messages["m1"].Enabled {
		t.Fatal("end-to-end update lost local disabled choice", e)
	}
}
