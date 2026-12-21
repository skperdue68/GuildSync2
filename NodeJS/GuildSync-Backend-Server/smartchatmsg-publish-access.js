export function canPublishSmartChatMsg(claims,env=process.env){
 if(!claims||!['user','admin'].includes(claims.role)||claims.actual_role!=null&&!['user','admin'].includes(claims.actual_role)||claims.user_switch?.active||String(env.GUILDSYNC_SMARTCHATMSG_ENABLED).toLowerCase()!=='true')return false;
 const ids=String(env.GUILDSYNC_SMARTCHATMSG_PUBLISHER_IDS||'').split(',').map(s=>s.trim()).filter(Boolean);
 return ids.length>0&&ids.every(id=>/^[1-9][0-9]{0,31}$/.test(id))&&ids.includes(String(claims.sub));
}
