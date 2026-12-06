package main

import (
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
)

// Installers invoke this command as the installing user, before any Wails
// initialization. Ordinary launches must preserve the user's later opt-in.
func isInstallerPreferenceReset(args []string) bool {
	return len(args) == 1 && args[0] == "--reset-window-preferences"
}

func resetInstalledStartupPreference(path string) error {
	data, err := os.ReadFile(path)
	if os.IsNotExist(err) {
		return nil // New users already default to a visible window.
	}
	if err != nil {
		return err
	}
	var fields map[string]json.RawMessage
	if err := json.Unmarshal(data, &fields); err != nil {
		return err
	}
	if fields == nil {
		return fmt.Errorf("desktop preferences must be a JSON object")
	}
	fields["startMinimized"] = json.RawMessage("false")
	fields["closeToTray"] = json.RawMessage("false")
	data, err = json.MarshalIndent(fields, "", "  ")
	if err != nil {
		return err
	}
	// Replace only after the complete update has been written, retaining every
	// other field (including preferences introduced by future versions).
	tmp, err := os.CreateTemp(filepath.Dir(path), ".desktop-preferences-*")
	if err != nil {
		return err
	}
	defer os.Remove(tmp.Name())
	_, writeErr := tmp.Write(data)
	closeErr := tmp.Close()
	if writeErr != nil {
		return writeErr
	}
	if closeErr != nil {
		return closeErr
	}
	return os.Rename(tmp.Name(), path)
}
