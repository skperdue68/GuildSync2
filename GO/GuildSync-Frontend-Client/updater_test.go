package main

import "testing"

func TestApplyReleaseNeverOffersAPrereleaseTag(t *testing.T) {
	status := UpdateStatus{}
	status.applyRelease(updateRelease{TagName: "v1.7.0-beta.2", HTMLURL: "https://example.test/beta"}, "1.6.0")
	if status.Available {
		t.Fatalf("a beta tag must not be offered as an update")
	}
	if status.AssetURL != "" || status.AssetName != "" {
		t.Fatalf("a beta tag must not offer an installer, got %q", status.AssetURL)
	}
	if status.Message != "GuildSync 1.6.0 is up to date." {
		t.Fatalf("unexpected message: %q", status.Message)
	}
}

func TestApplyReleaseOffersANewerStableTag(t *testing.T) {
	status := UpdateStatus{}
	status.applyRelease(updateRelease{TagName: "v1.7.0"}, "1.6.0")
	if !status.Available {
		t.Fatalf("a newer stable tag should be offered")
	}
	if status.Latest != "1.7.0" {
		t.Fatalf("unexpected latest version: %q", status.Latest)
	}
}
