package main

import (
	"encoding/json"
	"fmt"
	"reflect"
	"regexp"
	"strconv"
	"strings"
)

type SmartChatMsgCatalog struct {
	GuildID   string                `json:"guildId"`
	GuildName string                `json:"guildName"`
	Revision  string                `json:"revision"`
	Commands  []SmartChatMsgCommand `json:"commands"`
}

var scmDefinitionID = regexp.MustCompile(`^[A-Za-z0-9._:-]{1,128}$`)
var scmReservedNames = map[string]bool{"scm": true, "scmdebug": true, "on": true, "off": true, "schedule": true, "status": true, "retry": true, "resetcooldowns": true, "send": true}
var scmCommandName = regexp.MustCompile(`^[A-Za-z0-9]{1,25}$`)

func scmRevision(value string) bool {
	return regexp.MustCompile(`^(0|[1-9][0-9]{0,19})$`).MatchString(value) && (len(value) < 20 || value <= "18446744073709551615")
}
func scmRevisionLess(a, b string) bool {
	if len(a) != len(b) {
		return len(a) < len(b)
	}
	return a < b
}
func scmClone(value any) any {
	if m, ok := value.(map[string]any); ok {
		copy := map[string]any{}
		for k, v := range m {
			copy[k] = scmClone(v)
		}
		return copy
	}
	return value
}
func scmEnsure(parent map[string]any, key string) (map[string]any, error) {
	if value, exists := parent[key]; exists {
		m := scmMap(value)
		if m == nil {
			return nil, fmt.Errorf("unsupported %s table", key)
		}
		return m, nil
	}
	m := map[string]any{}
	parent[key] = m
	return m, nil
}
func scmGuildKey(table map[string]any, name string) (string, error) {
	key := ""
	for k := range table {
		if strings.EqualFold(strings.TrimSpace(k), strings.TrimSpace(name)) {
			if key != "" {
				return "", fmt.Errorf("ambiguous guild settings")
			}
			key = k
		}
	}
	if key == "" {
		key = strings.ToLower(strings.TrimSpace(name))
	}
	return key, nil
}
func scmAppend(table map[string]any, value any) error {
	max := 0
	for key := range table {
		if n, e := strconv.Atoi(key); e == nil && n > max {
			max = n
		}
	}
	if max > 1000000 {
		return fmt.Errorf("unsupported sparse index")
	}
	table[strconv.Itoa(max+1)] = value
	return nil
}
func scmIndex(table map[string]any) (map[string]string, error) {
	out := map[string]string{}
	for key, v := range table {
		m := scmMap(v)
		id := scmString(m["id"])
		if m == nil || !scmDefinitionID.MatchString(id) || out[id] != "" {
			return nil, fmt.Errorf("missing/duplicate definition ID")
		}
		out[id] = key
	}
	return out, nil
}
func scmReplaceShared(target, source map[string]any, keys string) {
	for _, key := range strings.Fields(keys) {
		delete(target, key)
		if value, ok := source[key]; ok && value != nil {
			target[key] = scmClone(value)
		}
	}
}
func scmMessageInGuild(m map[string]any, name, slot, gid string) bool {
	return scmID(m["guildId"]) == gid || strings.EqualFold(strings.TrimSpace(scmString(m["guildName"])), strings.TrimSpace(name)) || strings.TrimSpace(scmString(m["guildName"])) == "" && scmID(m["guildIndex"]) == slot
}
func scmMergeSchedule(old, incoming map[string]any, managed, remembered, priorMessages, incomingMessages map[string]any) (map[string]any, map[string]any, error) {
	result := scmMap(scmClone(old))
	if result == nil {
		result = scmNewLocalNode(scmMap(remembered["schedule"]))
	}
	scmReplaceShared(result, incoming, scmSchedule)
	variants := scmMap(result["messageVariants"])
	if variants == nil {
		variants = map[string]any{}
	}
	for id, value := range scmMap(old["messageVariants"]) {
		if priorMessages[id] != true && incomingMessages[id] != true {
			variants[id] = scmClone(value)
		}
	}
	if len(variants) > 0 {
		result["messageVariants"] = variants
	}
	localRows := scmMap(old["reminders"])
	index, e := scmIndex(localRows)
	if e != nil {
		return nil, nil, e
	}
	rows := map[string]any{}
	nextManaged := map[string]any{}
	incomingRows := scmMap(incoming["reminders"])
	for _, key := range scmKeys(incomingRows) {
		row := scmMap(incomingRows[key])
		id := scmStableID(row["id"])
		if id == "" || nextManaged[id] != nil {
			return nil, nil, fmt.Errorf("invalid published reminder ID")
		}
		nextManaged[id] = true
		local := scmMap(scmClone(localRows[index[id]]))
		if local == nil {
			local = scmNewLocalNode(scmMap(scmMap(remembered["reminders"])[id]))
		}
		scmReplaceShared(local, row, "id label start finish once onceUntilFinish lateMinutes intervalMinutes timeSensitive allowAfterEventEnd messageIds availability")
		if e := scmAppend(rows, local); e != nil {
			return nil, nil, e
		}
	}
	for _, key := range scmKeys(localRows) {
		row := scmMap(localRows[key])
		id := scmString(row["id"])
		if nextManaged[id] == nil && managed[id] != true {
			if e := scmAppend(rows, scmClone(row)); e != nil {
				return nil, nil, e
			}
		}
	}
	result["reminders"] = rows
	return result, nextManaged, nil
}
func mergeSmartChatMsgCatalog(source, account string, catalog SmartChatMsgCatalog) (string, bool, error) {
	if !smartChatMsgID.MatchString(catalog.GuildID) || !scmRevision(catalog.Revision) || len(catalog.Commands) > 500 {
		return "", false, fmt.Errorf("invalid published catalog")
	}
	preview, e := parseSmartChatMsgPreview(source, account, catalog.GuildID)
	if e != nil {
		return "", false, e
	}
	if !preview.OK {
		return "", false, fmt.Errorf("select an explicit ESO account before enabling updates")
	}
	account = preview.Account
	doc, e := parseSmartChatMsgDocument(source)
	if e != nil {
		return "", false, e
	}
	a := scmMap(scmClone(scmAt(doc.Root, []string{"Default", account, "$AccountWide"})))
	name := preview.GuildName
	slot := ""
	for _, v := range scmMap(a["guildRoster"]) {
		r := scmMap(v)
		if scmID(r["guildId"]) == catalog.GuildID {
			slot = scmID(r["guildIndex"])
		}
	}
	commands, e := scmEnsure(a, "commands")
	if e != nil {
		return "", false, e
	}
	messages, e := scmEnsure(a, "messages")
	if e != nil {
		return "", false, e
	}
	settings, e := scmEnsure(a, "commandGuildSettings")
	if e != nil {
		return "", false, e
	}
	channels, e := scmEnsure(a, "chatChannels")
	if e != nil {
		return "", false, e
	}
	markers, e := scmEnsure(a, "guildSyncPublications")
	if e != nil {
		return "", false, e
	}
	prior := scmMap(markers[catalog.GuildID])
	oldRevision := scmString(prior["revision"])
	if oldRevision != "" && (!scmRevision(oldRevision) || scmRevisionLess(catalog.Revision, oldRevision)) {
		return "", false, fmt.Errorf("published revision is older than the last applied revision")
	}
	commandIndex, e := scmIndex(commands)
	if e != nil {
		return "", false, e
	}
	messageIndex, e := scmIndex(messages)
	if e != nil {
		return "", false, e
	}
	nextCommands, nextMessages := map[string]any{}, map[string]any{}
	incomingNames := map[string]bool{}
	priorCommands, priorMessages := scmMap(prior["commands"]), scmMap(prior["messages"])
	remembered := scmMap(scmClone(prior["localChoices"]))
	if remembered == nil {
		remembered = map[string]any{}
	}
	commandChoices, _ := scmEnsure(remembered, "commands")
	messageChoices, _ := scmEnsure(remembered, "messages")
	selected := map[string]bool{}
	for id := range priorCommands {
		selected[id] = true
	}
	for _, c := range catalog.Commands {
		selected[c.ID] = true
	}
	for id := range selected {
		if command := scmMap(commands[commandIndex[id]]); command != nil {
			choice := scmMap(commandChoices[id])
			if choice == nil {
				choice = map[string]any{}
			}
			choice["global"] = scmLocalFlags(command)
			groups := scmMap(settings[id])
			key, e := scmGuildKey(groups, name)
			if e != nil {
				return "", false, e
			}
			if local := scmMap(groups[key]); local != nil {
				choice["settings"] = scmLocalFlags(local)
				if schedule := scmMap(local["schedule"]); schedule != nil {
					choice["schedule"] = scmLocalFlags(schedule)
					rows := scmMap(choice["reminders"])
					if rows == nil {
						rows = map[string]any{}
					}
					for _, raw := range scmMap(schedule["reminders"]) {
						row := scmMap(raw)
						rows[scmString(row["id"])] = scmLocalFlags(row)
					}
					choice["reminders"] = rows
				}
			}
			commandChoices[id] = choice
		}
	}
	for id, key := range messageIndex {
		m := scmMap(messages[key])
		if scmMessageInGuild(m, name, slot, catalog.GuildID) {
			messageChoices[id] = scmLocalFlags(m)
		}
	}

	for _, incoming := range catalog.Commands {
		if !scmDefinitionID.MatchString(incoming.ID) || !scmCommandName.MatchString(incoming.Name) || scmReservedNames[strings.ToLower(incoming.Name)] || nextCommands[incoming.ID] != nil || incomingNames[strings.ToLower(incoming.Name)] {
			return "", false, fmt.Errorf("invalid or duplicate published command")
		}
		incomingNames[strings.ToLower(incoming.Name)] = true
		for id, key := range commandIndex {
			if id != incoming.ID && strings.EqualFold(scmString(scmMap(commands[key])["name"]), incoming.Name) {
				return "", false, fmt.Errorf("published slash name collides with another local command")
			}
		}
		command := scmMap(commands[commandIndex[incoming.ID]])
		groups, e := scmEnsure(settings, incoming.ID)
		if e != nil {
			return "", false, e
		}
		guildKey, e := scmGuildKey(groups, name)
		if e != nil {
			return "", false, e
		}
		s := scmMap(groups[guildKey])
		if s == nil {
			s = scmNewLocalNode(scmMap(scmMap(commandChoices[incoming.ID])["settings"]))
			groups[guildKey] = s
		}
		if command == nil {
			command = scmNewLocalNode(scmMap(scmMap(commandChoices[incoming.ID])["global"]))
			command["id"] = incoming.ID
			command["name"] = incoming.Name
			if e := scmAppend(commands, command); e != nil {
				return "", false, e
			}
		} else {
			otherGuild := false
			for group := range groups {
				if group != guildKey {
					otherGuild = true
				}
			}
			for _, raw := range messages {
				m := scmMap(raw)
				if scmString(m["commandId"]) == incoming.ID && !scmMessageInGuild(m, name, slot, catalog.GuildID) {
					otherGuild = true
				}
			}
			if otherGuild && (scmString(command["name"]) != incoming.Name || scmString(command["displayName"]) != incoming.DisplayName) {
				return "", false, fmt.Errorf("shared global command change would affect another guild")
			}
		}
		command["name"] = incoming.Name
		if incoming.DisplayName == "" {
			delete(command, "displayName")
		} else {
			command["displayName"] = incoming.DisplayName
		}
		scmReplaceShared(s, incoming.Settings, scmSettings)
		if incoming.RunAt == "" {
			delete(s, "runAt")
		} else {
			if incoming.RunAt != "ON_DEMAND" && incoming.RunAt != "STARTUP" && incoming.RunAt != "SCHEDULED" {
				return "", false, fmt.Errorf("invalid published command mode")
			}
			s["runAt"] = incoming.RunAt
		}
		channelGroups, e := scmEnsure(channels, incoming.ID)
		if e != nil {
			return "", false, e
		}
		channelKey, e := scmGuildKey(channelGroups, name)
		if e != nil {
			return "", false, e
		}
		if incoming.OutputChannel != "" {
			if incoming.OutputChannel != "Guild" && incoming.OutputChannel != "Officer" && incoming.OutputChannel != "Group" && incoming.OutputChannel != "Zone" {
				return "", false, fmt.Errorf("invalid published channel")
			}
			s["outputChannel"] = incoming.OutputChannel
			channelGroups[channelKey] = incoming.OutputChannel
		} else {
			delete(s, "outputChannel")
			delete(channelGroups, channelKey)
		}
		managedRows := map[string]any{}
		if incoming.Schedule != nil {
			incomingIDs := map[string]any{}
			for _, m := range incoming.Messages {
				incomingIDs[m.ID] = true
			}
			schedule, rows, e := scmMergeSchedule(scmMap(s["schedule"]), incoming.Schedule, scmMap(scmMap(priorCommands[incoming.ID])["reminders"]), scmMap(commandChoices[incoming.ID]), priorMessages, incomingIDs)
			if e != nil {
				return "", false, e
			}
			s["schedule"] = schedule
			managedRows = rows
		} else {
			if incoming.RunAt == "SCHEDULED" {
				return "", false, fmt.Errorf("scheduled publication has no schedule")
			}
			if old := scmMap(s["schedule"]); old != nil {
				for _, raw := range scmMap(old["reminders"]) {
					if scmMap(scmMap(priorCommands[incoming.ID])["reminders"])[scmString(scmMap(raw)["id"])] != true {
						return "", false, fmt.Errorf("private reminder conflicts with removal of the shared schedule")
					}
				}
				scmReplaceShared(old, nil, scmSchedule)
				delete(old, "reminders")
			}
		}
		nextCommands[incoming.ID] = map[string]any{"reminders": managedRows}
		for position, m := range incoming.Messages {
			if !scmDefinitionID.MatchString(m.ID) || nextMessages[m.ID] != nil || m.Text == "" {
				return "", false, fmt.Errorf("invalid/duplicate published message")
			}
			nextMessages[m.ID] = true
			local := scmMap(messages[messageIndex[m.ID]])
			if local != nil && (!scmMessageInGuild(local, name, slot, catalog.GuildID) || scmString(local["commandId"]) != incoming.ID) {
				return "", false, fmt.Errorf("published message ID collides with another command/guild")
			}
			order := m.DisplayOrder
			if order == nil {
				order = json.Number(strconv.Itoa(position + 1))
			}
			if local != nil && local["locked"] == true && (scmString(local["text"]) != m.Text || scmString(local["name"]) != m.Name || !reflect.DeepEqual(local["displayOrder"], order)) {
				return "", false, fmt.Errorf("locked local message conflicts with publication")
			}
			if local == nil {
				local = scmNewLocalNode(scmMap(messageChoices[m.ID]))
				local["id"] = m.ID
				if e := scmAppend(messages, local); e != nil {
					return "", false, e
				}
			}
			local["commandId"] = incoming.ID
			local["guildName"] = name
			local["guildIndex"] = json.Number(slot)
			local["text"] = m.Text
			local["displayOrder"] = order
			if m.Name == "" {
				delete(local, "name")
			} else {
				local["name"] = m.Name
			}
			if m.Variant == "" {
				delete(local, "variant")
			} else {
				local["variant"] = m.Variant
			}
			if len(nextMessages) > 10000 {
				return "", false, fmt.Errorf("too many published messages")
			}
		}
	}
	for id := range priorMessages {
		if nextMessages[id] != nil {
			continue
		}
		if key := messageIndex[id]; key != "" {
			m := scmMap(messages[key])
			if !scmMessageInGuild(m, name, slot, catalog.GuildID) {
				return "", false, fmt.Errorf("managed message moved to another guild")
			}
			if m["locked"] == true {
				return "", false, fmt.Errorf("locked managed message was removed from publication")
			}
			delete(messages, key)
		}
	}
	for id := range priorCommands {
		if nextCommands[id] != nil {
			continue
		}
		groups := scmMap(settings[id])
		key, e := scmGuildKey(groups, name)
		if e != nil {
			return "", false, e
		}

		local := scmMap(groups[key])
		managedPeriods := scmMap(scmMap(priorCommands[id])["reminders"])
		for _, raw := range scmMap(scmMap(local["schedule"])["reminders"]) {
			if managedPeriods[scmString(scmMap(raw)["id"])] != true {
				return "", false, fmt.Errorf("private reminder conflicts with removal of its published command")
			}
		}
		for _, raw := range messages {
			message := scmMap(raw)
			if scmString(message["commandId"]) == id && scmMessageInGuild(message, name, slot, catalog.GuildID) {
				return "", false, fmt.Errorf("private messages depend on a removed published command; review is required")
			}
		}
		delete(groups, key)
		channelGroups := scmMap(channels[id])
		key, e = scmGuildKey(channelGroups, name)
		if e != nil {
			return "", false, e
		}
		delete(channelGroups, key)
		hasMessages := false
		for _, v := range messages {
			if scmString(scmMap(v)["commandId"]) == id {
				hasMessages = true
			}
		}
		if len(groups) == 0 && !hasMessages {
			delete(commands, commandIndex[id])
		}
	}

	for _, raw := range commands {
		command := scmMap(raw)
		id := scmString(command["id"])
		if nextCommands[id] == nil {
			continue
		}
		choice := scmMap(commandChoices[id])
		if choice == nil {
			choice = map[string]any{}
		}
		choice["global"] = scmLocalFlags(command)
		groups := scmMap(settings[id])
		key, _ := scmGuildKey(groups, name)
		local := scmMap(groups[key])
		choice["settings"] = scmLocalFlags(local)
		if schedule := scmMap(local["schedule"]); schedule != nil {
			choice["schedule"] = scmLocalFlags(schedule)
			rows := scmMap(choice["reminders"])
			if rows == nil {
				rows = map[string]any{}
			}
			for _, raw := range scmMap(schedule["reminders"]) {
				row := scmMap(raw)
				rows[scmString(row["id"])] = scmLocalFlags(row)
			}
			choice["reminders"] = rows
		}
		commandChoices[id] = choice
	}
	for _, raw := range messages {
		m := scmMap(raw)
		id := scmString(m["id"])
		if nextMessages[id] != nil {
			messageChoices[id] = scmLocalFlags(m)
		}
	}

	// Index once so large catalogs cannot force a command-by-message cross product.
	validByCommand := map[string]map[string]bool{}
	for _, raw := range messages {
		m := scmMap(raw)
		if scmMessageInGuild(m, name, slot, catalog.GuildID) {
			id := scmString(m["commandId"])
			if validByCommand[id] == nil {
				validByCommand[id] = map[string]bool{}
			}
			validByCommand[id][scmString(m["id"])] = true
		}
	}
	for _, raw := range commands {
		command := scmMap(raw)
		id := scmString(command["id"])
		groups := scmMap(settings[id])
		key, e := scmGuildKey(groups, name)
		if e != nil {
			return "", false, e
		}
		local := scmMap(groups[key])
		valid := validByCommand[id]
		for _, rv := range scmMap(scmMap(local["schedule"])["reminders"]) {
			for _, mid := range scmMap(scmMap(rv)["messageIds"]) {
				if !valid[scmString(mid)] {
					return "", false, fmt.Errorf("local reminder refers to a removed shared message; review is required")
				}
			}
		}
	}

	markers[catalog.GuildID] = map[string]any{"revision": catalog.Revision, "commands": nextCommands, "messages": nextMessages, "localChoices": remembered}
	output, e := doc.patchAccount(account, a, []string{"commands", "messages", "commandGuildSettings", "chatChannels", "guildSyncPublications"})
	if e != nil {
		return "", false, e
	}
	checked, e := parseSmartChatMsgPreview(output, account, catalog.GuildID)
	if e != nil || !checked.OK {
		return "", false, fmt.Errorf("merged guild identity is invalid")
	}
	return output, output != source, nil
}

func scmLocalFlags(node map[string]any) map[string]any {
	return scmMap(scmClone(scmPick(node, "enabled paused scheduledSendingEnabled disabledMessageIds")))
}
func scmNewLocalNode(remembered map[string]any) map[string]any {
	if remembered != nil {
		return scmMap(scmClone(remembered))
	}
	return map[string]any{"enabled": true}
}
