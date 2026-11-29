package main

import (
	"bytes"
	"image/png"
	"testing"
)

func TestPendingReceiptTrayState(t *testing.T) {
	a := NewApp(nil, nil)
	a.SetPendingReceiptCount(12)
	if a.pendingReceiptCount != 12 {
		t.Fatal("missing count before tray starts")
	}
	a.SetPendingReceiptCount(-4)
	if a.pendingReceiptCount != 0 {
		t.Fatal("negative count was retained")
	}
	a.SetPendingReceiptCount(3)
	a.stopTray()
	if a.pendingReceiptCount != 0 {
		t.Fatal("shutdown retained receipt count")
	}
}
func TestReceiptTrayBadge(t *testing.T) {
	for _, count := range []int{1, 9, 12, 999} {
		data := receiptBadgeIcon(nil, count)
		img, err := png.Decode(bytes.NewReader(data))
		if err != nil {
			t.Fatal(err)
		}
		if img.Bounds().Dx() != 32 {
			t.Fatal("badge must be tray sized")
		}
	}
}
