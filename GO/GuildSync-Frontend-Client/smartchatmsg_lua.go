package main

// Strict data-only parser for ESO's SavedVariables serialization. Unlike a Lua VM,
// this cannot execute functions. Numbers stay decimal text, including guild IDs.
import (
	"encoding/json"
	"fmt"
	"regexp"
	"strconv"
	"strings"
	"unicode/utf8"
)

const smartChatMsgMaxBytes = 8 * 1024 * 1024

var scmLuaIntegerKey = regexp.MustCompile(`^-?(0|[1-9][0-9]*)$`)

type smartChatMsgLua struct {
	text              string
	pos, depth, nodes int
	path              []string
	keyTypes          map[string]map[string]bool
	spans             map[string]scmLuaSpan
	metaBytes         int
}

type scmLuaSpan struct{ start, end int }
type scmLuaDocument struct {
	Root     map[string]any
	Source   string
	KeyTypes map[string]map[string]bool
	Spans    map[string]scmLuaSpan
}

func scmPath(path []string) string { v, _ := json.Marshal(path); return string(v) }
func parseSmartChatMsgLua(text string) (map[string]any, error) {
	doc, err := parseSmartChatMsgDocumentMode(text, false)
	if err != nil {
		return nil, err
	}
	return doc.Root, nil
}
func parseSmartChatMsgDocument(text string) (*scmLuaDocument, error) {
	return parseSmartChatMsgDocumentMode(text, true)
}
func parseSmartChatMsgDocumentMode(text string, track bool) (*scmLuaDocument, error) {
	if len(text) > smartChatMsgMaxBytes {
		return nil, fmt.Errorf("SmartChatMsg file exceeds the 8 MiB preview limit")
	}
	p := smartChatMsgLua{text: text}
	if track {
		p.keyTypes = map[string]map[string]bool{}
		p.spans = map[string]scmLuaSpan{}
	}
	if strings.HasPrefix(text, "\ufeff") {
		p.pos = 3
	}
	p.space()
	if !strings.HasPrefix(p.text[p.pos:], "SmartChatMsgSavedVars") {
		return nil, fmt.Errorf("expected SmartChatMsgSavedVars")
	}
	p.pos += len("SmartChatMsgSavedVars")
	p.space()
	if !p.take('=') {
		return nil, p.bad()
	}
	v, e := p.value()
	if e != nil {
		return nil, e
	}
	p.space()
	if p.pos != len(p.text) {
		return nil, p.bad()
	}
	m, ok := v.(map[string]any)
	if !ok {
		return nil, p.bad()
	}
	return &scmLuaDocument{Root: m, Source: text, KeyTypes: p.keyTypes, Spans: p.spans}, nil
}
func (p *smartChatMsgLua) bad() error {
	return fmt.Errorf("unsupported or malformed SmartChatMsg SavedVariables near byte %d", p.pos)
}
func (p *smartChatMsgLua) space() {
	for p.pos < len(p.text) {
		if strings.ContainsRune(" \t\r\n", rune(p.text[p.pos])) {
			p.pos++
			continue
		}
		if strings.HasPrefix(p.text[p.pos:], "--") {
			for p.pos < len(p.text) && p.text[p.pos] != '\n' {
				p.pos++
			}
			continue
		}
		break
	}
}
func (p *smartChatMsgLua) take(c byte) bool {
	p.space()
	if p.pos < len(p.text) && p.text[p.pos] == c {
		p.pos++
		return true
	}
	return false
}
func (p *smartChatMsgLua) value() (any, error) {
	p.space()
	if p.spans != nil {
		path, rangeStart := scmPath(p.path), p.pos
		p.metaBytes += len(path)
		if len(path) > 4096 || p.metaBytes > 32*1024*1024 {
			return nil, fmt.Errorf("SmartChatMsg metadata complexity exceeds the merge limit")
		}
		defer func() { p.spans[path] = scmLuaSpan{rangeStart, p.pos} }()
	}
	p.nodes++
	if p.nodes > 200000 || p.pos >= len(p.text) {
		return nil, p.bad()
	}
	c := p.text[p.pos]
	if c == '{' {
		return p.table()
	}
	if c == '"' {
		return p.str()
	}
	for _, w := range []string{"true", "false", "nil"} {
		if strings.HasPrefix(p.text[p.pos:], w) {
			p.pos += len(w)
			if w == "nil" {
				return nil, nil
			}
			return w == "true", nil
		}
	}
	start := p.pos
	for p.pos < len(p.text) && strings.ContainsRune("0123456789.-+eE", rune(p.text[p.pos])) {
		p.pos++
	}
	if start == p.pos {
		return nil, p.bad()
	}
	n := p.text[start:p.pos]
	if !json.Valid([]byte(n)) {
		return nil, p.bad()
	}
	return json.Number(n), nil
}
func (p *smartChatMsgLua) str() (string, error) {
	p.pos++
	var b strings.Builder
	for p.pos < len(p.text) {
		c := p.text[p.pos]
		p.pos++
		if c == '"' {
			s := b.String()
			if !utf8.ValidString(s) {
				return "", p.bad()
			}
			return s, nil
		}
		if c == '\n' || c == '\r' {
			return "", p.bad()
		}
		if c != '\\' {
			b.WriteByte(c)
			continue
		}
		if p.pos >= len(p.text) {
			return "", p.bad()
		}
		c = p.text[p.pos]
		p.pos++
		if c >= '0' && c <= '9' {
			start := p.pos - 1
			for p.pos < len(p.text) && p.pos-start < 3 && p.text[p.pos] >= '0' && p.text[p.pos] <= '9' {
				p.pos++
			}
			n, _ := strconv.Atoi(p.text[start:p.pos])
			if n > 255 {
				return "", p.bad()
			}
			b.WriteByte(byte(n))
			continue
		}
		switch c {
		case 'n':
			b.WriteByte('\n')
		case 'r':
			b.WriteByte('\r')
		case 't':
			b.WriteByte('\t')
		case 'a':
			b.WriteByte(7)
		case 'b':
			b.WriteByte(8)
		case 'f':
			b.WriteByte(12)
		case 'v':
			b.WriteByte(11)
		case '\\', '"':
			b.WriteByte(c)
		default:
			return "", p.bad()
		}
	}
	return "", p.bad()
}
func (p *smartChatMsgLua) table() (any, error) {
	p.depth++
	defer func() { p.depth-- }()
	if p.depth > 64 {
		return nil, p.bad()
	}
	p.pos++
	m := map[string]any{}
	numeric := map[string]bool{}
	if p.keyTypes != nil {
		p.keyTypes[scmPath(p.path)] = numeric
	}
	for {
		p.space()
		if p.take('}') {
			return m, nil
		}
		var key string
		if p.take('[') {
			v, e := p.value()
			if e != nil {
				return nil, e
			}
			switch t := v.(type) {
			case string:
				key = t
			case json.Number:
				if !scmLuaIntegerKey.MatchString(string(t)) {
					return nil, p.bad()
				}
				key = string(t)
				numeric[key] = true
			default:
				return nil, p.bad()
			}
			if !p.take(']') {
				return nil, p.bad()
			}
		} else {
			start := p.pos
			for p.pos < len(p.text) && ((p.text[p.pos] >= 'a' && p.text[p.pos] <= 'z') || (p.text[p.pos] >= 'A' && p.text[p.pos] <= 'Z') || p.text[p.pos] == '_' || (p.pos > start && p.text[p.pos] >= '0' && p.text[p.pos] <= '9')) {
				p.pos++
			}
			if start == p.pos {
				return nil, p.bad()
			}
			key = p.text[start:p.pos]
		}
		if len(key) > 1024 {
			return nil, fmt.Errorf("SmartChatMsg table key exceeds its size limit")
		}
		if _, known := numeric[key]; !known {
			numeric[key] = false
		}
		if _, exists := m[key]; exists {
			return nil, fmt.Errorf("duplicate SmartChatMsg table key")
		}
		if !p.take('=') {
			return nil, p.bad()
		}
		p.path = append(p.path, key)
		v, e := p.value()
		p.path = p.path[:len(p.path)-1]
		if e != nil {
			return nil, e
		}
		m[key] = v
		p.space()
		if p.take(',') || p.take(';') {
			continue
		}
		if p.pos >= len(p.text) || p.text[p.pos] != '}' {
			return nil, p.bad()
		}
	}
}
