package main

import (
	"context"
	"path/filepath"
	"time"
)

// Both entry points use the same prepare, reread, backup, final safety checks,
// atomic commit and verification. There is no automatic publisher or file watcher.
func (a *App) installSmartChatMsgAutomatically(ctx context.Context, account string) SmartChatMsgApplyResult {
	return a.installSmartChatMsgAutomaticallyFor(ctx, account, a.GetSmartChatMsgAccess(), "", "")
}
func (a *App) installSmartChatMsgAutomaticallyFor(ctx context.Context, account string, scope SmartChatMsgAccess, path, revision string) SmartChatMsgApplyResult {
	plan := a.prepareSmartChatMsgUpdate(ctx, account, "automatic")
	if !plan.OK {
		return SmartChatMsgApplyResult{State: plan.State, Message: plan.Message}
	}
	defer a.CancelSmartChatMsgMergePlan(plan.PlanID)
	r := a.smartChatMsgRuntime()
	r.manualMu.Lock()
	p := r.manualPlan
	valid := p != nil && p.id == plan.PlanID && scmAccessMatchesPlan(scope, p) && (path == "" || filepath.Clean(path) == filepath.Clean(p.path)) && (revision == "" || revision == p.catalog.Revision)
	r.manualMu.Unlock()
	if !valid {
		return scmManualResult(scmManualFail("conflict", "The publication, account, guild or folder changed. Review the latest update manually."))
	}
	return a.applySmartChatMsgUpdate(ctx, plan.PlanID, "automatic")
}
func (a *App) StopSmartChatMsgSync() bool { a.stopSmartChatMsgSync(); return true }
func (a *App) stopSmartChatMsgSync() uint64 {
	r := a.smartChatMsgRuntime()
	r.syncMu.Lock()
	r.syncGeneration++
	generation := r.syncGeneration
	worker := r.syncWorker
	r.syncWorker = nil
	r.syncOwner = ""
	r.syncStatus = SmartChatMsgSyncStatus{State: "stopped", Message: "Automatic updates are stopped."}
	if worker != nil {
		worker.cancel()
	}
	r.syncMu.Unlock()
	a.cancelSmartChatMsgOperation("automatic")
	return generation
}
func (a *App) GetSmartChatMsgSyncStatus() SmartChatMsgSyncStatus {
	r := a.smartChatMsgRuntime()
	session, e := r.loadSession()
	r.syncMu.Lock()
	defer r.syncMu.Unlock()
	if e != nil || !session.LoggedIn || !session.Allowed || session.Token == "" || session.Token != r.syncOwner {
		return SmartChatMsgSyncStatus{State: "stopped", Message: "Connect with your own approved account to check automatic updates."}
	}
	if r.syncWorker != nil {
		return r.syncWorker.snapshot()
	}
	return r.syncStatus
}
func (a *App) StartSmartChatMsgSync() SmartChatMsgSyncStatus {
	return a.startSmartChatMsgSync(a.stopSmartChatMsgSync())
}
func (a *App) startSmartChatMsgSync(generation uint64) SmartChatMsgSyncStatus {
	r := a.smartChatMsgRuntime()
	access := a.GetSmartChatMsgAccess()
	session, e := r.loadSession()
	if e != nil || !access.Enabled || !access.Available || !access.LocalEnabled || access.AccountContext == "" || session.Token != access.sessionToken {
		return a.GetSmartChatMsgSyncStatus()
	}
	values, e := readSmartChatMsgSyncPreferences(r)
	if e != nil {
		return SmartChatMsgSyncStatus{State: "needs_review", Message: "Needs review — automatic-update state could not be read."}
	}
	record := values[access.UserID+":"+access.GuildID]
	record.IntervalSeconds = scmSyncInterval(record.IntervalSeconds)
	r.syncMu.Lock()
	defer r.syncMu.Unlock()
	if generation != r.syncGeneration {
		return SmartChatMsgSyncStatus{State: "stopped", Message: "Automatic-update startup was cancelled."}
	}
	current, e := r.loadSession()
	if e != nil || current.Token != session.Token {
		return SmartChatMsgSyncStatus{State: "stopped", Message: "Account changed during startup."}
	}
	r.syncOwner = session.Token
	r.syncScope = access
	r.syncStatus = SmartChatMsgSyncStatus{State: "disabled", Message: "Automatic updates are off.", Account: record.Account, GuildID: access.GuildID, IntervalSeconds: record.IntervalSeconds}
	if !record.Enabled {
		return r.syncStatus
	}
	// Earlier subscriptions have no pinned path: require explicit re-enabling,
	// rather than silently applying to a newly selected SavedVariables folder.
	if record.Account == "" || record.FilePath == "" || filepath.Clean(record.FilePath) != filepath.Clean(filepath.Join(getSavedVarsDir(), "SmartChatMsg.lua")) {
		r.syncStatus.State = "needs_review"
		r.syncStatus.Enabled = true
		r.syncStatus.Message = "Needs review — select the account and enable the subscription again to confirm this folder."
		return r.syncStatus
	}
	ctx, cancel := context.WithCancel(context.Background())
	worker := &smartChatMsgSyncWorker{ctx: ctx, cancel: cancel, trigger: make(chan struct{}, 1), record: record, guildID: access.GuildID, now: time.Now, eso: a.smartChatMsgESOStatus}
	worker.valid = func() bool {
		current, e := r.loadSession()
		if e != nil || !current.LoggedIn || !current.Allowed || current.Token != session.Token || !current.ExpiresAt.IsZero() && !current.ExpiresAt.After(time.Now()) {
			return false
		}
		if filepath.Clean(filepath.Join(getSavedVarsDir(), "SmartChatMsg.lua")) != filepath.Clean(record.FilePath) {
			return false
		}
		path, e := r.preferencesPath()
		if e != nil {
			return false
		}
		prefs, e := readSmartChatMsgPreferences(path)
		return e == nil && prefs[access.UserID+":"+access.GuildID]
	}
	worker.revision = func(ctx context.Context) (scmRevisionInfo, error) { return a.fetchSmartChatMsgRevision(ctx, access) }
	worker.persist = func(value smartChatMsgSyncPreference) error {
		r.syncMu.Lock()
		defer r.syncMu.Unlock()
		if r.syncGeneration != generation || ctx.Err() != nil {
			return context.Canceled
		}
		return writeSmartChatMsgSyncPreference(r, access, value)
	}
	worker.install = func(ctx context.Context, account string) SmartChatMsgApplyResult {
		return a.installSmartChatMsgAutomaticallyFor(ctx, account, access, record.FilePath, worker.record.PendingRevision)
	}
	worker.set("checking", "Checking for published updates…")
	r.syncWorker = worker
	go worker.run()
	return worker.snapshot()
}
func (a *App) SetSmartChatMsgAutomaticUpdates(enabled bool, account string) SmartChatMsgSyncStatus {
	return a.ConfigureSmartChatMsgAutomaticUpdates(enabled, account, 60)
}
func (a *App) ConfigureSmartChatMsgAutomaticUpdates(enabled bool, account string, intervalSeconds int) SmartChatMsgSyncStatus {
	r := a.smartChatMsgRuntime()
	r.syncMu.Lock()
	scope, owner := r.syncScope, r.syncOwner
	r.syncMu.Unlock()
	generation := a.stopSmartChatMsgSync()
	fail := func(message string) SmartChatMsgSyncStatus {
		return SmartChatMsgSyncStatus{State: "needs_review", Message: message}
	}
	session, e := r.loadSession()
	if !enabled && e == nil && owner != "" && session.Token == owner && smartChatMsgID.MatchString(scope.UserID) && smartChatMsgID.MatchString(scope.GuildID) {
		r.syncMu.Lock()
		defer r.syncMu.Unlock()
		if generation != r.syncGeneration {
			return fail("Subscription change was cancelled.")
		}
		values, e := readSmartChatMsgSyncPreferences(r)
		if e != nil {
			return fail("Updates stopped, but the subscription state could not be read.")
		}
		value := values[scope.UserID+":"+scope.GuildID]
		value.Enabled = false
		if e = writeSmartChatMsgSyncPreference(r, scope, value); e != nil {
			return fail("Updates stopped, but the disabled subscription could not be saved.")
		}
		r.syncOwner = owner
		r.syncScope = scope
		r.syncStatus = SmartChatMsgSyncStatus{State: "disabled", Message: "Automatic updates are off.", Account: value.Account, GuildID: scope.GuildID, IntervalSeconds: scmSyncInterval(value.IntervalSeconds)}
		return r.syncStatus
	}
	if !enabled {
		return fail("Updates stopped. Reconnect with the subscription owner to save the disabled preference.")
	}
	r.manualMu.Lock()
	busy := r.manualBusy || r.manualPlan != nil
	r.manualMu.Unlock()
	if busy {
		return fail("Finish or cancel the manual review before enabling automatic updates.")
	}
	preview := a.PreviewSmartChatMsg(account)
	if !preview.OK {
		return fail("Preview local data and explicitly select the ESO account before enabling updates.")
	}
	access := a.GetSmartChatMsgAccess()
	if !access.Enabled || !access.Available || !access.LocalEnabled || access.AccountContext == "" {
		return fail("Integration and file access could not be confirmed.")
	}
	file, _, path, e := a.openSmartChatMsgPreviewFile(access)
	if e != nil {
		return fail("The selected file could not be opened.")
	}
	data, e := scmReadSnapshot(file)
	file.Close()
	if e != nil {
		return fail("The selected file could not be read.")
	}
	root, e := parseSmartChatMsgLua(string(data))
	if e != nil {
		return fail("Local data needs review.")
	}
	accountData := scmMap(scmAt(root, []string{"Default", preview.Account, "$AccountWide"}))
	if accountData == nil {
		return fail("The ESO account could not be confirmed.")
	}
	installed := scmString(scmMap(scmMap(accountData["guildSyncPublications"])[access.GuildID])["revision"])
	if installed != "" && !scmRevision(installed) {
		return fail("Installed revision needs review.")
	}
	value := smartChatMsgSyncPreference{Enabled: true, Account: preview.Account, FilePath: path, IntervalSeconds: scmSyncInterval(intervalSeconds), InstalledRevision: installed}
	r.syncMu.Lock()
	if generation != r.syncGeneration {
		r.syncMu.Unlock()
		return fail("Subscription change was cancelled.")
	}
	current, e := r.loadSession()
	if e != nil || current.Token != access.sessionToken {
		r.syncMu.Unlock()
		return fail("Account changed before saving the subscription.")
	}
	e = writeSmartChatMsgSyncPreference(r, access, value)
	r.syncMu.Unlock()
	if e != nil {
		return fail("The subscription could not be saved.")
	}
	return a.startSmartChatMsgSync(generation)
}
func (a *App) CheckSmartChatMsgUpdates() SmartChatMsgSyncStatus {
	r := a.smartChatMsgRuntime()
	r.syncMu.Lock()
	if r.syncWorker != nil {
		select {
		case r.syncWorker.trigger <- struct{}{}:
		default:
		}
	}
	r.syncMu.Unlock()
	return a.GetSmartChatMsgSyncStatus()
}
func (a *App) ResumeSmartChatMsgUpdates() SmartChatMsgSyncStatus {
	status := a.GetSmartChatMsgSyncStatus()
	if !status.Enabled || status.Account == "" {
		return status
	}
	return a.ConfigureSmartChatMsgAutomaticUpdates(true, status.Account, status.IntervalSeconds)
}
