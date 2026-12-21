package main

import (
	"encoding/json"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"sort"
	"strconv"
	"strings"
	"time"
)

type SmartChatMsgMessage struct {
	ID           string `json:"id"`
	Name         string `json:"name"`
	Text         string `json:"text"`
	DisplayOrder any    `json:"displayOrder,omitempty"`
	Variant      string `json:"variant,omitempty"`
}
type SmartChatMsgCommand struct {
	ID            string                `json:"id"`
	Name          string                `json:"name"`
	DisplayName   string                `json:"displayName"`
	OutputChannel string                `json:"outputChannel"`
	RunAt         string                `json:"runAt"`
	Settings      map[string]any        `json:"settings"`
	Schedule      map[string]any        `json:"schedule,omitempty"`
	Messages      []SmartChatMsgMessage `json:"messages"`
}
type SmartChatMsgChoice struct {
	DisabledMessageIDs      map[string]bool `json:"disabledMessageIds,omitempty"`
	Enabled                 *bool           `json:"enabled"`
	Paused                  *bool           `json:"paused"`
	CommandEnabled          *bool           `json:"commandEnabled,omitempty"`
	CommandPaused           *bool           `json:"commandPaused,omitempty"`
	ScheduledSendingEnabled *bool           `json:"scheduledSendingEnabled,omitempty"`
	Schedule                map[string]any  `json:"schedule,omitempty"`
}
type SmartChatMsgChoices struct {
	Commands map[string]SmartChatMsgChoice `json:"commands"`
	Messages map[string]SmartChatMsgChoice `json:"messages"`
}
type SmartChatMsgPreview struct {
	OK           bool                  `json:"ok"`
	Message      string                `json:"message"`
	Accounts     []string              `json:"accounts"`
	Account      string                `json:"account"`
	GuildID      string                `json:"guildId"`
	GuildName    string                `json:"guildName"`
	Commands     []SmartChatMsgCommand `json:"commands"`
	LocalChoices SmartChatMsgChoices   `json:"localChoices"`
}

func scmMap(v any) map[string]any { m, _ := v.(map[string]any); return m }
func scmString(v any) string      { s, _ := v.(string); return s }
func scmID(v any) string {
	switch x := v.(type) {
	case string:
		if smartChatMsgID.MatchString(x) {
			return x
		}
	case json.Number:
		if smartChatMsgID.MatchString(string(x)) {
			return string(x)
		}
	}
	return ""
}
func scmKeys(m map[string]any) []string {
	keys := make([]string, 0, len(m))
	for k := range m {
		keys = append(keys, k)
	}
	sort.Slice(keys, func(i, j int) bool {
		a, b := keys[i], keys[j]
		an, bn := smartChatMsgID.MatchString(a), smartChatMsgID.MatchString(b)
		if an != bn {
			return an
		}
		if an && len(a) != len(b) {
			return len(a) < len(b)
		}
		return a < b
	})
	return keys
}
func scmPick(m map[string]any, keys string) map[string]any {
	out := map[string]any{}
	for _, k := range strings.Fields(keys) {
		if v, ok := m[k]; ok {
			out[k] = v
		}
	}
	return out
}
func scmFlag(m map[string]any, key string) (*bool, error) {
	if v, ok := m[key]; ok {
		b, ok := v.(bool)
		if !ok {
			return nil, fmt.Errorf("invalid local %s flag", key)
		}
		return &b, nil
	}
	return nil, nil
}
func scmChoice(m map[string]any) (SmartChatMsgChoice, error) {
	var c SmartChatMsgChoice
	var e error
	c.Enabled, e = scmFlag(m, "enabled")
	if e != nil {
		return c, e
	}
	c.Paused, e = scmFlag(m, "paused")
	return c, e
}
func scmStableID(v any) string {
	s := scmString(v)
	if s == "" || strings.TrimSpace(s) != s || len(s) > 128 || strings.ContainsAny(s, "\x00\n\r\t") {
		return ""
	}
	return s
}

const scmSettings = "reminderMinutes reminderRetryMinutes autoPopulateCooldownMinutes autoPopulateOnZone openStatusPanelOnRun populateSound shareGuildOfficerCooldowns condensedDateTime"
const scmSchedule = "timelineVersion mode eventDate eventTime startDate startTime startFold timeZone recurrence recurrenceInterval monthlyWeek monthlyWeekday specialPattern regularEventLabel monthFinalEventLabel rotationWeeks rotationEvents rotationEvery occurrenceExceptions rotationFactions eventFold eventDurationMinutes dailyLimitShared sharedDailyLimit importantTimes messageVariants weekdays"

func parseSmartChatMsgPreview(source, account, guildID string) (SmartChatMsgPreview, error) {
	p := SmartChatMsgPreview{GuildID: guildID, Commands: []SmartChatMsgCommand{}, LocalChoices: SmartChatMsgChoices{Commands: map[string]SmartChatMsgChoice{}, Messages: map[string]SmartChatMsgChoice{}}}
	root, err := parseSmartChatMsgLua(source)
	if err != nil {
		return p, err
	}
	if !smartChatMsgID.MatchString(guildID) {
		return p, fmt.Errorf("bound ESO guild identity is unavailable")
	}
	accounts := scmMap(root["Default"])
	for _, name := range scmKeys(accounts) {
		if scmMap(scmMap(accounts[name])["$AccountWide"]) != nil {
			p.Accounts = append(p.Accounts, name)
		}
	}
	if len(p.Accounts) == 0 {
		return p, fmt.Errorf("no supported account-wide SmartChatMsg data was found")
	}
	if account == "" {
		if len(p.Accounts) != 1 {
			p.Message = "Select the ESO account to preview."
			return p, nil
		}
		account = p.Accounts[0]
	}
	a := scmMap(scmMap(accounts[account])["$AccountWide"])
	if a == nil {
		return p, fmt.Errorf("selected ESO account was not found")
	}
	p.Account = account
	roster := scmMap(a["guildRoster"])
	slot := ""
	matches := 0
	for _, key := range scmKeys(roster) {
		r := scmMap(roster[key])
		if scmID(r["guildId"]) == guildID {
			matches++
			slot = scmID(r["guildIndex"])
			p.GuildName = strings.TrimSpace(scmString(r["guildName"]))
		}
	}
	if matches != 1 || slot == "" || len(slot) != 1 || slot > "5" || p.GuildName == "" {
		return p, fmt.Errorf("saved guild roster has no unique numeric ESO guild binding; log into ESO with an updated SmartChatMsg add-on")
	}
	norm := func(s string) string { return strings.ToLower(strings.TrimSpace(s)) }
	for _, raw := range roster {
		r := scmMap(raw)
		if scmID(r["guildId"]) != guildID && (scmID(r["guildIndex"]) == slot || norm(scmString(r["guildName"])) == norm(p.GuildName)) {
			return p, fmt.Errorf("ambiguous guild roster")
		}
	}
	commands, messages, settings := scmMap(a["commands"]), scmMap(a["messages"]), scmMap(a["commandGuildSettings"])
	// Index once: preview cost stays linear rather than rescanning every message
	// for every command in a large SavedVariables file.
	messageGroups := map[string][]string{}
	for _, key := range scmKeys(messages) {
		id := scmString(scmMap(messages[key])["commandId"])
		messageGroups[id] = append(messageGroups[id], key)
	}
	seenCommands, seenMessages := map[string]bool{}, map[string]bool{}
	for _, key := range scmKeys(commands) {
		c := scmMap(commands[key])
		id := scmStableID(c["id"])
		if id == "" || seenCommands[id] {
			return p, fmt.Errorf("missing or duplicate command ID")
		}
		seenCommands[id] = true
		var s map[string]any
		count := 0
		for name, v := range scmMap(settings[id]) {
			if norm(name) == norm(p.GuildName) {
				count++
				s = scmMap(v)
			}
		}
		if count == 0 {
			continue
		}
		if count != 1 || s == nil {
			return p, fmt.Errorf("ambiguous command guild settings")
		}
		for _, field := range []string{"guildIndex", "lastUsedGuildIndex"} {
			if s[field] != nil && scmID(s[field]) != slot {
				return p, fmt.Errorf("command guild slot conflicts with saved roster")
			}
		}
		if s["guildId"] != nil && scmID(s["guildId"]) != guildID {
			return p, fmt.Errorf("command guild ID conflicts with saved roster")
		}
		out := SmartChatMsgCommand{ID: id, Name: scmString(c["name"]), DisplayName: scmString(c["displayName"]), OutputChannel: scmString(s["outputChannel"]), RunAt: scmString(s["runAt"]), Settings: scmPick(s, scmSettings), Messages: []SmartChatMsgMessage{}}
		channelCount := 0
		for guild, value := range scmMap(scmMap(a["chatChannels"])[id]) {
			if norm(guild) == norm(p.GuildName) {
				channelCount++
				out.OutputChannel = scmString(value)
			}
		}
		if channelCount > 1 {
			return p, fmt.Errorf("ambiguous command output channel")
		}
		if out.Name == "" {
			return p, fmt.Errorf("command has no name")
		}
		choice, e := scmChoice(s)
		if e != nil {
			return p, e
		}
		base, e := scmChoice(c)
		if e != nil {
			return p, e
		}
		choice.CommandEnabled = base.Enabled
		choice.CommandPaused = base.Paused
		if disabled := scmMap(s["disabledMessageIds"]); disabled != nil {
			choice.DisabledMessageIDs = map[string]bool{}
			for messageID, value := range disabled {
				if flag, ok := value.(bool); ok {
					choice.DisabledMessageIDs[messageID] = flag
				}
			}
		}
		choice.ScheduledSendingEnabled, e = scmFlag(s, "scheduledSendingEnabled")
		if e != nil {
			return p, e
		}
		if schedule := scmMap(s["schedule"]); schedule != nil {
			out.Schedule = scmPick(schedule, scmSchedule)
			choice.Schedule = scmPick(schedule, "enabled paused")
			reminders := map[string]any{}
			localReminders := map[string]any{}
			for k, v := range scmMap(schedule["reminders"]) {
				row := scmMap(v)
				if row == nil {
					return p, fmt.Errorf("invalid reminder")
				}
				reminders[k] = scmPick(row, "id label start finish once onceUntilFinish lateMinutes intervalMinutes timeSensitive allowAfterEventEnd messageIds availability")
				localReminders[k] = scmPick(row, "enabled paused")
			}
			out.Schedule["reminders"] = reminders
			choice.Schedule["reminders"] = localReminders
		}
		p.LocalChoices.Commands[id] = choice
		for _, mk := range messageGroups[id] {
			m := scmMap(messages[mk])
			if scmString(m["commandId"]) != id {
				continue
			}
			name := scmString(m["guildName"])
			mslot := scmID(m["guildIndex"])
			midGuild := scmID(m["guildId"])
			if m["guildIndex"] != nil && mslot == "" || m["guildId"] != nil && midGuild == "" {
				return p, fmt.Errorf("message has invalid guild identity")
			}
			target := norm(name) == norm(p.GuildName) || (mslot == slot) || midGuild == guildID
			if !target {
				continue
			}
			if name != "" && norm(name) != norm(p.GuildName) || mslot != "" && mslot != slot || m["guildId"] != nil && midGuild != guildID {
				return p, fmt.Errorf("message guild identity conflicts with saved roster")
			}
			mid := scmStableID(m["id"])
			if mid == "" || seenMessages[mid] {
				return p, fmt.Errorf("missing or duplicate message ID")
			}
			seenMessages[mid] = true
			text, ok := m["text"].(string)
			if !ok {
				return p, fmt.Errorf("message has no text")
			}
			mc, e := scmChoice(m)
			if e != nil {
				return p, e
			}
			p.LocalChoices.Messages[mid] = mc
			out.Messages = append(out.Messages, SmartChatMsgMessage{ID: mid, Name: scmString(m["name"]), Text: text, DisplayOrder: m["displayOrder"], Variant: scmString(m["variant"])})
		}
		sort.SliceStable(out.Messages, func(i, j int) bool {
			order := func(v any) int {
				n, ok := v.(json.Number)
				if !ok {
					return 1000001
				}
				i, e := strconv.Atoi(string(n))
				if e != nil || i < 1 || i > 1000000 {
					return 1000001
				}
				return i
			}
			return order(out.Messages[i].DisplayOrder) < order(out.Messages[j].DisplayOrder)
		})
		p.Commands = append(p.Commands, out)
		if len(p.Commands) > 500 || len(seenMessages) > 10000 {
			return p, fmt.Errorf("preview has too many definitions")
		}
	}
	p.OK = true
	p.Message = "Read-only local preview. Nothing has been published or changed."
	return p, nil
}

// No path argument: local access is always to the configured SmartChatMsg file.
func (a *App) PreviewSmartChatMsg(account string) SmartChatMsgPreview {
	access := a.GetSmartChatMsgAccess()
	deny := func(message string) SmartChatMsgPreview { return SmartChatMsgPreview{Message: message} }
	if !access.Enabled || !access.Available || !access.LocalEnabled {
		return deny("Enable and authorize SmartChatMsg file access before previewing.")
	}
	r := a.smartChatMsgRuntime()
	file, before, path, err := a.openSmartChatMsgPreviewFile(access)
	if err != nil {
		return deny(err.Error())
	}
	defer file.Close()
	data, err := io.ReadAll(io.LimitReader(file, smartChatMsgMaxBytes+1))
	if err != nil || len(data) > smartChatMsgMaxBytes {
		return deny("SmartChatMsg.lua could not be read within the preview limit.")
	}
	after, err := file.Stat()
	latest, pathErr := os.Lstat(path)
	if err != nil || pathErr != nil || !os.SameFile(before, latest) || !before.ModTime().Equal(after.ModTime()) || before.Size() != after.Size() || !after.ModTime().Equal(latest.ModTime()) || after.Size() != latest.Size() {
		return deny("SmartChatMsg.lua changed while reading; retry after ESO saves.")
	}
	p, err := parseSmartChatMsgPreview(string(data), account, access.GuildID)
	if err != nil {
		return deny(err.Error())
	}
	r.mu.Lock()
	defer r.mu.Unlock()
	if r.generation != access.generation || !r.access.Available || !r.access.LocalEnabled || !r.access.ValidUntil.After(time.Now()) {
		return deny("SmartChatMsg capability changed; preview discarded.")
	}
	return p
}

// Cancellation and opening serialize on the same mutex. Already-open reads may
// finish, but their replies are discarded after cancellation. No parsing is done
// while holding this lock.
func (a *App) openSmartChatMsgPreviewFile(access SmartChatMsgAccess) (*os.File, os.FileInfo, string, error) {
	r := a.smartChatMsgRuntime()
	r.mu.Lock()
	defer r.mu.Unlock()
	if r.generation != access.generation || !r.access.Enabled || !r.access.Available || !r.access.LocalEnabled || !r.access.ValidUntil.After(time.Now()) {
		return nil, nil, "", fmt.Errorf("SmartChatMsg capability changed; retry")
	}
	path := filepath.Join(getSavedVarsDir(), "SmartChatMsg.lua")
	info, err := os.Lstat(path)
	if err != nil || !info.Mode().IsRegular() || info.Size() > smartChatMsgMaxBytes {
		return nil, nil, "", fmt.Errorf("SmartChatMsg.lua is missing, not a regular file, or exceeds 8 MiB")
	}
	file, err := os.Open(path)
	if err != nil {
		return nil, nil, "", fmt.Errorf("SmartChatMsg.lua could not be opened")
	}
	before, err := file.Stat()
	if err != nil || !before.Mode().IsRegular() || !os.SameFile(info, before) {
		file.Close()
		return nil, nil, "", fmt.Errorf("SmartChatMsg.lua changed; retry")
	}
	return file, before, path, nil
}
