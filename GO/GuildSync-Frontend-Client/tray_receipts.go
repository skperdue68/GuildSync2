// pendingReceiptCount mirrors the authorised receipt state in the client. It is
// memory-only so another account never inherits a persisted notification.
package main

import (
	"bytes"
	"fmt"
	"image"
	"image/color"
	"image/draw"
	"image/png"
	"runtime"
	"strconv"

	"github.com/wailsapp/wails/v3/pkg/application"
)

func receiptTrayText(count int) string {
	return fmt.Sprintf("GuildSync — %d pending raffle receipts", count)
}

func (a *App) SetPendingReceiptCount(count int) {
	if count < 0 {
		count = 0
	}
	a.mu.Lock()
	if a.pendingReceiptCount == count {
		a.mu.Unlock()
		return
	}
	a.pendingReceiptCount = count
	tray := a.systemTray
	a.mu.Unlock()
	if tray == nil {
		return
	}
	application.InvokeAsync(func() {
		a.mu.Lock()
		defer a.mu.Unlock()
		if a.systemTray != tray {
			return
		}
		a.updateReceiptTrayLocked()
	})
}

func (a *App) updateReceiptTrayLocked() {
	count := a.pendingReceiptCount
	a.systemTray.SetTooltip(receiptTrayText(count))
	if a.receiptTrayItem != nil {
		a.receiptTrayItem.SetLabel(fmt.Sprintf("Pending raffle receipts: %d", count))
	}
	if runtime.GOOS == "darwin" {
		label := ""
		if count > 0 {
			label = strconv.Itoa(count)
		}
		a.systemTray.SetLabel(label)
	} else if count > 0 {
		a.systemTray.SetIcon(receiptBadgeIcon(a.appIcon, count))
	} else if runtime.GOOS == "windows" {
		a.systemTray.SetIcon(a.trayIcon)
	} else {
		a.systemTray.SetIcon(a.appIcon)
	}
}

// Render a high contrast number on the application icon. Using PNG keeps the
// native Wails 3 icon path shared by Windows and Linux, with no external loop.
func receiptBadgeIcon(base []byte, count int) []byte {
	dst := image.NewRGBA(image.Rect(0, 0, 32, 32))
	if src, _, err := image.Decode(bytes.NewReader(base)); err == nil {
		b := src.Bounds()
		for y := 0; y < 32; y++ {
			for x := 0; x < 32; x++ {
				dst.Set(x, y, src.At(b.Min.X+x*b.Dx()/32, b.Min.Y+y*b.Dy()/32))
			}
		}
	}
	text := strconv.Itoa(count)
	if count > 99 {
		text = "99+"
	}
	glyphs := map[rune]string{'0': "111101101101111", '1': "010110010010111", '2': "111001111100111", '3': "111001111001111", '4': "101101111001001", '5': "111100111001111", '6': "111100111101111", '7': "111001001001001", '8': "111101111101111", '9': "111101111001111", '+': "000010111010000"}
	width := len(text)*8 + 2
	left := 32 - width
	draw.Draw(dst, image.Rect(left, 17, 32, 32), &image.Uniform{color.RGBA{190, 25, 45, 255}}, image.Point{}, draw.Src)
	for i, r := range text {
		for n, p := range glyphs[r] {
			if p == '1' {
				x := left + 2 + i*8 + (n%3)*2
				y := 19 + (n/3)*2
				draw.Draw(dst, image.Rect(x, y, x+2, y+2), image.White, image.Point{}, draw.Src)
			}
		}
	}
	var out bytes.Buffer
	_ = png.Encode(&out, dst)
	return out.Bytes()
}
