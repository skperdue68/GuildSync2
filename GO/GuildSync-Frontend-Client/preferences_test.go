package main

import (
	"encoding/json"
	"testing"
)

func TestStartupPreferenceDefaultsPreserveExplicitChoices(t *testing.T) {
	for _, tc := range []struct {
		name, data       string
		login, minimized bool
	}{
		{"new install", `{}`, true, true},
		{"existing explicit false", `{"startAtLogin":false,"startMinimized":false}`, false, false},
		{"existing explicit true", `{"startAtLogin":true,"startMinimized":true}`, true, true},
	} {
		t.Run(tc.name, func(t *testing.T) {
			prefs := defaultDesktopPreferences()
			if err := json.Unmarshal([]byte(tc.data), &prefs); err != nil {
				t.Fatal(err)
			}
			if prefs.StartAtLogin != tc.login || prefs.StartMinimized != tc.minimized {
				t.Fatalf("got login=%v minimized=%v", prefs.StartAtLogin, prefs.StartMinimized)
			}
		})
	}
}

func TestStartupLoginInitializationPreservesSavedFalse(t *testing.T) {
	for _, tc := range []struct {
		data      string
		active    bool
		wantCalls int
	}{
		{``, false, 1}, {`{"startAtLogin":false}`, false, 0}, {`{"startAtLogin":true}`, false, 1}, {`{"closeToTray":true}`, false, 0}, {``, true, 0},
	} {
		calls := 0
		_, err := initializeStartupPreferences([]byte(tc.data), tc.active, func() error { calls++; return nil })
		if err != nil || calls != tc.wantCalls {
			t.Fatalf("data=%q calls=%d err=%v", tc.data, calls, err)
		}
	}
}
func TestStartMinimizedAppliesOnlyToInitialShow(t *testing.T) {
	a := NewApp(nil, nil)
	if !a.consumeStartMinimized(true) {
		t.Fatal("first show should honor startup preference")
	}
	if a.consumeStartMinimized(true) {
		t.Fatal("later authentication/show calls must reopen the window")
	}
	b := NewApp(nil, nil)
	b.startHidden = true
	if b.consumeStartMinimized(false) {
		t.Fatal("explicit false must override login hidden flag")
	}
}
func TestDesktopStartupChoicesSurvivePreferenceWrites(t *testing.T) {
	root := t.TempDir()
	t.Setenv("APPDATA", root)
	t.Setenv("XDG_CONFIG_HOME", root)
	prefs := defaultDesktopPreferences()
	prefs.StartAtLogin = false
	prefs.StartMinimized = false
	if err := writeDesktopPreferences(prefs); err != nil {
		t.Fatal(err)
	}
	loaded := readDesktopPreferences()
	if loaded.StartAtLogin || loaded.StartMinimized {
		t.Fatal("explicit opt-outs did not survive restart")
	}
	app := NewApp(nil, nil)
	if _, err := app.SetCloseToTray(false); err != nil {
		t.Fatal(err)
	}
	loaded = readDesktopPreferences()
	if loaded.StartAtLogin || loaded.StartMinimized {
		t.Fatal("unrelated setting overwrote startup opt-outs")
	}
}
