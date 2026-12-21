package main

import (
	"context"
	"errors"
	"sync"
	"time"
)

type SmartChatMsgSyncStatus struct {
	Enabled         bool      `json:"enabled"`
	State           string    `json:"state"`
	Message         string    `json:"message"`
	Account         string    `json:"account"`
	GuildID         string    `json:"guildId"`
	Revision        string    `json:"revision"`
	PendingRevision string    `json:"pendingRevision"`
	IntervalSeconds int       `json:"intervalSeconds"`
	Attempts        int       `json:"attempts"`
	LastSuccess     time.Time `json:"lastSuccess"`
}
type scmSyncAuthorizationError struct{}

func (scmSyncAuthorizationError) Error() string { return "subscription authorization lost" }

type scmRevisionInfo struct {
	GuildID        string `json:"guildId"`
	Revision       string `json:"revision"`
	Exists         bool   `json:"exists"`
	AccountContext string `json:"accountContext"`
}
type smartChatMsgSyncWorker struct {
	ctx           context.Context
	cancel        context.CancelFunc
	trigger       chan struct{}
	record        smartChatMsgSyncPreference // owned only by the worker goroutine
	guildID       string
	nextCheck     time.Time
	waitingForESO bool
	now           func() time.Time
	valid         func() bool
	eso           func() ESORunningStatus
	revision      func(context.Context) (scmRevisionInfo, error)
	persist       func(smartChatMsgSyncPreference) error
	install       func(context.Context, string) SmartChatMsgApplyResult
	mu            sync.Mutex
	status        SmartChatMsgSyncStatus
}

func (w *smartChatMsgSyncWorker) snapshot() SmartChatMsgSyncStatus {
	w.mu.Lock()
	defer w.mu.Unlock()
	return w.status
}
func (w *smartChatMsgSyncWorker) set(state, message string) {
	w.mu.Lock()
	defer w.mu.Unlock()
	w.status = SmartChatMsgSyncStatus{Enabled: w.record.Enabled, State: state, Message: message, Account: w.record.Account, GuildID: w.guildID, Revision: w.record.InstalledRevision, PendingRevision: w.record.PendingRevision, IntervalSeconds: scmSyncInterval(w.record.IntervalSeconds), Attempts: w.record.Attempts, LastSuccess: w.record.LastSuccess}
}
func (w *smartChatMsgSyncWorker) save() bool {
	if w.ctx.Err() != nil {
		return false
	}
	if w.persist(w.record) != nil {
		w.record.NeedsReview = true
		w.record.ReviewMessage = "Needs review — pending state could not be saved. Check available storage before resuming."
		w.set("needs_review", "Needs review — pending state could not be saved. Check available storage before resuming.")
		return false
	}
	return true
}
func (w *smartChatMsgSyncWorker) review(message string) {
	w.record.NeedsReview = true
	if len(message) > 2048 {
		message = "Needs review — the local update could not be applied safely."
	}
	w.record.ReviewMessage = message
	w.save()
	w.set("needs_review", message)
}
func (w *smartChatMsgSyncWorker) failed() {
	if w.ctx.Err() != nil {
		return
	}
	w.record.Attempts++
	if w.record.Attempts >= 5 {
		w.record.Attempts = 5
		w.review("Needs review — automatic retries reached their limit. Check availability, then explicitly resume.")
		return
	}
	w.record.NextRetryAt = w.now().Add(time.Duration(15*(1<<(w.record.Attempts-1))) * time.Second).UTC()
	if w.save() {
		state := "update_available"
		if w.record.PendingRevision == "" {
			state = "checking"
		}
		w.set(state, "The last check or apply failed. A bounded retry is pending.")
	}
}
func (w *smartChatMsgSyncWorker) cycle(force bool) {
	if w.ctx.Err() != nil {
		return
	}
	if !w.valid() {
		w.set("stopped", "Automatic updates stopped — account, integration, file access or folder changed.")
		w.cancel()
		return
	}
	if w.record.NeedsReview {
		message := w.record.ReviewMessage
		if message == "" {
			message = "Needs review — automatic updates are paused until you review the issue and explicitly resume."
		}
		w.set("needs_review", message)
		return
	}
	now := w.now()
	if now.Before(w.record.NextRetryAt) {
		return
	} // Check Now cannot bypass retry backoff.
	pending := w.record.PendingRevision != ""
	if !force && now.Before(w.nextCheck) {
		if !pending {
			return
		}
		if esoStatusBlocksSavedVarsWrites(w.eso()) {
			w.waitingForESO = true
			w.set("waiting_for_eso", "Waiting for ESO to close — unknown detection also keeps this update pending.")
			return
		}
		if !w.waitingForESO {
			return
		}
	}
	w.waitingForESO = false
	info, e := w.revision(w.ctx)
	if w.ctx.Err() != nil {
		return
	}
	if e != nil {
		var auth scmSyncAuthorizationError
		if errors.As(e, &auth) {
			w.set("stopped", "Automatic updates stopped — authorization or integration is no longer available.")
			w.cancel()
			return
		}
		w.failed()
		return
	}
	if !scmRevision(info.Revision) || w.guildID != "" && info.GuildID != w.guildID {
		w.review("Needs review — invalid published revision or guild.")
		return
	}
	w.nextCheck = now.Add(time.Duration(scmSyncInterval(w.record.IntervalSeconds)) * time.Second)
	if !info.Exists {
		if w.record.InstalledRevision != "" || pending {
			w.review("Needs review — the previously published catalog is no longer available.")
		} else {
			w.record.Attempts = 0
			w.record.NextRetryAt = time.Time{}
			if w.save() {
				w.set("up_to_date", "Up to date — no published catalog exists yet.")
			}
		}
		return
	}
	if w.record.InstalledRevision != "" && scmRevisionLess(info.Revision, w.record.InstalledRevision) {
		w.review("Needs review — the server revision is older than the installed revision.")
		return
	}
	if info.Revision == w.record.InstalledRevision {
		w.record.PendingRevision = ""
		w.record.Attempts = 0
		w.record.NextRetryAt = time.Time{}
		if w.save() {
			w.set("up_to_date", "Up to date")
		}
		return
	}
	w.record.PendingRevision = info.Revision
	if !w.save() {
		return
	}
	w.set("update_available", "Update available")
	if esoStatusBlocksSavedVarsWrites(w.eso()) {
		w.waitingForESO = true
		w.set("waiting_for_eso", "Waiting for ESO to close — unknown detection also keeps this update pending.")
		return
	}
	if w.ctx.Err() != nil || !w.valid() {
		w.cancel()
		return
	}
	w.set("applying", "Applying")
	result := w.install(w.ctx, w.record.Account)
	if w.ctx.Err() != nil {
		return
	}
	if result.OK {
		if result.InstalledRevision != info.Revision {
			w.review("Needs review — publication changed during preparation. Check the latest update manually.")
			return
		}
		w.record.InstalledRevision = result.InstalledRevision
		w.record.PendingRevision = ""
		w.record.Attempts = 0
		w.record.NextRetryAt = time.Time{}
		w.record.LastSuccess = w.now().UTC()
		if w.save() {
			w.set("up_to_date", "Up to date")
		}
		return
	}
	switch result.State {
	case "busy":
		w.set("update_available", "Update available — finish or cancel the manual review first.")
	case "conflict", "unconfirmed":
		w.review("Needs review — " + result.Message)
	case "blocked":
		if esoStatusBlocksSavedVarsWrites(w.eso()) {
			w.set("waiting_for_eso", "Waiting for ESO to close — update remains pending.")
		} else {
			w.failed()
		}
	default:
		w.failed()
	}
}
func (w *smartChatMsgSyncWorker) run() {
	w.cycle(true)
	ticker := time.NewTicker(5 * time.Second)
	defer ticker.Stop()
	for {
		select {
		case <-w.ctx.Done():
			return
		case <-ticker.C:
			w.cycle(false)
		case <-w.trigger:
			w.cycle(true)
		}
	}
}
