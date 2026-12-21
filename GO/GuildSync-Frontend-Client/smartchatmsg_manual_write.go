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
	if e != nil || !info.Mode().IsRegular() || !os.SameFile(before, info) || info.Size() > smartChatMsgMaxBytes || info.Mode().Perm() != before.Mode().Perm() || info.Size() != before.Size() || !info.ModTime().Equal(before.ModTime()) {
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
		index := 0
		if list[index].name == filepath.Base(path) {
			index = 1
		}
		if e := os.Remove(filepath.Join(dir, list[index].name)); e != nil {
			return e
		}
		list = append(list[:index], list[index+1:]...)
	}
	good = true
	return nil
}

func scmVerifyInstalledBytes(data, expected []byte, account, guildID, revision string) error {
	if !bytes.Equal(data, expected) {
		return scmManualFail("conflict", "The staged or installed file changed during verification.")
	}
	root, e := parseSmartChatMsgLua(string(data))
	if e != nil {
		return fmt.Errorf("SmartChatMsg output did not parse successfully")
	}
	a := scmMap(scmAt(root, []string{"Default", account, "$AccountWide"}))
	if scmString(scmMap(scmMap(a["guildSyncPublications"])[guildID])["revision"]) != revision {
		return fmt.Errorf("SmartChatMsg output revision could not be verified")
	}
	return nil
}
func scmReadVerifiedFile(path string, identity os.FileInfo, expected []byte, account, guildID, revision string) error {
	info, e := os.Lstat(path)
	if e != nil || !info.Mode().IsRegular() || !os.SameFile(identity, info) {
		return scmManualFail("conflict", "The file identity changed during verification.")
	}
	file, e := os.Open(path)
	if e != nil {
		return e
	}
	defer file.Close()
	actual, e := file.Stat()
	if e != nil || !os.SameFile(info, actual) {
		return scmManualFail("conflict", "The file identity changed while opening it.")
	}
	data, e := scmReadSnapshot(file)
	if e != nil {
		return e
	}
	return scmVerifyInstalledBytes(data, expected, account, guildID, revision)
}
func (a *App) commitSmartChatMsgManual(ctx context.Context, access SmartChatMsgAccess, p *scmManualPlan) (bool, error) {
	fail := func(state, message string) (bool, error) { return false, scmManualFail(state, message) }
	if ctx.Err() != nil {
		return fail("conflict", "Manual apply was cancelled.")
	}
	if esoStatusBlocksSavedVarsWrites(a.smartChatMsgESOStatus()) {
		return fail("blocked", "ESO is running or detection is unknown. Nothing was queued or written.")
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
	if filepath.Clean(path) != filepath.Clean(p.path) {
		return fail("conflict", "The selected file/folder changed after review.")
	}
	output, changed, e := mergeSmartChatMsgCatalog(string(original), p.account, p.catalog)
	if e != nil {
		return fail("conflict", e.Error())
	}
	expected := []byte(output)
	if e = scmVerifyInstalledBytes(expected, expected, p.account, p.guildID, p.catalog.Revision); e != nil {
		return false, e
	}
	renewed := a.GetSmartChatMsgAccess()
	if ctx.Err() != nil || !scmAccessMatchesPlan(renewed, p) {
		return fail("conflict", "Account, guild or integration changed before committing.")
	}
	r.mu.Lock()
	defer r.mu.Unlock()
	session, e := r.loadSession()
	valid := func() bool {
		return ctx.Err() == nil && p.expires.After(time.Now()) && r.generation == renewed.generation && r.access.ValidUntil.After(time.Now()) && scmAccessMatchesPlan(r.access, p)
	}
	if e != nil || session.Token != p.token || !session.LoggedIn || !session.Allowed || !valid() {
		return fail("conflict", "Session, plan or file authorization changed before committing.")
	}
	if filepath.Clean(filepath.Join(getSavedVarsDir(), "SmartChatMsg.lua")) != filepath.Clean(path) || !scmCurrentMatches(path, before, original) {
		return fail("conflict", "The actual file changed during preparation. Retry Apply to reread and recompute the merge.")
	}
	if esoStatusBlocksSavedVarsWrites(a.smartChatMsgESOStatus()) || !valid() {
		return fail("blocked", "ESO started, detection is unknown or Apply was cancelled.")
	}
	if !changed {
		return false, nil
	}
	lockPath := filepath.Join(filepath.Dir(path), ".GuildSync-SmartChatMsg.lock")
	lock, e := os.OpenFile(lockPath, os.O_WRONLY|os.O_CREATE|os.O_EXCL, 0600)
	if e != nil {
		return fail("conflict", "Another writer holds the SmartChatMsg lock; retry after it finishes.")
	}
	lockInfo, e := lock.Stat()
	lock.Close()
	if e != nil {
		return fail("error", "The SmartChatMsg write lock could not be verified.")
	}
	defer func() {
		info, e := os.Lstat(lockPath)
		if e == nil && os.SameFile(lockInfo, info) {
			os.Remove(lockPath)
		}
	}()
	if before.Mode().Perm()&0222 == 0 {
		return fail("blocked", "SmartChatMsg.lua is read-only; the original was retained.")
	}
	staged, e := os.CreateTemp(filepath.Dir(path), ".GuildSync-SmartChatMsg-*")
	if e != nil {
		return fail("error", "The staging file could not be created.")
	}
	temp := staged.Name()
	defer os.Remove(temp)
	if e = staged.Chmod(before.Mode().Perm()); e != nil {
		staged.Close()
		return fail("error", "File permissions could not be preserved.")
	}
	if _, e = staged.Write(expected); e != nil {
		staged.Close()
		return fail("error", "Staging write failed; the original was retained.")
	}
	if e = staged.Sync(); e != nil {
		staged.Close()
		return fail("error", "Staging flush failed; the original was retained.")
	}
	stagedInfo, e := staged.Stat()
	if e != nil {
		staged.Close()
		return fail("error", "Staging identity could not be verified.")
	}
	if e = staged.Close(); e != nil {
		return fail("error", "Staging close failed; the original was retained.")
	}
	if e = scmReadVerifiedFile(temp, stagedInfo, expected, p.account, p.guildID, p.catalog.Revision); e != nil {
		return false, e
	}
	if !scmCurrentMatches(path, before, original) || !valid() {
		return fail("conflict", "The file or authorization changed during preparation. Retry Apply to recompute.")
	}
	if esoStatusBlocksSavedVarsWrites(a.smartChatMsgESOStatus()) || !valid() {
		return fail("blocked", "ESO started, detection is unknown or Apply was cancelled.")
	}
	if e = scmBackup(path, original, before.Mode()); e != nil {
		return fail("error", "The original could not be backed up. Nothing was replaced.")
	}
	if esoStatusBlocksSavedVarsWrites(a.smartChatMsgESOStatus()) {
		return fail("blocked", "ESO started or detection became unknown immediately before commit. The update remains unapplied.")
	}
	if !scmCurrentMatches(path, before, original) {
		return fail("conflict", "The actual file changed immediately before commit. The original was retained.")
	}
	if e = scmReadVerifiedFile(temp, stagedInfo, expected, p.account, p.guildID, p.catalog.Revision); e != nil {
		return false, e
	}
	if !valid() {
		return fail("conflict", "Apply was cancelled or authorization expired during the final checks.")
	}
	if e = os.Rename(temp, path); e != nil {
		return fail("error", "Atomic replacement failed; the original file was retained.")
	}
	if e = scmReadVerifiedFile(path, stagedInfo, expected, p.account, p.guildID, p.catalog.Revision); e != nil {
		return fail("unconfirmed", "Replacement completed but read-back verification failed or an external edit followed. Installed revision was not confirmed; inspect the file/backup before retrying.")
	}
	// The marker and merged definitions were one verified replacement. Do not
	// report an installed revision until both staged and installed bytes validate.
	return true, nil
}
