package main

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"strings"
	"time"
)

func (a *App) fetchSmartChatMsgCatalog(ctx context.Context, access SmartChatMsgAccess, token string) (SmartChatMsgCatalog, error) {
	var empty SmartChatMsgCatalog
	r := a.smartChatMsgRuntime()
	session, e := r.loadSession()
	if e != nil || session.Token != token {
		return empty, fmt.Errorf("account session changed")
	}
	request, e := http.NewRequestWithContext(ctx, http.MethodGet, strings.TrimRight(session.AuthServerURL, "/")+"/api/guildsync/smartchatmsg/catalog", nil)
	if e != nil {
		return empty, e
	}
	request.Header.Set("Authorization", "Bearer "+token)
	client := http.Client{Timeout: 8 * time.Second, CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}
	response, e := client.Do(request)
	if e != nil {
		return empty, e
	}
	defer response.Body.Close()
	data, e := io.ReadAll(io.LimitReader(response.Body, 2*1024*1024+1))
	if e != nil || len(data) > 2*1024*1024 || response.StatusCode != 200 {
		return empty, fmt.Errorf("published catalog unavailable")
	}
	var reply struct {
		OK      bool                `json:"ok"`
		Catalog SmartChatMsgCatalog `json:"catalog"`
	}
	decoder := json.NewDecoder(bytes.NewReader(data))
	decoder.UseNumber()
	if e = decoder.Decode(&reply); e != nil || !reply.OK || reply.Catalog.GuildID != access.GuildID || !scmRevision(reply.Catalog.Revision) {
		return empty, fmt.Errorf("invalid catalog identity/revision")
	}
	return reply.Catalog, nil
}

func (a *App) fetchSmartChatMsgRevision(ctx context.Context, access SmartChatMsgAccess) (scmRevisionInfo, error) {
	var empty scmRevisionInfo
	session, e := a.smartChatMsgRuntime().loadSession()
	if e != nil || session.Token != access.sessionToken {
		return empty, scmSyncAuthorizationError{}
	}
	request, e := http.NewRequestWithContext(ctx, http.MethodGet, strings.TrimRight(session.AuthServerURL, "/")+"/api/guildsync/smartchatmsg/revision", nil)
	if e != nil {
		return empty, e
	}
	request.Header.Set("Authorization", "Bearer "+session.Token)
	client := http.Client{Timeout: 8 * time.Second, CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}
	response, e := client.Do(request)
	if e != nil {
		return empty, fmt.Errorf("revision check unavailable")
	}
	defer response.Body.Close()
	if response.StatusCode == 401 || response.StatusCode == 403 {
		return empty, scmSyncAuthorizationError{}
	}
	data, e := io.ReadAll(io.LimitReader(response.Body, 65537))
	if e != nil || len(data) > 65536 || response.StatusCode != 200 {
		return empty, fmt.Errorf("revision check unavailable")
	}
	var reply struct {
		OK       bool            `json:"ok"`
		Revision scmRevisionInfo `json:"revision"`
	}
	if json.Unmarshal(data, &reply) != nil || !reply.OK || reply.Revision.GuildID != access.GuildID || !scmRevision(reply.Revision.Revision) || !reply.Revision.Exists && reply.Revision.Revision != "0" {
		return empty, fmt.Errorf("invalid revision response")
	}
	if reply.Revision.AccountContext == "" || reply.Revision.AccountContext != access.AccountContext {
		return empty, scmSyncAuthorizationError{}
	}
	return reply.Revision, nil
}
