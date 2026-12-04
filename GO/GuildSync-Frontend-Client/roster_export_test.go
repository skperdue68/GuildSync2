package main

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func writeRosterSavedVarsFile(t *testing.T, text string) string {
	t.Helper()

	path := filepath.Join(t.TempDir(), "GuildSyncRoster.lua")
	if err := os.WriteFile(path, []byte(text), 0o644); err != nil {
		t.Fatalf("could not write test file: %v", err)
	}

	return path
}

func rosterBackupCount(t *testing.T, path string) int {
	t.Helper()

	entries, err := os.ReadDir(filepath.Join(filepath.Dir(path), "GuildSyncBackups", "GuildSyncRoster"))
	if err != nil {
		if os.IsNotExist(err) {
			return 0
		}
		t.Fatalf("could not read backup directory: %v", err)
	}

	return len(entries)
}

const rosterSavedVarsWithEvents = `GuildSyncRoster =
{
    ["Default"] =
    {
        ["@evainefaye"] =
        {
            ["$AccountWide"] =
            {
                ["guildId"] = "800102925049397258",
                ["guildName"] = "Alphabet Mafia",
                ["guildList"] =
                {
                    ["listTimestamp"] = nil,
                    ["guildListMembers"] =
                    {
                    },
                },
                ["rosterEvents"] =
                {
                    ["guild_800102925049397258_event_41"] =
                    {
                        ["eventId"] = 41,
                        ["eventType"] = "joined",
                        ["targetDisplayName"] = "@Someone",
                        ["timestampS"] = 1795636900,
                    },
                    ["guild_800102925049397258_event_42"] =
                    {
                        ["eventId"] = 42,
                        ["eventType"] = "left",
                        ["targetDisplayName"] = "@SomeoneElse",
                        ["timestampS"] = 1795636949,
                    },
                },
            },
        },
    },
}
`

func TestCommitGuildSyncRosterDataLeavesAnUnmatchedFileUntouched(t *testing.T) {
	// The add-on once wrote these tables under different key names; nothing the
	// cleanup looks for is here, so the file must not be rewritten.
	text := `GuildSyncRoster =
{
    ["Default"] =
    {
        ["@evainefaye"] =
        {
            ["$AccountWide"] =
            {
                ["guildId"] = "800102925049397258",
                ["pendingEvents"] =
                {
                    ["one"] = { ["eventType"] = "joined" },
                },
            },
        },
    },
}
`
	path := writeRosterSavedVarsFile(t, text)

	result := (&App{}).CommitGuildSyncRosterData(path, "GuildSyncRoster.lua")

	if result.OK {
		t.Fatal("a cleanup that cleared nothing must not report success")
	}
	if !strings.Contains(result.Message, "neither the guildList nor the rosterEvents section was found") {
		t.Fatalf("unexpected message: %q", result.Message)
	}
	if !strings.Contains(result.Message, "left unchanged") {
		t.Fatalf("the message should say the file was left alone: %q", result.Message)
	}
	if result.Data != nil {
		t.Fatal("a cleanup that wrote nothing should not report a backup path")
	}

	after, err := os.ReadFile(path)
	if err != nil {
		t.Fatalf("could not read the file back: %v", err)
	}
	if string(after) != text {
		t.Fatal("the file was rewritten even though no section was cleared")
	}
	if backups := rosterBackupCount(t, path); backups != 0 {
		t.Fatalf("expected no backup for an untouched file, found %d", backups)
	}
}

func TestCommitGuildSyncRosterDataClearsBothSections(t *testing.T) {
	path := writeRosterSavedVarsFile(t, rosterSavedVarsWithEvents)

	result := (&App{}).CommitGuildSyncRosterData(path, "GuildSyncRoster.lua")

	if !result.OK {
		t.Fatalf("cleanup failed: %s", result.Message)
	}
	if !strings.Contains(result.Message, "Cleared guildList and rosterEvents") {
		t.Fatalf("unexpected message: %q", result.Message)
	}
	if result.Data["backup_path"] == nil || result.Data["backup_path"] == "" {
		t.Fatal("a rewritten file should report its backup path")
	}
	if backups := rosterBackupCount(t, path); backups != 1 {
		t.Fatalf("expected exactly one backup, found %d", backups)
	}

	after, err := os.ReadFile(path)
	if err != nil {
		t.Fatalf("could not read the file back: %v", err)
	}
	cleaned := string(after)
	if strings.Contains(cleaned, "event_41") || strings.Contains(cleaned, "event_42") {
		t.Fatal("roster events survived the cleanup")
	}
	if !strings.Contains(cleaned, `["rosterEvents"]`) || !strings.Contains(cleaned, `["guildList"]`) {
		t.Fatal("the cleanup should keep both empty sections in place")
	}
	if !strings.Contains(cleaned, `["guildId"] = "800102925049397258"`) {
		t.Fatal("unrelated SavedVariables values were removed")
	}
}

func TestCommitGuildSyncRosterDataSkipsAFileThatIsAlreadyClear(t *testing.T) {
	text := `GuildSyncRoster =
{
    ["Default"] =
    {
        ["@evainefaye"] =
        {
            ["$AccountWide"] =
            {
                ["guildList"] =
                {
                    ["listTimestamp"] = nil,
                    ["guildListMembers"] =
                    {
                    },
                },
                ["rosterEvents"] =
                {
                },
            },
        },
    },
}
`
	path := writeRosterSavedVarsFile(t, text)

	result := (&App{}).CommitGuildSyncRosterData(path, "GuildSyncRoster.lua")

	if !result.OK {
		t.Fatalf("an already clear file is not a failure: %s", result.Message)
	}
	if !strings.Contains(result.Message, "no pending guildlist or roster events") {
		t.Fatalf("unexpected message: %q", result.Message)
	}
	if result.Data != nil {
		t.Fatal("a no-op cleanup should not report a backup path")
	}

	after, err := os.ReadFile(path)
	if err != nil {
		t.Fatalf("could not read the file back: %v", err)
	}
	if string(after) != text {
		t.Fatal("an already clear file was rewritten")
	}
	if backups := rosterBackupCount(t, path); backups != 0 {
		t.Fatalf("expected no backup for an already clear file, found %d", backups)
	}
}
