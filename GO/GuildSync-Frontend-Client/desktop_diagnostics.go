package main

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"log/slog"
	"os"
	"path/filepath"
	"regexp"
	"runtime"
	"strings"
	"sync"
	"time"
)

const (
	desktopDiagnosticsDefaultBytes    = 512 * 1024
	desktopDiagnosticsDefaultBackups  = 3
	desktopDiagnosticsMaxEvents       = 500
	desktopDiagnosticsMaxReportEvents = 100
	desktopDiagnosticsMaxMessage      = 2000
	desktopDiagnosticsViewBytes       = 256 * 1024
)

var (
	desktopSecretPattern    = regexp.MustCompile(`(?i)((?:password|passwd|secret|token|authorization|cookie|credential|session(?:[ _-]?id)?|api[ _-]?key|client[ _-]?secret|bot[ _-]?key)["']?\s*[=:]\s*)("(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|[^\s,;}]+)`)
	desktopBearerPattern    = regexp.MustCompile(`(?i)\bBearer\s+[^\s"',;]+`)
	desktopJWTPattern       = regexp.MustCompile(`\beyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\b`)
	desktopWinHome          = regexp.MustCompile(`(?i)\b[A-Z]:\\Users\\[^\\\s"']+`)
	desktopUnixHome         = regexp.MustCompile(`/(?:home|Users)/[^/\s"']+`)
	desktopEventName        = regexp.MustCompile(`^[A-Za-z0-9_.-]{1,64}$`)
	desktopDiagnosticLevels = map[string]bool{"DEBUG": true, "INFO": true, "WARN": true, "ERROR": true}
)

type DesktopDiagnosticEvent struct {
	At      string `json:"at"`
	Level   string `json:"level"`
	Event   string `json:"event"`
	Message string `json:"message"`
}

type DesktopDiagnosticsStorage struct {
	Files    int    `json:"files"`
	Bytes    int64  `json:"bytes"`
	MaxBytes int64  `json:"maxBytes"`
	Error    string `json:"error,omitempty"`
}

type DesktopDiagnosticsAddOns struct {
	DirectoryFound bool     `json:"directoryFound"`
	Found          []string `json:"found"`
	Missing        []string `json:"missing"`
	Message        string   `json:"message"`
}

type DesktopDiagnosticsSavedVarsFile struct {
	Key        string `json:"key"`
	Label      string `json:"label"`
	Present    bool   `json:"present"`
	Bytes      int64  `json:"bytes"`
	ModifiedAt string `json:"modifiedAt,omitempty"`
}

type DesktopDiagnosticsSavedVariables struct {
	DirectoryAvailable bool                              `json:"directoryAvailable"`
	Files              []DesktopDiagnosticsSavedVarsFile `json:"files"`
	Message            string                            `json:"message"`
}

type DesktopDiagnosticsWatcher struct {
	Watching     bool   `json:"watching"`
	EnabledFiles int    `json:"enabledFiles"`
	TotalFiles   int    `json:"totalFiles"`
	Message      string `json:"message"`
}

type DesktopDiagnosticsState struct {
	BackendConnected     bool                             `json:"backendConnected"`
	BackendMessage       string                           `json:"backendMessage"`
	AuthStatus           string                           `json:"authStatus"`
	AuthRole             string                           `json:"authRole,omitempty"`
	ESORunning           bool                             `json:"esoRunning"`
	ESOMessage           string                           `json:"esoMessage"`
	AddOns               DesktopDiagnosticsAddOns         `json:"addOns"`
	SavedVariables       DesktopDiagnosticsSavedVariables `json:"savedVariables"`
	FileWatcher          DesktopDiagnosticsWatcher        `json:"fileWatcher"`
	LastSyncAt           string                           `json:"lastSyncAt,omitempty"`
	LastSuccessfulSyncAt string                           `json:"lastSuccessfulSyncAt,omitempty"`
	LastSyncKind         string                           `json:"lastSyncKind,omitempty"`
	LastSyncOK           bool                             `json:"lastSyncOk"`
	LastSyncMessage      string                           `json:"lastSyncMessage,omitempty"`
	QueuePending         int                              `json:"queuePending"`
	LastUploadAt         string                           `json:"lastUploadAt,omitempty"`
	LastUploadOK         bool                             `json:"lastUploadOk"`
	LastUploadMessage    string                           `json:"lastUploadMessage,omitempty"`
}

type DesktopDiagnosticsSettings struct {
	RemoteReporting bool   `json:"remoteReporting"`
	TemporaryHours  int    `json:"temporaryHours"`
	TemporaryUntil  string `json:"temporaryUntil,omitempty"`
	ReportingActive bool   `json:"reportingActive"`
	ReportingStatus string `json:"reportingStatus"`
}

type DesktopDiagnosticsView struct {
	Version  string                     `json:"version"`
	OS       string                     `json:"os"`
	Arch     string                     `json:"arch"`
	Settings DesktopDiagnosticsSettings `json:"settings"`
	State    DesktopDiagnosticsState    `json:"state"`
	Events   []DesktopDiagnosticEvent   `json:"events"`
	LogText  string                     `json:"logText"`
	Storage  DesktopDiagnosticsStorage  `json:"storage"`
}

type DesktopDiagnosticReport struct {
	ReportID    string                   `json:"reportId"`
	ClientID    string                   `json:"clientId"`
	GeneratedAt string                   `json:"generatedAt"`
	Version     string                   `json:"version"`
	OS          string                   `json:"os"`
	Arch        string                   `json:"arch"`
	Manual      bool                     `json:"manual"`
	Temporary   bool                     `json:"temporary"`
	Events      []DesktopDiagnosticEvent `json:"events"`
	State       DesktopDiagnosticsState  `json:"state"`
	Unavailable string                   `json:"unavailable,omitempty"`
}

type desktopDiagnosticsPreferences struct {
	ClientID             string `json:"clientId"`
	RemoteReporting      bool   `json:"remoteReporting"`
	TemporaryHours       int    `json:"temporaryHours"`
	TemporaryUntil       string `json:"temporaryUntil,omitempty"`
	LastSyncAt           string `json:"lastSyncAt,omitempty"`
	LastSuccessfulSyncAt string `json:"lastSuccessfulSyncAt,omitempty"`
	LastSyncKind         string `json:"lastSyncKind,omitempty"`
	LastSyncOK           bool   `json:"lastSyncOk"`
	LastSyncMessage      string `json:"lastSyncMessage,omitempty"`
	LastUploadAt         string `json:"lastUploadAt,omitempty"`
	LastUploadOK         bool   `json:"lastUploadOk"`
	LastUploadMessage    string `json:"lastUploadMessage,omitempty"`
}

type desktopRotatingWriter struct {
	mu       sync.Mutex
	dir      string
	maxBytes int64
	backups  int
	file     *os.File
	size     int64
	lastErr  string
}

func (w *desktopRotatingWriter) Write(p []byte) (int, error) {
	w.mu.Lock()
	defer w.mu.Unlock()
	if err := w.ensureOpen(); err != nil {
		w.lastErr = err.Error()
		return 0, err
	}
	if w.size+int64(len(p)) > w.maxBytes {
		if err := w.rotate(); err != nil {
			w.lastErr = err.Error()
			return 0, err
		}
	}
	n, err := w.file.Write(p)
	w.size += int64(n)
	if err != nil {
		w.lastErr = err.Error()
	}
	return n, err
}

func (w *desktopRotatingWriter) ensureOpen() error {
	if w.file != nil {
		return nil
	}
	if err := os.MkdirAll(w.dir, 0700); err != nil {
		return err
	}
	if info, err := os.Lstat(w.dir); err != nil || info.Mode()&os.ModeSymlink != 0 {
		return fmt.Errorf("diagnostics folder is not safe to use")
	}
	path := filepath.Join(w.dir, "desktop.log")
	if info, err := os.Lstat(path); err == nil {
		if info.Mode()&os.ModeSymlink != 0 || !info.Mode().IsRegular() {
			return fmt.Errorf("diagnostics log is not a regular file")
		}
		w.size = info.Size()
	}
	file, err := os.OpenFile(path, os.O_CREATE|os.O_WRONLY|os.O_APPEND, 0600)
	if err != nil {
		return err
	}
	w.file = file
	return nil
}

func (w *desktopRotatingWriter) rotate() error {
	if w.file != nil {
		_ = w.file.Close()
		w.file = nil
	}
	for i := w.backups; i >= 1; i-- {
		from := filepath.Join(w.dir, fmt.Sprintf("desktop.log.%d", i))
		to := filepath.Join(w.dir, fmt.Sprintf("desktop.log.%d", i+1))
		if i == w.backups {
			_ = os.Remove(from)
			continue
		}
		_ = os.Rename(from, to)
	}
	_ = os.Rename(filepath.Join(w.dir, "desktop.log"), filepath.Join(w.dir, "desktop.log.1"))
	w.size = 0
	return w.ensureOpen()
}

func (w *desktopRotatingWriter) close() error {
	w.mu.Lock()
	defer w.mu.Unlock()
	if w.file == nil {
		return nil
	}
	err := w.file.Close()
	w.file = nil
	return err
}

func (w *desktopRotatingWriter) files() []string {
	paths := []string{filepath.Join(w.dir, "desktop.log")}
	for i := 1; i <= w.backups; i++ {
		paths = append(paths, filepath.Join(w.dir, fmt.Sprintf("desktop.log.%d", i)))
	}
	return paths
}

type desktopDiagnostics struct {
	mu           sync.Mutex
	root         string
	version      string
	clientID     string
	maxBytes     int64
	backups      int
	writer       *desktopRotatingWriter
	logger       *slog.Logger
	events       []DesktopDiagnosticEvent
	settings     DesktopDiagnosticsSettings
	state        DesktopDiagnosticsState
	lastReport   *DesktopDiagnosticReport
	lastESOCheck time.Time
	lastESO      ESORunningStatus
	logErr       string
	app          *App
	esoStatusFn  func() ESORunningStatus
}

func newDesktopDiagnostics(version, root string) *desktopDiagnostics {
	if strings.TrimSpace(root) == "" {
		configDir, err := os.UserConfigDir()
		if err != nil {
			root = filepath.Join(os.TempDir(), "GuildSync", "diagnostics")
		} else {
			root = filepath.Join(configDir, "GuildSync", "diagnostics")
		}
	}
	d := &desktopDiagnostics{root: root, version: version, maxBytes: desktopDiagnosticsDefaultBytes, backups: desktopDiagnosticsDefaultBackups}
	d.writer = &desktopRotatingWriter{dir: root, maxBytes: d.maxBytes, backups: d.backups}
	d.logger = slog.New(slog.NewJSONHandler(d.writer, &slog.HandlerOptions{Level: slog.LevelDebug}))
	d.loadPreferences()
	d.state.AuthStatus = cachedDesktopAuthStatus()
	d.record("INFO", "app.startup", fmt.Sprintf("GuildSync %s started on %s/%s.", version, runtime.GOOS, runtime.GOARCH))
	return d
}

func (d *desktopDiagnostics) preferencesPath() string {
	return filepath.Join(d.root, "preferences.json")
}

func (d *desktopDiagnostics) loadPreferences() {
	prefs := desktopDiagnosticsPreferences{}
	if data, err := os.ReadFile(d.preferencesPath()); err == nil {
		_ = json.Unmarshal(data, &prefs)
	}
	if !validDesktopClientID(prefs.ClientID) {
		prefs.ClientID = newDesktopClientID()
	}
	d.clientID = prefs.ClientID
	d.settings = DesktopDiagnosticsSettings{RemoteReporting: prefs.RemoteReporting, TemporaryHours: prefs.TemporaryHours, TemporaryUntil: prefs.TemporaryUntil}
	d.state.LastSyncAt = prefs.LastSyncAt
	d.state.LastSuccessfulSyncAt = prefs.LastSuccessfulSyncAt
	d.state.LastSyncKind = prefs.LastSyncKind
	d.state.LastSyncOK = prefs.LastSyncOK
	d.state.LastSyncMessage = sanitizeDesktopText(prefs.LastSyncMessage)
	d.state.LastUploadAt = prefs.LastUploadAt
	d.state.LastUploadOK = prefs.LastUploadOK
	d.state.LastUploadMessage = sanitizeDesktopText(prefs.LastUploadMessage)
	d.refreshReportingStateLocked(time.Now())
	if _, err := os.Stat(d.preferencesPath()); os.IsNotExist(err) {
		d.savePreferencesLocked()
	}
}

func (d *desktopDiagnostics) savePreferencesLocked() {
	until := d.settings.TemporaryUntil
	prefs := desktopDiagnosticsPreferences{
		ClientID: d.clientID, RemoteReporting: d.settings.RemoteReporting, TemporaryHours: d.settings.TemporaryHours, TemporaryUntil: until,
		LastSyncAt: d.state.LastSyncAt, LastSuccessfulSyncAt: d.state.LastSuccessfulSyncAt, LastSyncKind: d.state.LastSyncKind, LastSyncOK: d.state.LastSyncOK, LastSyncMessage: d.state.LastSyncMessage,
		LastUploadAt: d.state.LastUploadAt, LastUploadOK: d.state.LastUploadOK, LastUploadMessage: d.state.LastUploadMessage,
	}
	if err := os.MkdirAll(d.root, 0700); err != nil {
		d.logErr = sanitizeDesktopText(err.Error())
		return
	}
	data, err := json.MarshalIndent(prefs, "", "  ")
	if err != nil {
		d.logErr = sanitizeDesktopText(err.Error())
		return
	}
	temporary := d.preferencesPath() + ".tmp"
	if err := os.WriteFile(temporary, data, 0600); err != nil {
		d.logErr = sanitizeDesktopText(err.Error())
		return
	}
	_ = os.Remove(d.preferencesPath())
	if err := os.Rename(temporary, d.preferencesPath()); err != nil {
		d.logErr = sanitizeDesktopText(err.Error())
	}
}

func (d *desktopDiagnostics) refreshReportingStateLocked(now time.Time) {
	d.settings.ReportingActive = d.reportingActiveLocked(now)
	switch {
	case !d.settings.RemoteReporting:
		d.settings.ReportingStatus = "Off"
	case d.settings.TemporaryUntil != "":
		until, _ := time.Parse(time.RFC3339, d.settings.TemporaryUntil)
		if until.After(now) {
			d.settings.ReportingStatus = "Temporary until " + until.Local().Format("Jan 2, 2006 3:04 PM")
		} else {
			d.settings.ReportingStatus = "Temporary reporting expired"
		}
	default:
		d.settings.ReportingStatus = "On"
	}
}

func (d *desktopDiagnostics) reportingActiveLocked(now time.Time) bool {
	if !d.settings.RemoteReporting {
		return false
	}
	if d.settings.TemporaryUntil == "" {
		return true
	}
	until, err := time.Parse(time.RFC3339, d.settings.TemporaryUntil)
	return err == nil && until.After(now)
}

func validDesktopClientID(value string) bool {
	if len(value) < 16 || len(value) > 64 {
		return false
	}
	for _, r := range value {
		if !(r == '-' || r == '_' || r >= 'a' && r <= 'z' || r >= 'A' && r <= 'Z' || r >= '0' && r <= '9') {
			return false
		}
	}
	return true
}

func newDesktopClientID() string {
	buf := make([]byte, 16)
	if _, err := rand.Read(buf); err != nil {
		return fmt.Sprintf("client-%d", time.Now().UnixNano())
	}
	return hex.EncodeToString(buf)
}

func sanitizeDesktopText(value string) string {
	value = strings.Map(func(r rune) rune {
		if r == '\x00' || r == '\r' || r == '\n' || r == '\t' {
			return ' '
		}
		return r
	}, value)
	if home, err := os.UserHomeDir(); err == nil && home != "" {
		value = strings.ReplaceAll(value, home, "~")
	}
	if dir := getSavedVarsDir(); dir != "" {
		value = strings.ReplaceAll(value, dir, "<SavedVariables>")
		value = strings.ReplaceAll(value, filepath.Join(filepath.Dir(dir), "AddOns"), "<AddOns>")
	}
	value = desktopWinHome.ReplaceAllString(value, "[user-home]")
	value = desktopUnixHome.ReplaceAllString(value, "[user-home]")
	value = desktopBearerPattern.ReplaceAllString(value, "Bearer [redacted]")
	value = desktopJWTPattern.ReplaceAllString(value, "[redacted JWT]")
	value = desktopSecretPattern.ReplaceAllString(value, "$1[redacted]")
	if len(value) > desktopDiagnosticsMaxMessage {
		value = value[:desktopDiagnosticsMaxMessage] + "..."
	}
	return strings.TrimSpace(value)
}

func normalizeDesktopDiagnosticLevel(value string) string {
	level := strings.ToUpper(strings.TrimSpace(value))
	if !desktopDiagnosticLevels[level] {
		return "INFO"
	}
	return level
}

func normalizeDesktopDiagnosticEvent(value string) string {
	value = strings.TrimSpace(value)
	if !desktopEventName.MatchString(value) {
		return "desktop.event"
	}
	return value
}

func (d *desktopDiagnostics) record(level, event, message string) {
	level = normalizeDesktopDiagnosticLevel(level)
	event = normalizeDesktopDiagnosticEvent(event)
	message = sanitizeDesktopText(message)
	entry := DesktopDiagnosticEvent{At: time.Now().UTC().Format(time.RFC3339Nano), Level: level, Event: event, Message: message}
	d.mu.Lock()
	d.events = append(d.events, entry)
	if len(d.events) > desktopDiagnosticsMaxEvents {
		d.events = append([]DesktopDiagnosticEvent(nil), d.events[len(d.events)-desktopDiagnosticsMaxEvents:]...)
	}
	logger := d.logger
	d.mu.Unlock()
	logger.LogAttrs(context.Background(), desktopSlogLevel(level), message, slog.String("event", event))
}

func desktopSlogLevel(level string) slog.Level {
	switch level {
	case "DEBUG":
		return slog.LevelDebug
	case "WARN":
		return slog.LevelWarn
	case "ERROR":
		return slog.LevelError
	default:
		return slog.LevelInfo
	}
}

func cachedDesktopAuthStatus() string {
	session, err := loadGuildSyncSession()
	if err != nil || strings.TrimSpace(session.Token) == "" {
		return "Signed out"
	}
	if !session.ExpiresAt.IsZero() && session.ExpiresAt.Before(time.Now()) {
		return "Session expired"
	}
	return "Signed in"
}

func (d *desktopDiagnostics) refreshSnapshot() {
	eso := d.esoStatus()
	addons := desktopAddOnStatus()
	savedVars := desktopSavedVariablesStatus()
	watcher := desktopWatcherStatus(d.app)
	d.mu.Lock()
	d.state.ESORunning = eso.Running
	d.state.ESOMessage = sanitizeDesktopText(eso.Message)
	d.state.AddOns = addons
	d.state.SavedVariables = savedVars
	d.state.FileWatcher = watcher
	d.refreshReportingStateLocked(time.Now())
	if d.state.AuthStatus == "" {
		d.state.AuthStatus = cachedDesktopAuthStatus()
	}
	d.mu.Unlock()
}

func (d *desktopDiagnostics) esoStatus() ESORunningStatus {
	if d.esoStatusFn != nil {
		return d.esoStatusFn()
	}
	d.mu.Lock()
	if time.Since(d.lastESOCheck) < 15*time.Second {
		status := d.lastESO
		d.mu.Unlock()
		return status
	}
	d.mu.Unlock()
	status := esoProcessStatus(runtime.GOOS, runProcessCommand)
	d.mu.Lock()
	d.lastESOCheck = time.Now()
	d.lastESO = status
	d.mu.Unlock()
	return status
}

func desktopAddOnStatus() DesktopDiagnosticsAddOns {
	result := DesktopDiagnosticsAddOns{Found: []string{}, Missing: []string{}}
	known := []string{"GuildSyncBanking", "GuildSyncRoster", "GuildSyncApplications", "GuildSyncTrader", "GuildSyncChat", "GuildSyncDiscordReminder"}
	liveDir := filepath.Dir(getSavedVarsDir())
	addonDir := filepath.Join(liveDir, "AddOns")
	info, err := os.Stat(addonDir)
	if err != nil || !info.IsDir() {
		result.Message = "ESO AddOns folder was not found."
		result.Missing = append(result.Missing, known...)
		return result
	}
	result.DirectoryFound = true
	for _, name := range known {
		manifest := filepath.Join(addonDir, name, name+".txt")
		if stat, err := os.Stat(manifest); err == nil && stat.Mode().IsRegular() {
			result.Found = append(result.Found, name)
		} else {
			result.Missing = append(result.Missing, name)
		}
	}
	result.Message = fmt.Sprintf("Found %d of %d GuildSync AddOns.", len(result.Found), len(known))
	return result
}

func desktopSavedVariablesStatus() DesktopDiagnosticsSavedVariables {
	result := DesktopDiagnosticsSavedVariables{Files: []DesktopDiagnosticsSavedVarsFile{}}
	dir := getSavedVarsDir()
	info, err := os.Stat(dir)
	if err != nil || !info.IsDir() {
		result.Message = "SavedVariables folder was not found."
		return result
	}
	result.DirectoryAvailable = true
	for _, watchFile := range getSavedVarsWatchFiles() {
		file := DesktopDiagnosticsSavedVarsFile{Key: watchFile.Key, Label: watchFile.Label}
		if stat, err := os.Stat(watchFile.FilePath); err == nil && stat.Mode().IsRegular() {
			file.Present = true
			file.Bytes = stat.Size()
			file.ModifiedAt = stat.ModTime().UTC().Format(time.RFC3339)
		}
		result.Files = append(result.Files, file)
	}
	present := 0
	for _, file := range result.Files {
		if file.Present {
			present++
		}
	}
	result.Message = fmt.Sprintf("Found %d of %d configured SavedVariables files.", present, len(result.Files))
	return result
}

func desktopWatcherStatus(app *App) DesktopDiagnosticsWatcher {
	status := GuildSyncFileWatcherStatus{}
	if app != nil {
		status = app.GetGuildSyncFileWatcherStatus()
	}
	enabled := 0
	for _, file := range status.Files {
		if file.Enabled {
			enabled++
		}
	}
	return DesktopDiagnosticsWatcher{Watching: status.Watching, EnabledFiles: enabled, TotalFiles: len(status.Files), Message: sanitizeDesktopText(status.Message)}
}

func (d *desktopDiagnostics) setConnection(connected bool, message string) {
	d.mu.Lock()
	changed := d.state.BackendConnected != connected || d.state.BackendMessage != sanitizeDesktopText(message)
	d.state.BackendConnected = connected
	d.state.BackendMessage = sanitizeDesktopText(message)
	d.mu.Unlock()
	if changed {
		level := "INFO"
		if !connected {
			level = "WARN"
		}
		d.record(level, "backend.connection", message)
	}
}

func (d *desktopDiagnostics) setAuth(loggedIn, allowed bool, role string) {
	status := "Signed out"
	if loggedIn {
		status = "Signed in"
	}
	if loggedIn && !allowed {
		status = "Signed in; access denied"
	}
	role = sanitizeDesktopText(role)
	d.mu.Lock()
	changed := d.state.AuthStatus != status || d.state.AuthRole != role
	d.state.AuthStatus = status
	d.state.AuthRole = role
	d.mu.Unlock()
	if changed {
		d.record("INFO", "auth.status", status)
	}
}

func (d *desktopDiagnostics) setSync(kind string, ok bool, message string) {
	kind = normalizeDesktopDiagnosticEvent(kind)
	message = sanitizeDesktopText(message)
	now := time.Now().UTC().Format(time.RFC3339)
	d.mu.Lock()
	d.state.LastSyncAt = now
	if ok {
		d.state.LastSuccessfulSyncAt = now
	}
	d.state.LastSyncKind = kind
	d.state.LastSyncOK = ok
	d.state.LastSyncMessage = message
	d.savePreferencesLocked()
	d.mu.Unlock()
	level := "INFO"
	if !ok {
		level = "ERROR"
	}
	d.record(level, "sync."+kind, message)
}

func (d *desktopDiagnostics) view() DesktopDiagnosticsView {
	d.refreshSnapshot()
	d.mu.Lock()
	view := DesktopDiagnosticsView{Version: d.version, OS: runtime.GOOS, Arch: runtime.GOARCH, Settings: d.settings, State: d.state, Events: append([]DesktopDiagnosticEvent(nil), d.events...)}
	view.State.QueuePending = 0
	if d.lastReport != nil {
		view.State.QueuePending = 1
	}
	d.mu.Unlock()
	view.LogText = d.readLogText()
	view.Storage = d.storageStatus()
	return view
}

func (d *desktopDiagnostics) readLogText() string {
	files := d.writer.files()
	var parts []string
	for i := len(files) - 1; i >= 0; i-- {
		data, err := os.ReadFile(files[i])
		if err != nil || len(data) == 0 {
			continue
		}
		parts = append(parts, string(data))
	}
	text := strings.TrimSpace(strings.Join(parts, ""))
	if len(text) > desktopDiagnosticsViewBytes {
		text = text[len(text)-desktopDiagnosticsViewBytes:]
	}
	return text
}

func (d *desktopDiagnostics) storageStatus() DesktopDiagnosticsStorage {
	storage := DesktopDiagnosticsStorage{MaxBytes: d.maxBytes * int64(d.backups+1)}
	for _, file := range d.writer.files() {
		if info, err := os.Stat(file); err == nil && info.Mode().IsRegular() {
			storage.Files++
			storage.Bytes += info.Size()
		}
	}
	d.writer.mu.Lock()
	storage.Error = sanitizeDesktopText(d.writer.lastErr)
	d.writer.mu.Unlock()
	return storage
}

func (d *desktopDiagnostics) buildReport(manual bool) DesktopDiagnosticReport {
	d.refreshSnapshot()
	now := time.Now()
	d.mu.Lock()
	if !manual && !d.reportingActiveLocked(now) {
		d.mu.Unlock()
		return DesktopDiagnosticReport{Unavailable: "Remote diagnostic reporting is off or its temporary period has ended."}
	}
	if !manual && d.lastReport != nil {
		report := *d.lastReport
		d.mu.Unlock()
		return report
	}
	events := append([]DesktopDiagnosticEvent(nil), d.events...)
	if len(events) > desktopDiagnosticsMaxReportEvents {
		events = events[len(events)-desktopDiagnosticsMaxReportEvents:]
	}
	report := DesktopDiagnosticReport{
		ReportID: newDesktopClientID(), ClientID: d.clientID, GeneratedAt: now.UTC().Format(time.RFC3339), Version: d.version,
		OS: runtime.GOOS, Arch: runtime.GOARCH, Manual: manual, Temporary: d.settings.TemporaryUntil != "", Events: events, State: d.state,
	}
	d.lastReport = &report
	d.mu.Unlock()
	level := "INFO"
	if manual {
		level = "WARN"
	}
	d.record(level, "diagnostics.report", "Prepared a diagnostic report for upload.")
	return report
}

func (d *desktopDiagnostics) markUpload(reportID string, ok bool, message string) DesktopDiagnosticsView {
	message = sanitizeDesktopText(message)
	d.mu.Lock()
	if d.lastReport == nil || d.lastReport.ReportID != reportID {
		d.mu.Unlock()
		return d.view()
	}
	d.state.LastUploadAt = time.Now().UTC().Format(time.RFC3339)
	d.state.LastUploadOK = ok
	d.state.LastUploadMessage = message
	if ok {
		d.lastReport = nil
	}
	d.savePreferencesLocked()
	d.mu.Unlock()
	level := "INFO"
	if !ok {
		level = "WARN"
	}
	d.record(level, "diagnostics.upload", message)
	return d.view()
}

func (d *desktopDiagnostics) updateReporting(enabled bool, temporaryHours int) (DesktopDiagnosticsView, error) {
	if temporaryHours != 0 && temporaryHours != 1 && temporaryHours != 24 && temporaryHours != 72 && temporaryHours != 168 {
		return DesktopDiagnosticsView{}, fmt.Errorf("temporary reporting must last 1, 24, 72 or 168 hours")
	}
	d.mu.Lock()
	d.settings.RemoteReporting = enabled
	d.settings.TemporaryHours = temporaryHours
	if enabled && temporaryHours > 0 {
		d.settings.TemporaryUntil = time.Now().Add(time.Duration(temporaryHours) * time.Hour).UTC().Format(time.RFC3339)
	} else {
		d.settings.TemporaryUntil = ""
	}
	d.refreshReportingStateLocked(time.Now())
	d.savePreferencesLocked()
	d.mu.Unlock()
	if enabled {
		d.record("INFO", "diagnostics.settings", "Remote diagnostic reporting enabled.")
	} else {
		d.record("INFO", "diagnostics.settings", "Remote diagnostic reporting disabled.")
	}
	return d.view(), nil
}

func (d *desktopDiagnostics) exportText() string {
	view := d.view()
	var b strings.Builder
	fmt.Fprintf(&b, "GuildSync Desktop Diagnostics\nGenerated: %s\nVersion: %s\nPlatform: %s/%s\nReporting: %s\nBackend: %s\nAuthentication: %s\nESO: %s\nAddOns: %s\nSavedVariables: %s\nFile watcher: %s\nLast sync: %s (%s)\nUpload: %s\n\n--- Local diagnostic log ---\n%s\n",
		time.Now().Format(time.RFC3339), d.version, runtime.GOOS, runtime.GOARCH, view.Settings.ReportingStatus, view.State.BackendMessage, view.State.AuthStatus, view.State.ESOMessage, view.State.AddOns.Message, view.State.SavedVariables.Message, view.State.FileWatcher.Message, view.State.LastSuccessfulSyncAt, view.State.LastSyncMessage, view.State.LastUploadMessage, view.LogText)
	return b.String()
}

func (d *desktopDiagnostics) close() {
	d.record("INFO", "app.shutdown", "GuildSync is shutting down.")
	_ = d.writer.close()
}

func (a *App) ensureDesktopDiagnostics() *desktopDiagnostics {
	a.diagnosticsOnce.Do(func() {
		a.diagnostics = newDesktopDiagnostics(appVersion, "")
		a.diagnostics.app = a
	})
	return a.diagnostics
}

func (a *App) GetDesktopDiagnostics() DesktopDiagnosticsView {
	return a.ensureDesktopDiagnostics().view()
}

func (a *App) SetDesktopDiagnosticReporting(enabled bool, temporaryHours int) (DesktopDiagnosticsView, error) {
	return a.ensureDesktopDiagnostics().updateReporting(enabled, temporaryHours)
}

func (a *App) CreateDesktopDiagnosticReport(manual bool) DesktopDiagnosticReport {
	return a.ensureDesktopDiagnostics().buildReport(manual)
}

func (a *App) MarkDesktopDiagnosticReport(reportID string, ok bool, message string) DesktopDiagnosticsView {
	return a.ensureDesktopDiagnostics().markUpload(reportID, ok, message)
}

func (a *App) RecordDesktopDiagnosticConnection(connected bool, message string) {
	a.ensureDesktopDiagnostics().setConnection(connected, message)
}

func (a *App) RecordDesktopDiagnosticAuth(loggedIn bool, allowed bool, role string) {
	a.ensureDesktopDiagnostics().setAuth(loggedIn, allowed, role)
}

func (a *App) RecordDesktopDiagnosticSync(kind string, ok bool, message string) {
	a.ensureDesktopDiagnostics().setSync(kind, ok, message)
}

func (a *App) RecordDesktopDiagnosticEvent(event string, level string, message string) {
	a.ensureDesktopDiagnostics().record(level, event, message)
}

func (a *App) ExportDesktopDiagnostics() (string, error) {
	d := a.ensureDesktopDiagnostics()
	if a.desktop == nil {
		return "", fmt.Errorf("diagnostics export is only available in the desktop app")
	}
	path, err := a.desktop.Dialog.SaveFile().SetFilename("GuildSync-diagnostics-"+time.Now().Format("20060102-150405")+".txt").AddFilter("Text", "*.txt").PromptForSingleSelection()
	if err != nil || strings.TrimSpace(path) == "" {
		return path, err
	}
	if err := os.WriteFile(path, []byte(d.exportText()), 0600); err != nil {
		return "", err
	}
	return path, nil
}
