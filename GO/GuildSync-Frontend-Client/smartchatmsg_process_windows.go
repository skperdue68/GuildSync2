//go:build windows

package main

import (
	"context"
	"os/exec"
	"syscall"
	"time"
)

func scmProcessCommand(ctx context.Context, name string, args ...string) ([]byte, error) {
	cmd := exec.CommandContext(ctx, name, args...)
	cmd.SysProcAttr = &syscall.SysProcAttr{HideWindow: true}
	cmd.WaitDelay = time.Second
	return cmd.Output()
}
