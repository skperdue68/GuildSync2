package main

import (
	"encoding/json"
	"fmt"
	"reflect"
	"sort"
	"strings"
)

func scmQuote(text string) string {
	var b strings.Builder
	b.WriteByte(34)
	for _, c := range []byte(text) {
		switch c {
		case 34, 92:
			b.WriteByte(92)
			b.WriteByte(c)
		default:
			if c < 32 || c == 127 {
				fmt.Fprintf(&b, "%c%03d", 92, c)
			} else {
				b.WriteByte(c)
			}
		}
	}
	b.WriteByte(34)
	return b.String()
}
func scmAt(root map[string]any, path []string) any {
	var value any = root
	for _, key := range path {
		value = scmMap(value)[key]
	}
	return value
}
func scmNumericSequence(path []string) bool {
	if len(path) == 4 && (path[3] == "commands" || path[3] == "messages") {
		return true
	}

	if len(path) >= 8 && path[3] == "commandGuildSettings" && path[6] == "schedule" {
		switch path[len(path)-1] {
		case "reminders", "messageIds", "weekdays", "rotationEvents", "rotationFactions", "importantTimes":
			return true
		}
	}

	return false
}
func (doc *scmLuaDocument) render(value any, path []string) (string, error) {
	if span, ok := doc.Spans[scmPath(path)]; ok && reflect.DeepEqual(scmAt(doc.Root, path), value) {
		return doc.Source[span.start:span.end], nil
	}
	switch v := value.(type) {
	case nil:
		return "nil", nil
	case bool:
		if v {
			return "true", nil
		}
		return "false", nil
	case string:
		return scmQuote(v), nil
	case json.Number:
		if !json.Valid([]byte(v)) {
			return "", fmt.Errorf("invalid number")
		}
		return string(v), nil
	case map[string]any:
		var b strings.Builder
		b.WriteString("{\n")
		for _, key := range scmKeys(v) {
			numeric, known := doc.KeyTypes[scmPath(path)][key]
			if !known && scmNumericSequence(path) && scmLuaIntegerKey.MatchString(key) {
				numeric = true
			}
			literal := scmQuote(key)
			if numeric {
				literal = key
			}
			body, err := doc.render(v[key], append(append([]string{}, path...), key))
			if err != nil {
				return "", err
			}
			b.WriteString("[" + literal + "] = " + body + ",\n")
			if b.Len() > smartChatMsgMaxBytes {
				return "", fmt.Errorf("merged SavedVariables exceeds 8 MiB")
			}
		}
		b.WriteByte('}')
		return b.String(), nil
	default:
		return "", fmt.Errorf("unsupported value in SavedVariables merge")
	}
}

type scmLuaPatch struct {
	start, end int
	text       string
}

func (doc *scmLuaDocument) patchAccount(account string, updated map[string]any, fields []string) (string, error) {
	base := []string{"Default", account, "$AccountWide"}
	patches := []scmLuaPatch{}
	insert := ""
	for _, field := range fields {
		path := append(append([]string{}, base...), field)
		if reflect.DeepEqual(scmAt(doc.Root, path), updated[field]) {
			continue
		}
		body, err := doc.render(updated[field], path)
		if err != nil {
			return "", err
		}
		if span, ok := doc.Spans[scmPath(path)]; ok {
			patches = append(patches, scmLuaPatch{span.start, span.end, body})
		} else {
			insert += "[" + scmQuote(field) + "] = " + body + ",\n"
		}
	}
	if insert != "" {
		span, ok := doc.Spans[scmPath(base)]
		if !ok {
			return "", fmt.Errorf("account span unavailable")
		}
		prefix := ""
		if scmLuaNeedsComma(doc.Source[span.start : span.end-1]) {
			prefix = ","
		}
		patches = append(patches, scmLuaPatch{span.end - 1, span.end - 1, prefix + "\n" + insert})
	}
	sort.Slice(patches, func(i, j int) bool { return patches[i].start > patches[j].start })
	result := doc.Source
	for _, patch := range patches {
		result = result[:patch.start] + patch.text + result[patch.end:]
	}
	if len(result) > smartChatMsgMaxBytes {
		return "", fmt.Errorf("merged SavedVariables exceeds 8 MiB")
	}
	if parsed, err := parseSmartChatMsgLua(result); err != nil {
		return "", fmt.Errorf("merged SavedVariables failed validation: %w", err)
	} else if !scmPatchedRootMatches(doc.Root, parsed, account, updated) {
		return "", fmt.Errorf("merged SavedVariables semantic validation failed")
	}
	return result, nil
}

func scmLuaNeedsComma(text string) bool {
	p := smartChatMsgLua{text: text}
	last := byte(0)
	for p.pos < len(text) {
		p.space()
		if p.pos >= len(text) {
			break
		}
		if text[p.pos] == 34 {
			_, _ = p.str()
			last = 34
		} else {
			last = text[p.pos]
			p.pos++
		}
	}
	return last != 0 && last != '{' && last != ',' && last != ';'
}

func scmPatchedRootMatches(before, after map[string]any, account string, updated map[string]any) bool {
	if len(before) != len(after) {
		return false
	}
	for key, value := range before {
		if key != "Default" {
			if !reflect.DeepEqual(value, after[key]) {
				return false
			}
			continue
		}
		oldAccounts, newAccounts := scmMap(value), scmMap(after[key])
		if len(oldAccounts) != len(newAccounts) {
			return false
		}
		for name, oldValue := range oldAccounts {
			if name != account {
				if !reflect.DeepEqual(oldValue, newAccounts[name]) {
					return false
				}
				continue
			}
			oldAccount, newAccount := scmMap(oldValue), scmMap(newAccounts[name])
			if len(oldAccount) != len(newAccount) {
				return false
			}
			for field, oldField := range oldAccount {
				expected := oldField
				if field == "$AccountWide" {
					expected = updated
				}
				if !reflect.DeepEqual(expected, newAccount[field]) {
					return false
				}
			}
		}
	}
	return true
}
