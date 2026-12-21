package main

import (
	"encoding/json"
	"strings"
	"testing"
)

func scmTestCatalog() SmartChatMsgCatalog {
	return SmartChatMsgCatalog{GuildID: "9007199254740993", GuildName: "Alpha", Revision: "1", Commands: []SmartChatMsgCommand{{ID: "c1", Name: "hello", RunAt: "ON_DEMAND", OutputChannel: "Guild", Settings: map[string]any{"reminderMinutes": json.Number("30")}, Messages: []SmartChatMsgMessage{{ID: "m1", Text: "Updated"}, {ID: "m-new", Text: "New"}}}, {ID: "c-new", Name: "new", RunAt: "ON_DEMAND", Messages: []SmartChatMsgMessage{{ID: "m-new-command", Text: "Brand new"}}}}}
}
func TestSmartChatMsgMergePreservesLocalAndEnablesNew(t *testing.T) {
	source := strings.Replace(scmFixture, `["lastUsedAt"]=999`, `["lastUsedAt"]=999,["disabledMessageIds"]={["m1"]=true}`, 1)
	output, changed, err := mergeSmartChatMsgCatalog(source, "@one", scmTestCatalog())
	if err != nil {
		t.Fatal(err)
	}
	if !changed {
		t.Fatal("new publication not applied")
	}
	root, err := parseSmartChatMsgLua(output)
	if err != nil {
		t.Fatal(err)
	}
	a := scmMap(scmMap(scmMap(root["Default"])["@one"])["$AccountWide"])
	s := scmMap(scmMap(scmMap(a["commandGuildSettings"])["c1"])["alpha"])
	if s["enabled"] != false || scmMap(s["disabledMessageIds"])["m1"] != true || s["lastUsedAt"] != json.Number("999") {
		t.Fatal("local choices or runtime data lost")
	}
	messages := scmMap(a["messages"])
	found := map[string]map[string]any{}
	for _, v := range messages {
		m := scmMap(v)
		found[scmString(m["id"])] = m
	}
	if found["m1"]["enabled"] != false || found["m1"]["text"] != "Updated" || found["m-new"]["enabled"] != true || found["other"]["text"] != "private" {
		t.Fatalf("message merge incorrect: %#v", found)
	}
	again, changed, err := mergeSmartChatMsgCatalog(output, "@one", scmTestCatalog())
	if err != nil || changed || again != output {
		t.Fatal("repeated revision is not a no-op", err)
	}
}
func TestSmartChatMsgMergeKeyTypesAndOtherAccounts(t *testing.T) {
	source := strings.Replace(scmFixture, `["Default"] = {`, `["Default"] = { ["@two"]={["$AccountWide"]={["private"]={["1"]="string key",[2]="numeric key"}}},`, 1)
	output, _, err := mergeSmartChatMsgCatalog(source, "@one", scmTestCatalog())
	if err != nil {
		t.Fatal(err)
	}
	if !strings.Contains(output, `["@two"]={["$AccountWide"]={["private"]={["1"]="string key",[2]="numeric key"}}}`) {
		t.Fatal("other account bytes changed")
	}
}

func scmEditAccount(t *testing.T, source string, edit func(map[string]any)) string {
	t.Helper()
	doc, e := parseSmartChatMsgDocument(source)
	if e != nil {
		t.Fatal(e)
	}
	a := scmMap(scmClone(scmAt(doc.Root, []string{"Default", "@one", "$AccountWide"})))
	edit(a)
	out, e := doc.patchAccount("@one", a, []string{"commands", "messages", "commandGuildSettings", "chatChannels", "guildSyncPublications", "privateLatest"})
	if e != nil {
		t.Fatal(e)
	}
	return out
}
func TestSmartChatMsgRemovalDoesNotDeletePrivateReminders(t *testing.T) {
	c := scmTestCatalog()
	c.Commands[0].RunAt = "SCHEDULED"
	c.Commands[0].Schedule = map[string]any{"timelineVersion": json.Number("1"), "mode": "EVENT", "reminders": map[string]any{"1": map[string]any{"id": "r1", "messageIds": map[string]any{"1": "m1"}}}}
	source, _, e := mergeSmartChatMsgCatalog(scmFixture, "@one", c)
	if e != nil {
		t.Fatal(e)
	}
	source = scmEditAccount(t, source, func(a map[string]any) {
		s := scmMap(scmMap(scmMap(a["commandGuildSettings"])["c1"])["alpha"])
		rows := scmMap(scmMap(s["schedule"])["reminders"])
		rows["9"] = map[string]any{"id": "private-period", "enabled": false}
	})
	c.Revision = "2"
	c.Commands = c.Commands[1:]
	if _, _, e := mergeSmartChatMsgCatalog(source, "@one", c); e == nil {
		t.Fatal("whole-command removal deleted private reminder")
	}
}
func TestSmartChatMsgRemovalAndReintroductionRetainsDisabledChoice(t *testing.T) {
	c := scmTestCatalog()
	first, _, e := mergeSmartChatMsgCatalog(scmFixture, "@one", c)
	if e != nil {
		t.Fatal(e)
	}
	c.Revision = "2"
	c.Commands[0].Messages = c.Commands[0].Messages[1:]
	second, _, e := mergeSmartChatMsgCatalog(first, "@one", c)
	if e != nil {
		t.Fatal(e)
	}
	p, e := parseSmartChatMsgPreview(second, "@one", c.GuildID)
	if e != nil {
		t.Fatal(e)
	}
	for _, cmd := range p.Commands {
		for _, m := range cmd.Messages {
			if m.ID == "m1" {
				t.Fatal("removed managed message remains")
			}
		}
	}
	c = scmTestCatalog()
	c.Revision = "3"
	third, _, e := mergeSmartChatMsgCatalog(second, "@one", c)
	if e != nil {
		t.Fatal(e)
	}
	p, e = parseSmartChatMsgPreview(third, "@one", c.GuildID)
	if e != nil || p.LocalChoices.Messages["m1"].Enabled == nil || *p.LocalChoices.Messages["m1"].Enabled {
		t.Fatal("reintroduced stable ID lost explicit disabled choice", e)
	}
}

func TestSmartChatMsgWriterRetainsExistingQuotedSequenceKeys(t *testing.T) {
	source := strings.Replace(scmFixture, "[8]=", "[\"8\"]=", 1)
	source = strings.Replace(source, "[9]=", "[\"9\"]=", 1)
	output, _, e := mergeSmartChatMsgCatalog(source, "@one", scmTestCatalog())
	if e != nil {
		t.Fatal(e)
	}
	doc, e := parseSmartChatMsgDocument(output)
	if e != nil {
		t.Fatal(e)
	}
	commands := doc.KeyTypes[scmPath([]string{"Default", "@one", "$AccountWide", "commands"})]
	messages := doc.KeyTypes[scmPath([]string{"Default", "@one", "$AccountWide", "messages"})]
	if commands["8"] || messages["9"] {
		t.Fatal("existing quoted sequence key changed into a numeric key")
	}
	if !commands["9"] {
		t.Fatal("new sequence row was not numeric")
	}
}

func TestSmartChatMsgSchedulePreservesFlagsByReminderIDAndRuntime(t *testing.T) {
	c := scmTestCatalog()
	c.Commands[0].RunAt = "SCHEDULED"
	c.Commands[0].Schedule = map[string]any{"timelineVersion": json.Number("1"), "mode": "EVENT", "reminders": map[string]any{"1": map[string]any{"id": "r1", "messageIds": map[string]any{"1": "m1"}}, "2": map[string]any{"id": "r2", "messageIds": map[string]any{"1": "m-new"}}}}
	source, _, e := mergeSmartChatMsgCatalog(scmFixture, "@one", c)
	if e != nil {
		t.Fatal(e)
	}
	source = scmEditAccount(t, source, func(a map[string]any) {
		s := scmMap(scmMap(scmMap(a["commandGuildSettings"])["c1"])["alpha"])
		schedule := scmMap(s["schedule"])
		schedule["enabled"] = false
		schedule["completedOccurrences"] = map[string]any{"keep": true}
		r := scmMap(scmMap(schedule["reminders"])["1"])
		r["enabled"] = false
		r["paused"] = true
		r["lastUsedAt"] = json.Number("55")
	})
	rows := scmMap(c.Commands[0].Schedule["reminders"])
	rows["1"], rows["2"] = rows["2"], rows["1"]
	c.Revision = "2"
	output, _, e := mergeSmartChatMsgCatalog(source, "@one", c)
	if e != nil {
		t.Fatal(e)
	}
	root, _ := parseSmartChatMsgLua(output)
	a := scmMap(scmAt(root, []string{"Default", "@one", "$AccountWide"}))
	s := scmMap(scmMap(scmMap(a["commandGuildSettings"])["c1"])["alpha"])
	schedule := scmMap(s["schedule"])
	if schedule["enabled"] != false || scmMap(schedule["completedOccurrences"])["keep"] != true {
		t.Fatal("schedule local state lost")
	}
	for _, raw := range scmMap(schedule["reminders"]) {
		r := scmMap(raw)
		if r["id"] == "r1" && (r["enabled"] != false || r["paused"] != true || r["lastUsedAt"] != json.Number("55")) {
			t.Fatal("reminder choices were matched by position instead of ID")
		}
	}
}
func TestSmartChatMsgWriterEscapesAndRevisionGuard(t *testing.T) {
	c := scmTestCatalog()
	text := string([]byte{34, 92, 10, 0}) + string(rune(233)) + string(rune(0x1f600))
	c.Commands[0].Messages[0].Text = text
	out, _, e := mergeSmartChatMsgCatalog(string([]byte{239, 187, 191})+scmFixture, "@one", c)
	if e != nil {
		t.Fatal(e)
	}
	if !strings.HasPrefix(out, string([]byte{239, 187, 191})) {
		t.Fatal("BOM lost")
	}
	p, e := parseSmartChatMsgPreview(out, "@one", c.GuildID)
	if e != nil || p.Commands[0].Messages[0].Text != text {
		t.Fatal("Lua string bytes did not roundtrip", e)
	}
	c.Revision = "0"
	if _, _, e = mergeSmartChatMsgCatalog(out, "@one", c); e == nil {
		t.Fatal("revision rollback accepted")
	}
}
