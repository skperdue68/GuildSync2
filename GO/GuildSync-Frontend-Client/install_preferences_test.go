package main

import (
	"encoding/json"
	"os"
	"path/filepath"
	"testing"
)

func TestInstallerResetPreservesOtherPreferences(t *testing.T) {
	path := filepath.Join(t.TempDir(), "desktop-preferences.json")
	original := []byte(`{"startMinimized":true,"startAtLogin":false,"closeToTray":true,"futureOption":"keep"}`)
	if err := os.WriteFile(path, original, 0600); err != nil {
		t.Fatal(err)
	}
	if err := resetInstalledStartupPreference(path); err != nil {
		t.Fatal(err)
	}
	data, err := os.ReadFile(path)
	if err != nil {
		t.Fatal(err)
	}
	var fields map[string]any
	if err := json.Unmarshal(data, &fields); err != nil {
		t.Fatal(err)
	}
	if fields["startMinimized"] != false || fields["startAtLogin"] != false || fields["closeToTray"] != false || fields["futureOption"] != "keep" {
		t.Fatalf("unexpected preferences: %s", data)
	}
}

func TestOnlyInstallerCommandResetsPreference(t *testing.T) {
	for _, args := range [][]string{nil, {"--start-hidden"}, {"--other", "--reset-window-preferences"}} {
		if isInstallerPreferenceReset(args) {
			t.Fatalf("ordinary arguments requested reset: %v", args)
		}
	}
	if !isInstallerPreferenceReset([]string{"--reset-window-preferences"}) {
		t.Fatal("installer command not recognized")
	}
}

func TestInstallerResetMissingPreferencesLeavesFirstRunInitializationAlone(t *testing.T) {
	path := filepath.Join(t.TempDir(), "new-user", "desktop-preferences.json")
	if err := resetInstalledStartupPreference(path); err != nil {
		t.Fatal(err)
	}
	if _, err := os.Stat(path); !os.IsNotExist(err) {
		t.Fatalf("first-run preferences created: %v", err)
	}
}

func TestInstallerResetReportsInvalidPreferencesWithoutOverwriting(t *testing.T) {
	for _, contents := range []string{"invalid", "null", "[]"} {
		path := filepath.Join(t.TempDir(), "desktop-preferences.json")
		if err := os.WriteFile(path, []byte(contents), 0600); err != nil {
			t.Fatal(err)
		}
		if err := resetInstalledStartupPreference(path); err == nil {
			t.Fatalf("accepted %q", contents)
		}
		data, _ := os.ReadFile(path)
		if string(data) != contents {
			t.Fatal("invalid preferences overwritten")
		}
	}
}
