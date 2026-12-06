package main

import (
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"sync"
)

// DesktopPreferences holds window/tray and login behaviour that the profile menu
// exposes. Installers reset StartMinimized and CloseToTray; other choices are retained.
type DesktopPreferences struct {
	CloseToTray           bool   `json:"closeToTray"`
	StartMinimized        bool   `json:"startMinimized"`
	StartAtLogin          bool   `json:"startAtLogin"`
	TrayAvailable         bool   `json:"trayAvailable"`
	StartAtLoginSupported bool   `json:"startAtLoginSupported"`
	Version               string `json:"version"`
}

var prefsMu sync.Mutex

func desktopPreferencesPath() (string, error) {
	root, err := os.UserConfigDir()
	if err != nil {
		return "", err
	}
	return filepath.Join(root, "GuildSync", "desktop-preferences.json"), nil
}

func defaultDesktopPreferences() DesktopPreferences {
	// A new install opens its window and quits when it is closed. Hiding to the
	// tray and starting hidden were the historical behaviour, but a first-time
	// user reads a missing window as a failed launch, so both stay off until
	// they are chosen in the profile menu.
	return DesktopPreferences{CloseToTray: false, StartAtLogin: true, StartMinimized: false}
}

func readDesktopPreferences() DesktopPreferences {
	settings := defaultDesktopPreferences()
	path, err := desktopPreferencesPath()
	if err != nil {
		return settings
	}
	data, err := os.ReadFile(path)
	if err != nil {
		return settings
	}
	if json.Unmarshal(data, &settings) != nil {
		return defaultDesktopPreferences()
	}
	return settings
}

func writeDesktopPreferences(settings DesktopPreferences) error {
	path, err := desktopPreferencesPath()
	if err != nil {
		return err
	}
	if err := os.MkdirAll(filepath.Dir(path), 0755); err != nil {
		return err
	}
	data, err := json.MarshalIndent(settings, "", "  ")
	if err != nil {
		return err
	}
	return os.WriteFile(path, data, 0644)
}

// preferences returns the stored preferences with the state that only the host
// can answer (tray host present, login item actually registered) filled in.
func (a *App) preferences() DesktopPreferences {
	prefsMu.Lock()
	defer prefsMu.Unlock()
	settings := readDesktopPreferences()
	settings.TrayAvailable = a.supportsTray()
	settings.StartAtLoginSupported = startAtLoginSupported()
	if settings.StartAtLoginSupported {
		settings.StartAtLogin = startAtLoginActive()
	}
	settings.Version = appVersion
	return settings
}

func (a *App) GetDesktopPreferences() DesktopPreferences {
	return a.preferences()
}

func (a *App) SetCloseToTray(enabled bool) (DesktopPreferences, error) {
	prefsMu.Lock()
	settings := readDesktopPreferences()
	settings.CloseToTray = enabled
	err := writeDesktopPreferences(settings)
	prefsMu.Unlock()
	return a.preferences(), err
}

func (a *App) SetStartAtLogin(enabled bool) (DesktopPreferences, error) {
	if !startAtLoginSupported() {
		return a.preferences(), fmt.Errorf("starting at login is not supported on this platform")
	}
	if err := setStartAtLogin(enabled); err != nil {
		return a.preferences(), err
	}
	prefsMu.Lock()
	settings := readDesktopPreferences()
	settings.StartAtLogin = enabled
	err := writeDesktopPreferences(settings)
	prefsMu.Unlock()
	return a.preferences(), err
}

// closeToTrayEnabled reports whether the close button should hide the window
// instead of quitting. Callers still need a tray host to fall back on.
func (a *App) closeToTrayEnabled() bool {
	prefsMu.Lock()
	defer prefsMu.Unlock()
	return readDesktopPreferences().CloseToTray
}

// initializeStartupPreferences migrates old installations without changing an
// explicitly saved login choice or enabling login for an existing disabled item.
// The callback keeps migration tests independent of the host login registry.
func initializeStartupPreferences(data []byte, active bool, enable func() error) (DesktopPreferences, error) {
	settings := defaultDesktopPreferences()
	if len(data) > 0 {
		if err := json.Unmarshal(data, &settings); err != nil {
			return settings, err
		}
		var fields map[string]json.RawMessage
		_ = json.Unmarshal(data, &fields)
		if _, saved := fields["startAtLogin"]; !saved {
			settings.StartAtLogin = active
		}
	}
	if settings.StartAtLogin && !active {
		if err := enable(); err != nil {
			return settings, err
		}
	}
	return settings, nil
}

func initializeDesktopStartupPreferences() error {
	if !startAtLoginSupported() {
		return nil
	}
	prefsMu.Lock()
	defer prefsMu.Unlock()
	path, err := desktopPreferencesPath()
	if err != nil {
		return err
	}
	data, err := os.ReadFile(path)
	if err != nil && !os.IsNotExist(err) {
		return err
	}
	settings, err := initializeStartupPreferences(data, startAtLoginActive(), func() error { return setStartAtLogin(true) })
	if err != nil {
		return err
	}
	return writeDesktopPreferences(settings)
}

func (a *App) SetStartMinimized(enabled bool) (DesktopPreferences, error) {
	prefsMu.Lock()
	settings := readDesktopPreferences()
	settings.StartMinimized = enabled
	err := writeDesktopPreferences(settings)
	prefsMu.Unlock()
	return a.preferences(), err
}
