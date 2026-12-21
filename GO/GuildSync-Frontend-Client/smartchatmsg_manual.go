package main

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"path/filepath"
	"reflect"
	"runtime"
	"time"
)

type SmartChatMsgMergeChange struct {
	ID              string `json:"id"`
	Name            string `json:"name"`
	Action          string `json:"action"`
	AddedMessages   int    `json:"addedMessages"`
	ChangedMessages int    `json:"changedMessages"`
	RemovedMessages int    `json:"removedMessages"`
}
type SmartChatMsgMergePlan struct {
	State     string                    `json:"state"`
	OK        bool                      `json:"ok"`
	PlanID    string                    `json:"planId"`
	Message   string                    `json:"message"`
	Account   string                    `json:"account"`
	GuildID   string                    `json:"guildId"`
	Revision  string                    `json:"revision"`
	ExpiresAt time.Time                 `json:"expiresAt"`
	Changed   bool                      `json:"changed"`
	Changes   []SmartChatMsgMergeChange `json:"changes"`
}
type SmartChatMsgApplyResult struct {
	OK                bool   `json:"ok"`
	State             string `json:"state"`
	Message           string `json:"message"`
	InstalledRevision string `json:"installedRevision"`
	Changed           bool   `json:"changed"`
}
type scmManualPlan struct {
	id, account, userID, guildID, token, accountContext, path string
	owner                                                     string
	catalog                                                   SmartChatMsgCatalog
	expires                                                   time.Time
}
type scmManualError struct{ state, message string }

func (e scmManualError) Error() string          { return e.message }
func scmManualFail(state, message string) error { return scmManualError{state, message} }
func scmManualResult(err error) SmartChatMsgApplyResult {
	state := "error"
	if e, ok := err.(scmManualError); ok {
		state = e.state
	}
	return SmartChatMsgApplyResult{State: state, Message: err.Error()}
}
func (a *App) smartChatMsgESOStatus() ESORunningStatus {
	r := a.smartChatMsgRuntime()
	if r.esoStatus != nil {
		return r.esoStatus()
	}
	ctx, cancel := context.WithTimeout(context.Background(), 2*time.Second)
	defer cancel()
	return esoProcessStatus(runtime.GOOS, func(name string, args ...string) ([]byte, error) { return scmProcessCommand(ctx, name, args...) })
}
func (a *App) CancelSmartChatMsgManualApply() bool { return a.cancelSmartChatMsgOperation("manual") }
func (a *App) cancelSmartChatMsgOperation(owner string) bool {
	r := a.smartChatMsgRuntime()
	r.manualMu.Lock()
	if r.manualOwner != "" && r.manualOwner != owner {
		r.manualMu.Unlock()
		return false
	}
	r.manualOwner = ""
	r.manualGeneration++
	if r.manualCancel != nil {
		r.manualCancel()
	}
	r.manualCancel = nil
	r.manualPlan = nil
	r.manualBusy = false
	r.manualMu.Unlock()
	a.CancelSmartChatMsgAccess()
	return true
}
func (a *App) beginSmartChatMsgManual(parent context.Context, prepare bool, owner string) (context.Context, uint64, func(), error) {
	r := a.smartChatMsgRuntime()
	r.manualMu.Lock()
	if r.manualBusy || r.manualPlan != nil && r.manualPlan.owner != owner {
		r.manualMu.Unlock()
		return nil, 0, nil, scmManualFail("busy", "A SmartChatMsg operation or user review is already in progress.")
	}
	if prepare {
		r.manualGeneration++
		r.manualPlan = nil
	}
	generation := r.manualGeneration
	ctx, cancel := context.WithTimeout(parent, 45*time.Second)
	r.manualCancel = cancel
	r.manualBusy = true
	r.manualOwner = owner
	r.manualMu.Unlock()
	finish := func() {
		cancel()
		r.manualMu.Lock()
		if generation == r.manualGeneration {
			r.manualBusy = false
			r.manualCancel = nil
			if r.manualPlan == nil {
				r.manualOwner = ""
			}
		}
		r.manualMu.Unlock()
	}
	return ctx, generation, finish, nil
}
func scmAccessMatchesPlan(access SmartChatMsgAccess, p *scmManualPlan) bool {
	return access.Enabled && access.Available && access.LocalEnabled && access.UserID == p.userID && access.GuildID == p.guildID && access.sessionToken == p.token && access.AccountContext == p.accountContext
}
func (a *App) PrepareSmartChatMsgUpdate(account string) SmartChatMsgMergePlan {
	return a.prepareSmartChatMsgUpdate(context.Background(), account, "manual")
}
func (a *App) prepareSmartChatMsgUpdate(parent context.Context, account, owner string) SmartChatMsgMergePlan {
	fail := func(err error) SmartChatMsgMergePlan {
		return SmartChatMsgMergePlan{State: scmManualResult(err).State, Message: err.Error()}
	}
	ctx, generation, finish, e := a.beginSmartChatMsgManual(parent, true, owner)
	if e != nil {
		return fail(e)
	}
	defer finish()
	r := a.smartChatMsgRuntime()
	access := a.GetSmartChatMsgAccess()
	if ctx.Err() != nil || !access.Enabled || !access.Available || !access.LocalEnabled || access.AccountContext == "" {
		return fail(fmt.Errorf("Confirm integration and local file access using your own account before checking updates."))
	}
	catalog, e := a.fetchSmartChatMsgCatalog(ctx, access, access.sessionToken)
	if e != nil {
		return fail(fmt.Errorf("The published catalog could not be authorized or retrieved."))
	}
	if catalog.Revision == "0" && len(catalog.Commands) == 0 {
		return fail(fmt.Errorf("No published catalog exists yet; local data was not changed."))
	}
	// Fetching the catalog may outlive the earlier short lease. Reauthorize before reading.
	fresh := a.GetSmartChatMsgAccess()
	p := &scmManualPlan{owner: owner, account: account, userID: access.UserID, guildID: access.GuildID, token: access.sessionToken, accountContext: access.AccountContext, catalog: catalog, expires: time.Now().Add(10 * time.Minute)}
	if ctx.Err() != nil || !scmAccessMatchesPlan(fresh, p) {
		return fail(fmt.Errorf("Account or integration changed while checking the publication."))
	}
	file, _, path, e := a.openSmartChatMsgPreviewFile(fresh)
	if e != nil {
		return fail(scmManualFail("conflict", "The selected SavedVariables file cannot be read. Review its path and permissions."))
	}
	data, e := scmReadSnapshot(file)
	file.Close()
	if e != nil {
		return fail(e)
	}
	preview, e := parseSmartChatMsgPreview(string(data), account, catalog.GuildID)
	if e != nil {
		return fail(scmManualFail("conflict", e.Error()))
	}
	if !preview.OK {
		return fail(scmManualFail("conflict", "Preview local data and explicitly select the ESO account first."))
	}
	p.account = preview.Account
	p.path = path
	output, changed, e := mergeSmartChatMsgCatalog(string(data), p.account, catalog)
	if e != nil {
		return fail(scmManualFail("conflict", e.Error()))
	}
	after, e := parseSmartChatMsgPreview(output, p.account, catalog.GuildID)
	if e != nil {
		return fail(scmManualFail("conflict", e.Error()))
	}
	var id [16]byte
	if _, e = rand.Read(id[:]); e != nil {
		return fail(fmt.Errorf("A merge-plan identifier could not be created."))
	}
	p.id = hex.EncodeToString(id[:])
	r.manualMu.Lock()
	defer r.manualMu.Unlock()
	if ctx.Err() != nil || generation != r.manualGeneration {
		return fail(fmt.Errorf("Merge preparation was cancelled."))
	}
	r.manualPlan = p
	return SmartChatMsgMergePlan{OK: true, PlanID: p.id, Message: "Review this published update. Nothing has been written. Apply will reread and merge the actual local file.", Account: p.account, GuildID: p.guildID, Revision: catalog.Revision, ExpiresAt: p.expires, Changed: changed, Changes: scmMergeChanges(preview.Commands, after.Commands)}
}
func (a *App) ApplySmartChatMsgUpdate(planID string) SmartChatMsgApplyResult {
	return a.applySmartChatMsgUpdate(context.Background(), planID, "manual")
}
func (a *App) applySmartChatMsgUpdate(parent context.Context, planID, owner string) SmartChatMsgApplyResult {
	ctx, generation, finish, e := a.beginSmartChatMsgManual(parent, false, owner)
	if e != nil {
		return scmManualResult(e)
	}
	defer finish()
	r := a.smartChatMsgRuntime()
	r.manualMu.Lock()
	p := r.manualPlan
	r.manualMu.Unlock()
	if p == nil || p.owner != owner || p.id != planID || !p.expires.After(time.Now()) {
		return scmManualResult(scmManualFail("conflict", "Merge plan is missing or expired. Check the published update again."))
	}
	if esoStatusBlocksSavedVarsWrites(a.smartChatMsgESOStatus()) {
		return scmManualResult(scmManualFail("blocked", "Fully quit ESO before applying. Unknown detection also blocks writes; nothing was queued."))
	}
	access := a.GetSmartChatMsgAccess()
	if ctx.Err() != nil || !scmAccessMatchesPlan(access, p) || filepath.Clean(filepath.Join(getSavedVarsDir(), "SmartChatMsg.lua")) != filepath.Clean(p.path) {
		return scmManualResult(scmManualFail("conflict", "Account, guild, integration, file permission or selected folder changed. Prepare a new plan."))
	}
	catalog, e := a.fetchSmartChatMsgCatalog(ctx, access, p.token)
	if e != nil {
		return scmManualResult(scmManualFail("blocked", "The publication could not be rechecked. No file was changed."))
	}
	before, _ := json.Marshal(p.catalog)
	latest, _ := json.Marshal(catalog)
	if !reflect.DeepEqual(before, latest) {
		return scmManualResult(scmManualFail("conflict", "The published catalog changed after review. Check and review the new update before applying."))
	}
	renewed := a.GetSmartChatMsgAccess()
	if ctx.Err() != nil || !scmAccessMatchesPlan(renewed, p) {
		return scmManualResult(scmManualFail("conflict", "Authorization changed before applying; prepare a new plan."))
	}
	changed, e := a.commitSmartChatMsgManual(ctx, renewed, p)
	if e != nil {
		return scmManualResult(e)
	}
	r.manualMu.Lock()
	defer r.manualMu.Unlock()
	if generation == r.manualGeneration {
		r.manualPlan = nil
	}
	return SmartChatMsgApplyResult{OK: true, State: "applied", Message: "Published update verified and installed. Local choices were preserved.", InstalledRevision: p.catalog.Revision, Changed: changed}
}
func scmMergeChanges(before, after []SmartChatMsgCommand) []SmartChatMsgMergeChange {
	old := map[string]SmartChatMsgCommand{}
	next := map[string]bool{}
	for _, c := range before {
		old[c.ID] = c
	}
	changes := []SmartChatMsgMergeChange{}
	for _, c := range after {
		next[c.ID] = true
		prior, exists := old[c.ID]
		if exists && reflect.DeepEqual(c, prior) {
			continue
		}
		action := "update"
		if !exists {
			action = "add"
		}
		row := SmartChatMsgMergeChange{ID: c.ID, Name: c.Name, Action: action}
		om := map[string]SmartChatMsgMessage{}
		nm := map[string]bool{}
		for _, m := range prior.Messages {
			om[m.ID] = m
		}
		for _, m := range c.Messages {
			nm[m.ID] = true
			previous, ok := om[m.ID]
			if !ok {
				row.AddedMessages++
			} else if !reflect.DeepEqual(previous, m) {
				row.ChangedMessages++
			}
		}
		for id := range om {
			if !nm[id] {
				row.RemovedMessages++
			}
		}
		changes = append(changes, row)
	}
	for _, c := range before {
		if !next[c.ID] {
			changes = append(changes, SmartChatMsgMergeChange{ID: c.ID, Name: c.Name, Action: "remove", RemovedMessages: len(c.Messages)})
		}
	}
	return changes
}

func (a *App) CancelSmartChatMsgMergePlan(planID string) bool {
	r := a.smartChatMsgRuntime()
	r.manualMu.Lock()
	if r.manualPlan == nil || r.manualPlan.id != planID {
		r.manualMu.Unlock()
		return false
	}
	r.manualGeneration++
	if r.manualCancel != nil {
		r.manualCancel()
	}
	r.manualCancel = nil
	r.manualPlan = nil
	r.manualBusy = false
	r.manualMu.Unlock()
	a.CancelSmartChatMsgAccess()
	return true
}
