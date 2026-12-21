package main

import (
	"bytes"
	"context"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"time"
)

func scmReadSnapshot(file *os.File) ([]byte, error) {
	data, e := io.ReadAll(io.LimitReader(file, smartChatMsgMaxBytes+1))
	if e != nil || len(data) > smartChatMsgMaxBytes {
		return nil, fmt.Errorf("SmartChatMsg.lua exceeds the read limit")
	}
	return data, nil
}
func scmCurrentMatches(path string, before os.FileInfo, original []byte) bool {
	info, e := os.Lstat(path)
	if e != nil || !info.Mode().IsRegular() || !os.SameFile(before, info) || info.Size() > smartChatMsgMaxBytes {
		return false
	}
	file, e := os.Open(path)
	if e != nil {
		return false
	}
	defer file.Close()
	opened, e := file.Stat()
	if e != nil || !os.SameFile(info, opened) {
		return false
	}
	data, e := scmReadSnapshot(file)
	return e == nil && bytes.Equal(data, original)
}
func scmBackup(filePath string, data []byte, mode os.FileMode) error {
	dir := filepath.Join(filepath.Dir(filePath), "GuildSyncBackups", "SmartChatMsg")
	if e := os.MkdirAll(dir, 0700); e != nil {
		return e
	}
	file, e := os.CreateTemp(dir, "SmartChatMsg.lua.sync-backup-*")
	if e != nil {
		return e
	}
	path := file.Name()
	good := false
	defer func() {
		if !good {
			os.Remove(path)
		}
	}()
	if e = file.Chmod(mode.Perm()); e != nil {
		file.Close()
		return e
	}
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
	good = true
	entries, e := os.ReadDir(dir)
	if e != nil {
		return e
	}
	type backup struct {
		name  string
		stamp time.Time
	}
	list := []backup{}
	for _, entry := range entries {
		if !entry.IsDir() && strings.HasPrefix(entry.Name(), "SmartChatMsg.lua.sync-backup-") {
			info, e := entry.Info()
			if e == nil {
				list = append(list, backup{entry.Name(), info.ModTime()})
			}
		}
	}
	sort.Slice(list, func(i, j int) bool {
		if list[i].stamp.Equal(list[j].stamp) {
			return list[i].name < list[j].name
		}
		return list[i].stamp.Before(list[j].stamp)
	})
	for len(list) > 5 {
		if e := os.Remove(filepath.Join(dir, list[0].name)); e != nil {
			return e
		}
		list = list[1:]
	}
	return nil
}
func (a *App) applySmartChatMsgCatalog(ctx context.Context, access SmartChatMsgAccess, catalog SmartChatMsgCatalog, account, token string) (bool, error) {
	fail := func(message string) (bool, error) { return false, fmt.Errorf("%s", message) }
	if ctx.Err() != nil {
		return fail("Automatic updates were cancelled.")
	}
	if esoStatusBlocksSavedVarsWrites(a.smartChatMsgESOStatus()) {
		return fail("ESO is running or its status is unknown; updates remain queued.")
	}
	r := a.smartChatMsgRuntime()
	file, before, path, e := a.openSmartChatMsgPreviewFile(access)
	if e != nil {
		return false, e
	}
	original, e := scmReadSnapshot(file)
	file.Close()
	if e != nil {
		return false, e
	}
	output, changed, e := mergeSmartChatMsgCatalog(string(original), account, catalog)
	if e != nil {
		return false, e
	}
	if !changed {
		return false, nil
	}
	renewed := a.GetSmartChatMsgAccess()
	if renewed.sessionToken != token || renewed.UserID != access.UserID || renewed.GuildID != catalog.GuildID || !renewed.Enabled || !renewed.Available || !renewed.LocalEnabled || ctx.Err() != nil {
		return fail("SmartChatMsg account/access changed; update discarded.")
	}
	if esoStatusBlocksSavedVarsWrites(a.smartChatMsgESOStatus()) {
		return fail("ESO started or detection is uncertain; update remains queued.")
	}
	lockPath := filepath.Join(filepath.Dir(path), ".GuildSync-SmartChatMsg.lock")
	lock, e := os.OpenFile(lockPath, os.O_WRONLY|os.O_CREATE|os.O_EXCL, 0600)
	if e != nil {
		return fail("Another writer holds the SmartChatMsg lock. Retry after it finishes; a stale lock requires review.")
	}
	lockInfo, _ := lock.Stat()
	lock.Close()
	defer func() {
		info, e := os.Lstat(lockPath)
		if e == nil && os.SameFile(lockInfo, info) {
			os.Remove(lockPath)
		}
	}()
	staged, e := os.CreateTemp(filepath.Dir(path), ".GuildSync-SmartChatMsg-*")
	if e != nil {
		return fail("SmartChatMsg staging file could not be created.")
	}
	temp := staged.Name()
	defer os.Remove(temp)
	if before.Mode().Perm()&0222 == 0 {
		staged.Close()
		return fail("SmartChatMsg.lua is read-only; original file was retained.")
	}
	if e = staged.Chmod(before.Mode().Perm()); e != nil {
		staged.Close()
		return fail("Staging permissions could not be preserved.")
	}
	if _, e = staged.Write([]byte(output)); e != nil {
		staged.Close()
		return fail("SmartChatMsg staging write failed.")
	}
	if e = staged.Sync(); e != nil {
		staged.Close()
		return fail("SmartChatMsg staging flush failed.")
	}
	if e = staged.Close(); e != nil {
		return fail("SmartChatMsg staging close failed.")
	}
	r.mu.Lock()
	defer r.mu.Unlock()
	session, e := r.loadSession()
	if ctx.Err() != nil || e != nil || session.Token != token || !session.LoggedIn || !session.Allowed || r.generation != renewed.generation || !r.access.Enabled || !r.access.Available || !r.access.LocalEnabled || !r.access.ValidUntil.After(time.Now()) {
		return fail("Account session/capability changed before commit; update discarded.")
	}
	values, e := readSmartChatMsgSyncPreferences(r)
	if e != nil {
		return fail("Automatic-update preferences could not be confirmed.")
	}
	pref := values[renewed.UserID+":"+renewed.GuildID]
	if !pref.Enabled || pref.Account != account {
		return fail("Automatic-update preference/account changed; update discarded.")
	}
	if filepath.Clean(filepath.Join(getSavedVarsDir(), "SmartChatMsg.lua")) != filepath.Clean(path) || !scmCurrentMatches(path, before, original) {
		return fail("SmartChatMsg.lua changed while preparing the update. GuildSync will reread it.")
	}
	if esoStatusBlocksSavedVarsWrites(a.smartChatMsgESOStatus()) {
		return fail("ESO started or detection is uncertain; update remains queued.")
	}
	if e = scmBackup(path, original, before.Mode()); e != nil {
		return fail("SmartChatMsg backup could not be created; original file was not changed.")
	}
	if ctx.Err() != nil || !r.access.ValidUntil.After(time.Now()) || esoStatusBlocksSavedVarsWrites(a.smartChatMsgESOStatus()) || !scmCurrentMatches(path, before, original) {
		return fail("ESO, the account, or the file changed immediately before replacement; original retained.")
	}
	// Process/file checks can block; cancellation or lease expiry during them must win.
	if ctx.Err() != nil || !r.access.ValidUntil.After(time.Now()) {
		return fail("Update was cancelled or authorization expired during the final check.")
	}
	if e = os.Rename(temp, path); e != nil {
		return fail("SmartChatMsg atomic replacement failed; original file was retained.")
	}
	return true, nil
}
