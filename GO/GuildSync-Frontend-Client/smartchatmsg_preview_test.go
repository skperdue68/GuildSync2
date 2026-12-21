package main

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

const scmFixture = `SmartChatMsgSavedVars = {
 ["Default"] = { ["@one"] = { ["$AccountWide"] = {
 ["guildRoster"] = {[4]={["guildId"]=9007199254740993,["guildIndex"]=4,["guildName"]="Alpha"},[2]={["guildId"]=202,["guildIndex"]=2,["guildName"]="Beta"}},
 ["commands"] = {[8]={["id"]="c1",["name"]="hello",["enabled"]=false}},
 ["commandGuildSettings"] = {["c1"]={["alpha"]={["enabled"]=false,["scheduledSendingEnabled"]=false,["runAt"]="ON_DEMAND",["lastUsedAt"]=999}}},
 ["messages"] = {[9]={["id"]="m1",["commandId"]="c1",["guildName"]="Alpha",["guildIndex"]=4,["text"]="Hi \195\169",["enabled"]=false},[2]={["id"]="other",["commandId"]="c1",["guildName"]="Beta",["guildIndex"]=2,["text"]="private"}},
 ["useCount"]=123
 }}}}`

func TestSmartChatMsgPreviewScopesAndSeparatesChoices(t *testing.T) {
	p, err := parseSmartChatMsgPreview(scmFixture, "@one", "9007199254740993")
	if err != nil {
		t.Fatal(err)
	}
	if p.GuildID != "9007199254740993" || len(p.Commands) != 1 || len(p.Commands[0].Messages) != 1 || p.Commands[0].Messages[0].Text != "Hi é" {
		t.Fatalf("bad scope/precision/bytes: %#v", p)
	}
	c := p.LocalChoices.Commands["c1"]
	if c.Enabled == nil || *c.Enabled || c.ScheduledSendingEnabled == nil || *c.ScheduledSendingEnabled {
		t.Fatal("explicit disabled lost")
	}
	if p.LocalChoices.Messages["m1"].Enabled == nil || *p.LocalChoices.Messages["m1"].Enabled {
		t.Fatal("message disabled lost")
	}
	if _, ok := p.Commands[0].Settings["lastUsedAt"]; ok {
		t.Fatal("runtime data leaked")
	}
}
func TestSmartChatMsgPreviewRejectsUntrustedOrAmbiguousData(t *testing.T) {
	for _, source := range []string{scmFixture + `; print("oops")`, strings.Replace(scmFixture, `["useCount"]=123`, `["useCount"]=123,["useCount"]=456`, 1), strings.Replace(scmFixture, `["guildIndex"]=4,["text"]`, `["guildIndex"]=2,["text"]`, 1), strings.Replace(scmFixture, `["guildId"]=9007199254740993`, `["guildId"]="missing"`, 1)} {
		if _, err := parseSmartChatMsgPreview(source, "@one", "9007199254740993"); err == nil {
			t.Fatal("unsafe source accepted")
		}
	}
	if _, err := parseSmartChatMsgPreview(scmFixture, "@one", "2020"); err == nil {
		t.Fatal("wrong guild accepted")
	}
	if _, err := parseSmartChatMsgPreview(`SmartChatMsgSavedVars=`+strings.Repeat(`{["x"]=`, 70)+`{}`+strings.Repeat(`}`, 70), "@one", "202"); err == nil {
		t.Fatal("excess depth accepted")
	}
}

func TestSmartChatMsgPreviewNativeOptInAndReadonly(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		json.NewEncoder(w).Encode(map[string]any{"ok": true, "capability": SmartChatMsgAccess{Enabled: true, Available: true, UserID: "123", GuildID: "9007199254740993", ValidUntil: time.Now().Add(10 * time.Second)}})
	}))
	defer server.Close()
	a := &App{}
	runtime := a.smartChatMsgRuntime()
	runtime.loadSession = func() (GuildSyncSession, error) {
		return GuildSyncSession{LoggedIn: true, Allowed: true, Token: "session", AuthServerURL: server.URL}, nil
	}
	prefs := filepath.Join(t.TempDir(), "prefs.json")
	runtime.preferencesPath = func() (string, error) { return prefs, nil }
	dir := t.TempDir()
	savedVarsDirMu.Lock()
	old := savedVarsDirValue
	savedVarsDirValue = dir
	savedVarsDirMu.Unlock()
	defer func() { savedVarsDirMu.Lock(); savedVarsDirValue = old; savedVarsDirMu.Unlock() }()
	path := filepath.Join(dir, "SmartChatMsg.lua")
	if e := os.WriteFile(path, []byte(scmFixture), 0600); e != nil {
		t.Fatal(e)
	}
	if p := a.PreviewSmartChatMsg("@one"); p.OK {
		t.Fatal("unconsented preview granted")
	}
	a.SetSmartChatMsgFileAccessEnabled(true)
	if p := a.PreviewSmartChatMsg("@one"); !p.OK || p.GuildID != "9007199254740993" {
		t.Fatalf("confirmed preview failed: %#v", p)
	}
	bytes, e := os.ReadFile(path)
	if e != nil || string(bytes) != scmFixture {
		t.Fatal("preview changed SavedVariables")
	}
	a.SetSmartChatMsgFileAccessEnabled(false)
	if p := a.PreviewSmartChatMsg("@one"); p.OK {
		t.Fatal("disabled local choice ignored")
	}
}
func TestSmartChatMsgPreviewSelectsAccountAndPreservesUnspecified(t *testing.T) {
	source := strings.Replace(scmFixture, `["Default"] = {`, `["Default"] = { ["@two"] = {["$AccountWide"]={}},`, 1)
	p, e := parseSmartChatMsgPreview(source, "", "9007199254740993")
	if e != nil || p.OK || len(p.Accounts) != 2 {
		t.Fatal("multiple accounts must be selected")
	}
	source = strings.ReplaceAll(scmFixture, `["enabled"]=false,`, ``)
	p, e = parseSmartChatMsgPreview(source, "@one", "9007199254740993")
	if e != nil || p.LocalChoices.Commands["c1"].Enabled != nil {
		t.Fatal("unspecified flag became enabled")
	}
}

func TestSmartChatMsgPreviewCancellationPreventsFileOpen(t *testing.T) {
	a := &App{}
	r := a.smartChatMsgRuntime()
	r.access = SmartChatMsgAccess{Enabled: true, Available: true, LocalEnabled: true, ValidUntil: time.Now().Add(time.Minute)}
	access := r.access
	a.CancelSmartChatMsgAccess()
	file, _, _, err := a.openSmartChatMsgPreviewFile(access)
	if file != nil || err == nil || !strings.Contains(err.Error(), "capability changed") {
		t.Fatal("cancelled access reached filesystem preflight")
	}
}
func TestSmartChatMsgPreviewLuaLimitsAndSparseKeys(t *testing.T) {
	for _, source := range []string{`SmartChatMsgSavedVars={[1]=1,[1.0]=2}`, `SmartChatMsgSavedVars={x="\999"}`, `SmartChatMsgSavedVars={x=function()end}`, `SmartChatMsgSavedVars={x=1`, strings.Repeat(" ", smartChatMsgMaxBytes+1)} {
		if _, err := parseSmartChatMsgLua(source); err == nil {
			t.Fatal("malformed/oversized input accepted")
		}
	}
	p, err := parseSmartChatMsgLua(`SmartChatMsgSavedVars = { -- retained sparse keys
 [2]="two",[9]="nine",["value"]="quoted \"text\"\n"}`)
	if err != nil || p["2"] != "two" || p["9"] != "nine" || p["value"] != "quoted \"text\"\n" {
		t.Fatalf("sparse/escape parsing failed: %#v %v", p, err)
	}
}
