package main

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

func newTestDesktopDiagnostics(t *testing.T) *desktopDiagnostics {
	t.Helper()
	d := newDesktopDiagnostics("2.2.1", t.TempDir())
	d.esoStatusFn = func() ESORunningStatus { return ESORunningStatus{Message: "ESO does not appear to be running."} }
	t.Cleanup(d.close)
	return d
}

func TestDesktopDiagnosticRotationIsBounded(t *testing.T) {
	w := &desktopRotatingWriter{dir: t.TempDir(), maxBytes: 180, backups: 2}
	for i := 0; i < 30; i++ {
		if _, err := w.Write([]byte(strings.Repeat("diagnostic line ", 3) + "\n")); err != nil {
			t.Fatal(err)
		}
	}
	_ = w.close()
	files := 0
	for _, path := range w.files() {
		if info, err := os.Stat(path); err == nil && info.Mode().IsRegular() {
			files++
			if info.Size() > 400 {
				t.Fatalf("rotated file grew beyond its bound: %s (%d bytes)", filepath.Base(path), info.Size())
			}
		}
	}
	if files > 3 {
		t.Fatalf("expected at most three diagnostic files, got %d", files)
	}
	if files == 0 {
		t.Fatal("diagnostics did not create a log file")
	}
}

func TestDesktopDiagnosticsRedactsSecretsAndPaths(t *testing.T) {
	d := newTestDesktopDiagnostics(t)
	home, _ := os.UserHomeDir()
	d.record("ERROR", "sync.banking", "token=super-secret Bearer abc.def password=hunter2 at "+filepath.Join(home, "Documents", "GuildSyncBanking.lua"))
	view := d.view()
	for _, secret := range []string{"super-secret", "abc.def", "hunter2"} {
		if strings.Contains(view.LogText, secret) {
			t.Fatalf("diagnostic log leaked %q", secret)
		}
	}
	if strings.Contains(view.LogText, home) {
		t.Fatal("diagnostic log leaked the user home path")
	}
	if !strings.Contains(view.LogText, "[redacted]") {
		t.Fatal("diagnostic log did not mark redacted text")
	}
}

func TestDesktopDiagnosticsTemporaryReportingAndUploadQueue(t *testing.T) {
	d := newTestDesktopDiagnostics(t)
	view, err := d.updateReporting(true, 24)
	if err != nil || !view.Settings.ReportingActive {
		t.Fatalf("temporary reporting did not activate: %v %+v", err, view.Settings)
	}
	if !strings.Contains(view.Settings.ReportingStatus, "Temporary until") {
		t.Fatalf("unexpected reporting status %q", view.Settings.ReportingStatus)
	}
	report := d.buildReport(false)
	if report.ReportID == "" || report.ClientID == "" || report.OS == "" || report.Arch == "" {
		t.Fatalf("incomplete report: %+v", report)
	}
	if report.Manual || len(report.Events) == 0 {
		t.Fatalf("automatic report shape is wrong: %+v", report)
	}
	if d.view().State.QueuePending != 1 {
		t.Fatal("prepared report was not queued")
	}
	if d.markUpload(report.ReportID, false, "connection lost").State.QueuePending != 1 {
		t.Fatal("a failed upload must remain queued for retry")
	}
	if d.markUpload(report.ReportID, true, "accepted").State.QueuePending != 0 {
		t.Fatal("a successful upload was not removed from the queue")
	}
	d.setSync("banking", true, "Banking synchronized.")
	lastSuccess := d.view().State.LastSuccessfulSyncAt
	if lastSuccess == "" {
		t.Fatal("successful synchronization was not recorded")
	}
	d.setSync("roster", false, "Roster synchronization failed.")
	if d.view().State.LastSuccessfulSyncAt != lastSuccess || d.view().State.LastSyncOK {
		t.Fatal("a failed attempt overwrote the last successful synchronization")
	}
	if _, err := d.updateReporting(true, 2); err == nil {
		t.Fatal("unsupported temporary duration was accepted")
	}
	d.mu.Lock()
	d.settings.TemporaryUntil = time.Now().Add(-time.Hour).UTC().Format(time.RFC3339)
	d.refreshReportingStateLocked(time.Now())
	d.mu.Unlock()
	if d.view().Settings.ReportingActive || d.buildReport(false).Unavailable == "" {
		t.Fatal("expired temporary reporting remained active")
	}
	if _, err := d.updateReporting(false, 0); err != nil {
		t.Fatal(err)
	}
	if d.buildReport(false).Unavailable == "" {
		t.Fatal("automatic reporting was sent while disabled")
	}
	if d.buildReport(true).ReportID == "" {
		t.Fatal("manual report was blocked while automatic reporting was off")
	}
}

func TestDesktopDiagnosticsPersistClientAndSettings(t *testing.T) {
	root := t.TempDir()
	first := newDesktopDiagnostics("2.2.1", root)
	t.Cleanup(first.close)
	first.esoStatusFn = func() ESORunningStatus { return ESORunningStatus{} }
	if _, err := first.updateReporting(true, 0); err != nil {
		t.Fatal(err)
	}
	second := newDesktopDiagnostics("2.2.1", root)
	t.Cleanup(second.close)
	second.esoStatusFn = func() ESORunningStatus { return ESORunningStatus{} }
	if first.clientID != second.clientID {
		t.Fatal("desktop client id did not persist")
	}
	if !second.settings.RemoteReporting || !second.settings.ReportingActive {
		t.Fatal("remote reporting preference did not persist")
	}
}

func TestDesktopAddOnAndSavedVariablesDetection(t *testing.T) {
	root := t.TempDir()
	live := filepath.Join(root, "live")
	saved := filepath.Join(live, "SavedVariables")
	addon := filepath.Join(live, "AddOns", "GuildSyncBanking")
	if err := os.MkdirAll(saved, 0755); err != nil {
		t.Fatal(err)
	}
	if err := os.MkdirAll(addon, 0755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(addon, "GuildSyncBanking.txt"), []byte("## Title: GuildSync Banking\n"), 0644); err != nil {
		t.Fatal(err)
	}
	app := NewApp(nil, nil)
	app.SetSavedVarsDirSetting(saved)
	t.Cleanup(func() { app.SetSavedVarsDirSetting("") })
	status := desktopAddOnStatus()
	if !status.DirectoryFound || len(status.Found) != 1 || status.Found[0] != "GuildSyncBanking" {
		t.Fatalf("add-on detection failed: %+v", status)
	}
	if len(status.Missing) != 5 {
		t.Fatalf("expected five missing add-ons, got %+v", status.Missing)
	}
	files := desktopSavedVariablesStatus()
	if !files.DirectoryAvailable || len(files.Files) == 0 {
		t.Fatalf("SavedVariables detection failed: %+v", files)
	}
}
