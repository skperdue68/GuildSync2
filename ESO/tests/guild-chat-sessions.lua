local function eq(a,b,label) assert(a==b, label .. ': expected '..tostring(b)..', got '..tostring(a)) end
EVENT_ADD_ON_LOADED=1
EVENT_CHAT_MESSAGE_CHANNEL=2
EVENT_PLAYER_ACTIVATED=3
EVENT_PLAYER_DEACTIVATED=4
for i=1,5 do _G['CHAT_CHANNEL_GUILD_'..i]=10+i; _G['CHAT_CHANNEL_OFFICER_'..i]=20+i end
local handlers, saved = {}, nil
local account, guild = '@Recorder', true
local reloadCalls=0
local function boot()
  handlers={}
  ReloadUI=function() reloadCalls=reloadCalls+1 end
  ZO_PreHook=function(name, callback)
    local original=_G[name]
    _G[name]=function(...) if not callback(...) then return original(...) end end
  end
  dofile('ESO/GuildSyncChat/GuildSyncChat.lua')
  handlers[EVENT_ADD_ON_LOADED](EVENT_ADD_ON_LOADED,'GuildSyncChat')
end
EVENT_MANAGER={RegisterForEvent=function(_,_,event,cb) handlers[event]=cb end,UnregisterForEvent=function(_,_,event) handlers[event]=nil end}
CHAT_ROUTER={AddSystemMessage=function() end}
SLASH_COMMANDS={}
GetTimeStamp=function() return 1700000000 end
GetWorldName=function() return 'NA Megaserver' end
GetDisplayName=function() return account end
GetGuildId=function(slot) return guild and slot==3 and 303 or 0 end
GetGuildName=function() return 'Alphabet Mafia' end
ZO_SavedVars={NewAccountWide=function(_,_,_,_,defaults) saved=saved or defaults; return saved end}
local function fire(event,...) assert(handlers[event], 'event registered: '..event); handlers[event](event,...) end
boot()
eq(#saved.messages,0,'addon load does not imply activation')
fire(EVENT_PLAYER_ACTIVATED,true)
eq(#saved.messages,1,'first activation starts recording')
local login=saved.messages[1]
eq(login.kind,'recorder_session','session kind')
eq(login.action,'login','login action')
eq(login.text,'logged in (chat recording started)','login text')
eq(login.sender,'@Recorder','local recording account')
eq(login.channel,'guild','session channel')
eq(login.timestamp,1700000000,'session timestamp')
assert(type(login.eventId)=='string' and #login.eventId<=128 and #login.eventId>0,'bounded event ID')
assert(type(login.sessionId)=='string' and #login.sessionId<=128 and #login.sessionId>0,'bounded session ID')
fire(EVENT_PLAYER_ACTIVATED,false)
eq(#saved.messages,1,'duplicate activation does not duplicate login')
fire(EVENT_CHAT_MESSAGE_CHANNEL,CHAT_CHANNEL_GUILD_3,'Toon','hello',false,'@Member')
eq(saved.messages[2].text,'hello','normal chat preserved')
eq(saved.messages[2].kind,nil,'normal chat has no session metadata')
fire(EVENT_PLAYER_DEACTIVATED)
eq(#saved.messages,3,'logout is present before next addon load or SavedVariables write')
local logout=saved.messages[3]
eq(logout.action,'logout','logout action')
eq(logout.text,'logged out (chat recording stopped)','logout text')
eq(logout.sessionId,login.sessionId,'logout belongs to active session')
assert(logout.eventId~=login.eventId,'actions have distinct IDs')
fire(EVENT_PLAYER_DEACTIVATED)
eq(#saved.messages,3,'only one pending logout')
fire(EVENT_PLAYER_ACTIVATED,false)
eq(#saved.messages,2,'zone activation removes this runtime pending logout')
fire(EVENT_PLAYER_DEACTIVATED)
local previousLogout=saved.messages[3]
boot()
eq(saved.messages[3],previousLogout,'new runtime preserves saved logout')
fire(EVENT_PLAYER_ACTIVATED,true)
eq(#saved.messages,4,'character switch records a new login')
assert(saved.messages[4].sessionId~=login.sessionId,'fast same-second switch gets a new session')
assert(saved.messages[4].eventId~=login.eventId,'fast same-second switch gets a new event')
local activeSession=saved.messages[4].sessionId
fire(EVENT_PLAYER_DEACTIVATED)
ReloadUI()
eq(reloadCalls,1,'reload original still invoked')
eq(#saved.messages,4,'reload cancels current pending logout')
fire(EVENT_PLAYER_DEACTIVATED)
eq(#saved.messages,4,'reload deactivation does not add logout')
boot()
fire(EVENT_PLAYER_ACTIVATED,true)
eq(#saved.messages,4,'reload does not create login regardless of initial flag')
fire(EVENT_PLAYER_DEACTIVATED)
eq(saved.messages[5].sessionId,activeSession,'reload reuses active session')
fire(EVENT_PLAYER_ACTIVATED,false)
eq(#saved.messages,4,'zone change after reload still cancels logout')
ReloadUI()
boot()
fire(EVENT_PLAYER_ACTIVATED,false)
eq(#saved.messages,4,'reload without deactivation does not create login')
for i=1,4 do fire(EVENT_PLAYER_DEACTIVATED); boot(); fire(EVENT_PLAYER_ACTIVATED,true) end
local ids={}
for _,row in ipairs(saved.messages) do if row.eventId then assert(not ids[row.eventId],'IDs unique across fast switches'); ids[row.eventId]=true end end
-- Counter rollover stays exact in Lua's number representation and persists in
-- this account/world's SavedVariables instead of retaining an unbounded map.
saved.recorderSession.counter=1000000000
local generation=saved.recorderSession.generation
fire(EVENT_PLAYER_DEACTIVATED); boot(); fire(EVENT_PLAYER_ACTIVATED,true)
eq(saved.recorderSession.counter,1,'bounded sequence rolls over')
eq(saved.recorderSession.generation,generation+1,'rollover advances generation')
while #saved.messages<1000 do saved.messages[#saved.messages+1]={sender='@Member',text='old'} end
local oldest=saved.messages[1]
fire(EVENT_PLAYER_DEACTIVATED)
eq(#saved.messages,1001,'one pending stop fits beyond archive cap')
eq(saved.messages[1001].action,'logout','newest logout retained at archive cap')
fire(EVENT_PLAYER_ACTIVATED,false)
eq(#saved.messages,1000,'zoning cancellation restores archive cap')
eq(saved.messages[1],oldest,'zoning does not evict oldest real record')
local secondOldest=saved.messages[2]
fire(EVENT_PLAYER_DEACTIVATED)
fire(EVENT_CHAT_MESSAGE_CHANNEL,CHAT_CHANNEL_GUILD_3,'Toon','during zone',false,'@Member')
eq(#saved.messages,1001,'real chat plus pending stop stays bounded')
fire(EVENT_PLAYER_ACTIVATED,false)
eq(#saved.messages,1000,'cancellation after chat restores archive cap')
eq(saved.messages[1],secondOldest,'real chat evicts exactly one oldest record')
eq(saved.messages[1000].text,'during zone','chat during zoning survives cancellation')
saved=nil; guild=false; boot(); fire(EVENT_PLAYER_ACTIVATED,true); fire(EVENT_PLAYER_DEACTIVATED)
eq(#saved.messages,0,'missing target guild skips session rows')
saved=nil; guild=true; account=''; boot(); fire(EVENT_PLAYER_ACTIVATED,true); fire(EVENT_PLAYER_DEACTIVATED)
eq(#saved.messages,0,'missing recording account skips session rows')
print('GuildSyncChat: recorder sessions, saved logout, zoning, reload and character switches passed')
