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

func scmManualTestApp(t *testing.T) (*App, string, *smartChatMsgRuntime, *SmartChatMsgCatalog) {
	t.Helper()
	dir := t.TempDir()
	savedVarsDirMu.Lock()
	old := savedVarsDirValue
	savedVarsDirValue = dir
	savedVarsDirMu.Unlock()
	t.Cleanup(func() { savedVarsDirMu.Lock(); savedVarsDirValue = old; savedVarsDirMu.Unlock() })
	path := filepath.Join(dir, "SmartChatMsg.lua")
	if e := os.WriteFile(path, []byte(scmFixture), 0600); e != nil {
		t.Fatal(e)
	}
	catalog := scmTestCatalog()
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Header.Get("Authorization") != "Bearer session" {
			w.WriteHeader(401)
			return
		}
		if strings.HasSuffix(r.URL.Path, "/catalog") {
			json.NewEncoder(w).Encode(map[string]any{"ok": true, "catalog": catalog})
			return
		}
		json.NewEncoder(w).Encode(map[string]any{"ok": true, "capability": SmartChatMsgAccess{Enabled: true, Available: true, UserID: "123", GuildID: catalog.GuildID, AccountContext: "own-account-v1", ValidUntil: time.Now().Add(10 * time.Second)}})
	}))
	t.Cleanup(server.Close)
	a := &App{}
	runtime := a.smartChatMsgRuntime()
	runtime.loadSession = func() (GuildSyncSession, error) {
		return GuildSyncSession{LoggedIn: true, Allowed: true, Token: "session", AuthServerURL: server.URL}, nil
	}
	prefs := filepath.Join(t.TempDir(), "access.json")
	runtime.preferencesPath = func() (string, error) { return prefs, nil }
	runtime.esoStatus = func() ESORunningStatus { return ESORunningStatus{} }
	if !a.SetSmartChatMsgFileAccessEnabled(true).LocalEnabled {
		t.Fatal("test opt-in failed")
	}
	t.Cleanup(func() { a.CancelSmartChatMsgManualApply() })
	return a, path, runtime, &catalog
}
func TestSmartChatMsgManualApplyRereadsRecentLocalChoices(t *testing.T) {
	a, path, _, _ := scmManualTestApp(t)
	plan := a.PrepareSmartChatMsgUpdate("@one")
	if !plan.OK || plan.PlanID == "" {
		t.Fatal("merge plan failed", plan.Message)
	}
	data, _ := os.ReadFile(path)
	if string(data) != scmFixture {
		t.Fatal("prepare wrote the file")
	}
	edited := scmEditAccount(t, string(data), func(account map[string]any) {
		messages := scmMap(account["messages"])
		for _, raw := range messages {
			m := scmMap(raw)
			if m["id"] == "m1" {
				m["paused"] = true
			}
		}
		account["privateLatest"] = "keep latest local edit"
	})
	if e := os.WriteFile(path, []byte(edited), 0600); e != nil {
		t.Fatal(e)
	}
	result := a.ApplySmartChatMsgUpdate(plan.PlanID)
	if !result.OK || result.InstalledRevision != "1" {
		t.Fatal("manual apply failed", result.Message)
	}
	data, _ = os.ReadFile(path)
	root, e := parseSmartChatMsgLua(string(data))
	if e != nil {
		t.Fatal(e)
	}
	account := scmMap(scmAt(root, []string{"Default", "@one", "$AccountWide"}))
	if account["privateLatest"] != "keep latest local edit" {
		t.Fatal("recent private edit lost")
	}
	p, e := parseSmartChatMsgPreview(string(data), "@one", plan.GuildID)
	if e != nil || p.LocalChoices.Messages["m1"].Enabled == nil || *p.LocalChoices.Messages["m1"].Enabled || p.LocalChoices.Messages["m1"].Paused == nil || !*p.LocalChoices.Messages["m1"].Paused {
		t.Fatal("local choices lost", e)
	}
	backups, e := os.ReadDir(filepath.Join(filepath.Dir(path), "GuildSyncBackups", "SmartChatMsg"))
	if e != nil || len(backups) != 1 {
		t.Fatal("original not backed up")
	}
	backup, _ := os.ReadFile(filepath.Join(filepath.Dir(path), "GuildSyncBackups", "SmartChatMsg", backups[0].Name()))
	if string(backup) != edited {
		t.Fatal("backup was stale review snapshot, not actual original")
	}
}
func TestSmartChatMsgManualApplyBlocksESOAndChangedPublication(t *testing.T) {
	for _, mode := range []string{"running", "unknown", "revision", "definition", "cancelled", "expired", "wrong-plan"} {
		t.Run(mode, func(t *testing.T) {
			a, path, r, catalog := scmManualTestApp(t)
			plan := a.PrepareSmartChatMsgUpdate("@one")
			if !plan.OK {
				t.Fatal(plan.Message)
			}
			id := plan.PlanID
			switch mode {
			case "running":
				r.esoStatus = func() ESORunningStatus { return ESORunningStatus{Running: true} }
			case "unknown":
				r.esoStatus = func() ESORunningStatus { return ESORunningStatus{Error: "unknown"} }
			case "revision":
				catalog.Revision = "2"
			case "definition":
				catalog.Commands[0].Messages[0].Text = "changed after review"
			case "cancelled":
				a.CancelSmartChatMsgManualApply()
			case "expired":
				r.manualMu.Lock()
				r.manualPlan.expires = time.Now().Add(-time.Second)
				r.manualMu.Unlock()
			case "wrong-plan":
				id = "untrusted-plan"
			}
			result := a.ApplySmartChatMsgUpdate(id)
			if result.OK || result.InstalledRevision != "" {
				t.Fatal("unsafe apply accepted")
			}
			data, _ := os.ReadFile(path)
			if string(data) != scmFixture {
				t.Fatal("blocked apply changed target")
			}
		})
	}
}

func TestSmartChatMsgManualCommitFailureGuards(t *testing.T) {
	for _, mode := range []string{"start-at-final", "unknown-at-final", "concurrent-edit", "staging-corrupt", "cancel-at-final", "backup-failure", "foreign-lock", "permission", "account-context", "account-removed", "folder"} {
		t.Run(mode, func(t *testing.T) {
			a, path, r, _ := scmManualTestApp(t)
			plan := a.PrepareSmartChatMsgUpdate("@one")
			if !plan.OK {
				t.Fatal(plan.Message)
			}
			expected := scmFixture
			checks := 0
			switch mode {
			case "backup-failure":
				os.WriteFile(filepath.Join(filepath.Dir(path), "GuildSyncBackups"), []byte("keep"), 0600)
			case "foreign-lock":
				os.WriteFile(filepath.Join(filepath.Dir(path), ".GuildSync-SmartChatMsg.lock"), []byte("other writer"), 0600)
			case "permission":
				a.SetSmartChatMsgFileAccessEnabled(false)
			case "account-context":
				r.manualMu.Lock()
				r.manualPlan.accountContext = "changed-context"
				r.manualMu.Unlock()
			case "account-removed":
				expected = strings.Replace(scmFixture, "@one", "@other", 1)
				os.WriteFile(path, []byte(expected), 0600)
			case "folder":
				savedVarsDirMu.Lock()
				savedVarsDirValue = t.TempDir()
				savedVarsDirMu.Unlock()
			}
			r.esoStatus = func() ESORunningStatus {
				checks++
				if mode == "start-at-final" && checks >= 5 {
					return ESORunningStatus{Running: true}
				}
				if mode == "unknown-at-final" && checks >= 5 {
					return ESORunningStatus{Error: "unknown"}
				}
				if mode == "concurrent-edit" && checks == 4 {
					expected = scmFixture + "\n-- concurrent edit\n"
					os.WriteFile(path, []byte(expected), 0600)
				}
				if mode == "staging-corrupt" && checks == 5 {
					files, _ := filepath.Glob(filepath.Join(filepath.Dir(path), ".GuildSync-SmartChatMsg-*"))
					for _, file := range files {
						os.WriteFile(file, []byte("malformed staging"), 0600)
					}
				}
				if mode == "cancel-at-final" && checks == 5 {
					r.manualMu.Lock()
					cancel := r.manualCancel
					r.manualMu.Unlock()
					if cancel != nil {
						cancel()
					}
				}
				return ESORunningStatus{}
			}
			result := a.ApplySmartChatMsgUpdate(plan.PlanID)
			if result.OK || result.InstalledRevision != "" {
				t.Fatal("unsafe apply accepted", mode, result)
			}
			actual, e := os.ReadFile(path)
			if e != nil || string(actual) != expected {
				t.Fatal("failed apply overwrote current file")
			}
			if mode == "foreign-lock" {
				data, _ := os.ReadFile(filepath.Join(filepath.Dir(path), ".GuildSync-SmartChatMsg.lock"))
				if string(data) != "other writer" {
					t.Fatal("foreign lock removed")
				}
			}
		})
	}
}
func TestSmartChatMsgManualApplyRequiresCurrentConsentAndDoesNotCreateBackgroundFiles(t *testing.T) {
	a, path, r, _ := scmManualTestApp(t)
	a.SetSmartChatMsgFileAccessEnabled(false)
	if plan := a.PrepareSmartChatMsgUpdate("@one"); plan.OK {
		t.Fatal("plan without file consent")
	}
	a.SetSmartChatMsgFileAccessEnabled(true)
	plan := a.PrepareSmartChatMsgUpdate("@one")
	if !plan.OK {
		t.Fatal(plan.Message)
	}
	result := a.ApplySmartChatMsgUpdate(plan.PlanID)
	if !result.OK {
		t.Fatal(result.Message)
	}
	prefs, _ := r.preferencesPath()
	if _, e := os.Stat(filepath.Join(filepath.Dir(prefs), "smartchatmsg-sync.json")); !os.IsNotExist(e) {
		t.Fatal("manual apply created an automatic-update preference")
	}
	if _, e := os.Stat(filepath.Join(filepath.Dir(path), ".GuildSync-SmartChatMsg.lock")); !os.IsNotExist(e) {
		t.Fatal("write lock was not released")
	}
	if result := a.ApplySmartChatMsgUpdate(plan.PlanID); result.OK {
		t.Fatal("consumed plan was reusable")
	}
}

func TestSmartChatMsgInstalledRevisionOnlyAdvancesOnSuccessfulApply(t *testing.T) {
	a, path, r, catalog := scmManualTestApp(t)
	one := a.PrepareSmartChatMsgUpdate("@one")
	if result := a.ApplySmartChatMsgUpdate(one.PlanID); !result.OK {
		t.Fatal(result.Message)
	}
	catalog.Revision = "2"
	catalog.Commands[0].Messages[0].Text = "Revision two"
	two := a.PrepareSmartChatMsgUpdate("@one")
	if !two.OK {
		t.Fatal(two.Message)
	}
	r.esoStatus = func() ESORunningStatus { return ESORunningStatus{Running: true} }
	if result := a.ApplySmartChatMsgUpdate(two.PlanID); result.OK || result.InstalledRevision != "" {
		t.Fatal("failed apply reported installed revision")
	}
	data, _ := os.ReadFile(path)
	root, e := parseSmartChatMsgLua(string(data))
	if e != nil {
		t.Fatal(e)
	}
	account := scmMap(scmAt(root, []string{"Default", "@one", "$AccountWide"}))
	if scmMap(scmMap(account["guildSyncPublications"])[catalog.GuildID])["revision"] != "1" {
		t.Fatal("failed apply advanced revision marker")
	}
	r.esoStatus = func() ESORunningStatus { return ESORunningStatus{} }
	if result := a.ApplySmartChatMsgUpdate(two.PlanID); !result.OK || result.InstalledRevision != "2" {
		t.Fatal("explicit retry failed", result.Message)
	}
}
func TestSmartChatMsgStaleCancelCannotDiscardNewPlan(t *testing.T) {
	a, _, _, _ := scmManualTestApp(t)
	old := a.PrepareSmartChatMsgUpdate("@one")
	next := a.PrepareSmartChatMsgUpdate("@one")
	if !old.OK || !next.OK {
		t.Fatal("prepare failed")
	}
	if a.CancelSmartChatMsgMergePlan(old.PlanID) {
		t.Fatal("stale plan cancellation succeeded")
	}
	if result := a.ApplySmartChatMsgUpdate(next.PlanID); !result.OK {
		t.Fatal("new plan was cancelled", result.Message)
	}
}

func TestSmartChatMsgManualBackupRetentionAndReadbackVerification(t *testing.T) {
	a, path, _, catalog := scmManualTestApp(t)
	plan := a.PrepareSmartChatMsgUpdate("@one")
	if result := a.ApplySmartChatMsgUpdate(plan.PlanID); !result.OK {
		t.Fatal(result.Message)
	}
	data, _ := os.ReadFile(path)
	info, _ := os.Stat(path)
	if e := scmReadVerifiedFile(path, info, data, "@one", catalog.GuildID, "999"); e == nil {
		t.Fatal("incorrect installed revision passed readback verification")
	}
	for i := 0; i < 7; i++ {
		if e := scmBackup(path, data, 0600); e != nil {
			t.Fatal(e)
		}
	}
	dir := filepath.Join(filepath.Dir(path), "GuildSyncBackups", "SmartChatMsg")
	entries, e := os.ReadDir(dir)
	if e != nil || len(entries) != 5 {
		t.Fatal("backup retention limit failed")
	}
	other := filepath.Join(dir, "keep.txt")
	os.WriteFile(other, []byte("keep"), 0600)
	if e := scmBackup(path, data, 0600); e != nil {
		t.Fatal(e)
	}
	if bytes, _ := os.ReadFile(other); string(bytes) != "keep" {
		t.Fatal("unrelated backup file removed")
	}
}

func TestSmartChatMsgAutomaticCancellationAndSettingsOwnership(t *testing.T) {
	a, path, r, _ := scmManualTestApp(t)
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	checks := 0
	r.esoStatus = func() ESORunningStatus {
		checks++
		if checks == 1 {
			a.CancelSmartChatMsgManualApply()
			a.CancelSmartChatMsgSettingsAccess()
			if !a.GetSmartChatMsgSettingsAccess().Available {
				t.Fatal("settings lost automatic lease")
			}
		}
		if checks == 5 {
			cancel()
		}
		return ESORunningStatus{}
	}
	result := a.installSmartChatMsgAutomatically(ctx, "@one")
	if result.OK || result.InstalledRevision != "" {
		t.Fatal("cancelled automatic commit succeeded", result)
	}
	data, _ := os.ReadFile(path)
	if string(data) != scmFixture {
		t.Fatal("cancelled update changed the file")
	}
}
func TestSmartChatMsgAutomaticFreezeMetadataRevisionBeforeWrite(t *testing.T) {
	a, path, _, _ := scmManualTestApp(t)
	result := a.installSmartChatMsgAutomaticallyFor(context.Background(), "@one", a.GetSmartChatMsgAccess(), path, "2")
	if result.OK || result.State != "conflict" {
		t.Fatal(result)
	}
	data, _ := os.ReadFile(path)
	if string(data) != scmFixture {
		t.Fatal("changed publication installed without review")
	}
}

func TestSmartChatMsgAutomaticMalformedFileRequiresReviewWithoutRetry(t *testing.T) {
	a, path, _, _ := scmManualTestApp(t)
	os.WriteFile(path, []byte("not serialized Lua"), 0600)
	result := a.installSmartChatMsgAutomatically(context.Background(), "@one")
	if result.OK || result.State != "conflict" {
		t.Fatal("malformed local file was classified as retryable", result)
	}
}
func TestSmartChatMsgManualRereadMalformedConflict(t *testing.T) {
	a, path, _, _ := scmManualTestApp(t)
	plan := a.PrepareSmartChatMsgUpdate("@one")
	if !plan.OK {
		t.Fatal(plan.Message)
	}
	os.WriteFile(path, []byte("not serialized Lua"), 0600)
	result := a.ApplySmartChatMsgUpdate(plan.PlanID)
	if result.OK || result.State != "conflict" {
		t.Fatal("reread conflict not classified", result)
	}
}
