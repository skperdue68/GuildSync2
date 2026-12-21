import {DEFAULT_MEMBERSHIP_DM} from './membership-dm-config.js';
import {GUILD_RANK_KEYS} from './guild-rank-access.js';
import {COMMUNITY_HIGHLIGHT_IDS} from './community-statistics.js';
// The cards the Discord bot can post, with the labels shown in the schedule editor.
// Membership and tenure cards stay panel-only, so they are deliberately absent.
export const HIGHLIGHT_SCHEDULE_CARDS=[
 {id:'all',label:'Entire listing'},
 {id:'overview',label:'Overview: member counts'},
 {id:'discord-busiest',label:'Busiest Discord Users'},
 {id:'discord-posts',label:'Most Discord Posts'},
 {id:'discord-reactions',label:'Most Discord Reactions Given'},
 {id:'tickets-biweekly',label:'Bi-Weekly ticket purchasers'},
 {id:'tickets-monthly',label:'50/50 ticket purchasers'},
 {id:'raffle-bonus',label:'Bonus tickets awarded'},
 {id:'raffle-spending',label:'Raffle spending, last 90 days'},
 {id:'trader-sales',label:'Market Moguls: trader gold earned'},
 {id:'trader-items',label:'Pack Mules: items sold'},
 {id:'trader-top-items',label:'Hot Cargo: best-selling items'},
 {id:'trader-member-buyers',label:'Guild Regulars: members buying'},
 {id:'trader-visitor-buyers',label:'Window Shoppers: visitors buying'}
];
const HIGHLIGHT_SCHEDULE_CARD_IDS=new Set(HIGHLIGHT_SCHEDULE_CARDS.map(card=>card.id));
// Only these operational settings may be displayed or overridden. Never accept arbitrary env keys.
const configurationHelp={
 "GUILDSYNC_MEMBERSHIP_DM_ENABLED": {section:"Sending",help:"Allows an officer to start or resume the alphabetical Discord membership DM campaign. Turning this on alone does not start a campaign. Pause it with /membership-dm pause; one DM already in flight may finish."},
 "GUILDSYNC_MEMBERSHIP_DM_REPEAT_DAYS": {section:"Sending",help:"Minimum whole days since a member’s last confirmed membership DM before another campaign may contact them. Defaults to 30 days. Recent contacts are skipped immediately; actual attempts are spaced by the minimum and maximum wait settings below."},
 "GUILDSYNC_MEMBERSHIP_DM_MIN_SECONDS": {section:"Sending",help:"Shortest random wait in seconds between membership DM attempts. Defaults to 600 (10 minutes). Saving a faster window also shortens a wait already in progress on the next bot poll. Very short waits risk Discord rate limits."},
 "GUILDSYNC_MEMBERSHIP_DM_MAX_SECONDS": {section:"Sending",help:"Longest random wait in seconds between membership DM attempts. Defaults to 900 (15 minutes) and must be at least the minimum."},
 "GUILDSYNC_MEMBERSHIP_DM_MESSAGE": {section:"Message",help:"Text sent above the four response buttons. Use {name} for the member’s current display name and {guild} for the Discord server name. A fixed notice explains that replies are forwarded to guild officers."},
 "GUILDSYNC_MEMBERSHIP_DM_DESTINATION_TYPE": {section:"Reply forwarding",help:"Choose whether membership responses go to a Discord channel in this server or directly to a Discord user. Configure the corresponding numeric destination ID below."},
 "GUILDSYNC_MEMBERSHIP_DM_DESTINATION_ID": {section:"Reply forwarding",help:"Numeric Discord channel or user ID receiving the response, sender identity, submitted ESO account and linking outcome. The bot must be able to send there. Failed forwarding is retained for retry."},
 "GUILDSYNC_MEMBERSHIP_DM_COMMUNITY_ROLE_ID": {section:"Community preference",help:"Optional numeric role ID added when a member chooses to remain on Discord without guild membership or without playing ESO. Blank records the preference without role changes. The bot needs Manage Roles and a higher role position."},
 "GUILDSYNC_VOICE_MUTE_ENABLED": {
  "section": "Access and permissions",
  "help": "Allows authenticated desktop users with an allowed Discord role to hold a shortcut to mute lower-ranked members in their current voice channel. Turning it off ends temporary sessions; confirmed moderator mutes remain."
 },
 "GUILDSYNC_VOICE_MUTE_ALLOWED_ROLE_IDS": {
  "section": "Access and permissions",
  "help": "Comma-separated Discord role names or numeric IDs allowed to request a channel mute, for example Kingpin, Consigliere. Names match case-insensitively; omit @. Blank permits nobody. Approved GuildSync Viewer, User or Admin access, or a standalone Discord voice login, is required."
 },
 "GUILDSYNC_VOICE_MUTE_RANK_ROLE_IDS": {
  "section": "Rank protection",
  "help": "Guild rank role names or numeric IDs from lowest to highest, separated by commas. Names match case-insensitively; omit @. Leave blank to discover Gangsters through Kingpin by name. Equal, higher and unknown ranks are never muted; decorative roles are ignored."
 },
 "GUILDSYNC_ONBOARDING_ENABLED": {
  "section": "Access and promotion",
  "help": "Turns member onboarding on or off. Only members joining after it is enabled are watched for a missing ESO link."
 },
 "GUILDSYNC_ONBOARDING_PROMOTION_ENABLED": {
  "section": "Access and promotion",
  "help": "Removes Gangsters from linked members. Adds Associates only when they have no higher guild role; existing higher roles are preserved."
 },
 "GUILDSYNC_ONBOARDING_PROMOTION_NOTIFY_ENABLED": {
  "section": "Access and promotion",
  "help": "Sends the linked member a promotion notification after onboarding processes their ESO link."
 },
 "GUILDSYNC_ONBOARDING_REMINDER_ENABLED": {
  "section": "Unlinked member reminders",
  "help": "Sends one reminder to a watched new member who still has no ESO link when the reminder delay expires."
 },
 "GUILDSYNC_ONBOARDING_REMINDER_HOURS": {
  "section": "Unlinked member reminders",
  "help": "Hours after joining before an unlinked new member receives their one-time reminder. This does not affect raffle reminders."
 },
 "GUILDSYNC_ONBOARDING_CHANNEL_ID": {
  "section": "Delivery and role matching",
  "help": "Discord channel used for onboarding notifications and reminders. Private threads are created here, with a public thread in the same channel as fallback."
 },
 "GUILDSYNC_ONBOARDING_NOTIFICATION_MODE": {
  "section": "Delivery and role matching",
  "help": "Chooses a private thread for the member or a message in the configured channel/thread. If private threads are unavailable, delivery falls back to a public thread in that channel."
 },
 "GUILDSYNC_ONBOARDING_GANGSTER_ROLE_ID": {
  "section": "Delivery and role matching",
  "help": "Role removed after an ESO link is created. Leave blank to discover the Gangsters role by name; use a role name or ID to select it explicitly. Names are case insensitive; omit @."
 },
 "GUILDSYNC_ONBOARDING_ASSOCIATE_ROLE_ID": {
  "section": "Delivery and role matching",
  "help": "Role granted to a linked Gangster who has no higher guild role. Leave blank to discover Associates by name, or supply its Discord role name or ID. Names are case insensitive; omit @."
 },
 "GUILDSYNC_ONBOARDING_PROMOTION_MESSAGE": {
  "section": "Member messages",
  "help": "Text sent after a member is linked and promoted. Use the placeholders below to include the member mention, ESO name, and role."
 },
 "GUILDSYNC_ONBOARDING_REMINDER_MESSAGE": {
  "section": "Member messages",
  "help": "Text sent once to an unlinked new member after the reminder delay. Include {mention} to ping the member and explain how to match their ESO name."
 },
 "GUILDSYNC_RAFFLE_ANNOUNCEMENTS_ENABLED": {
  "section": "Schedule and destination",
  "help": "Enables raffle announcements and scheduled raffle reminders. Archive notifications are controlled separately below."
 },
 "GUILDSYNC_RAFFLE_CHANNEL_ID": {
  "section": "Schedule and destination",
  "help": "Discord channel receiving raffle announcements and deadline reminders. Use the channel ID rather than its display name."
 },
 "GUILDSYNC_RAFFLE_INTERVAL_HOURS": {
  "section": "Schedule and destination",
  "help": "Hours between recurring raffle announcements while raffle sales are open. Suspended while purchase-triggered updates are enabled; the saved interval resumes when that option is disabled."
 },
 "GUILDSYNC_RAFFLE_ANNOUNCE_ON_PURCHASE": {
  "section": "Schedule and destination",
  "help": "Updates public raffle values when recorded ticket purchases change. While enabled, recurring interval and prize milestone announcements are suspended; disabling restores those saved settings. Bonus and sales-closing deadline reminders remain separate."
 },
 "GUILDSYNC_RAFFLE_BIWEEKLY_THRESHOLD": {
  "section": "Prize milestones",
  "help": "Gold interval used for Bi-Weekly raffle prize milestone announcements. Suspended while purchase-triggered updates are enabled; this saved threshold resumes when that option is disabled."
 },
 "GUILDSYNC_RAFFLE_MONTHLY_THRESHOLD": {
  "section": "Prize milestones",
  "help": "Gold interval used for 50/50 raffle prize milestone announcements. Suspended while purchase-triggered updates are enabled; this saved threshold resumes when that option is disabled."
 },
 "GUILDSYNC_RAFFLE_BONUS_REMINDER_HOURS": {
  "section": "Deadline reminders",
  "help": "Hours before a bonus deadline to send a reminder. Enter one or more positive hours separated by commas, such as 24, 1. This does not change bonus eligibility."
 },
 "GUILDSYNC_RAFFLE_SALES_CLOSE_REMINDER_HOURS": {
  "section": "Deadline reminders",
  "help": "Hours before raffle sales close to send a reminder. Enter one or more positive hours separated by commas; this does not change the raffle draw date."
 },
 "GUILDSYNC_RAFFLE_ARCHIVE_ANNOUNCEMENTS_ENABLED": {
  "section": "",
  "help": "Posts a notification with archive and working-sheet links after a raffle archive completes. This does not enable or disable archiving itself."
 },
 "GUILDSYNC_RAFFLE_ARCHIVE_CHANNEL_IDS": {
  "section": "",
  "help": "Discord channels or threads receiving archive notifications. Enter their IDs separated by commas."
 },
 "GUILDSYNC_GOOGLE_SHEETS_ENABLED": {
  "section": "",
  "help": "Enables ordinary automatic writes of eligible raffle purchases to the working spreadsheet. Purchases continue to be recorded in the database when disabled."
 },
 "GUILDSYNC_GOOGLE_SHEETS_ROLLOVER_ENABLED": {
  "section": "",
  "help": "Enables scheduled archive/reset and reload after a raffle ends. This is separate from ordinary spreadsheet writes and manual archive commands."
 },
 "GUILDSYNC_GOOGLE_SHEETS_ROLLOVER_DELAY_HOURS": {
  "section": "",
  "help": "Hours after the raffle ends before automatic rollover can archive, reset, and reload the working raffle sheets."
 },
 "GUILDSYNC_DEPOSIT_MAIL_BONUS_NUDGE_ENABLED": {
  "section": "",
  "help": "Sends the early-purchase nudge on a receipt when a raffle has bonuses and the purchase missed a higher percentage. The nudge names the percentage and its deadline, and each member receives it at most once per raffle. Turn it off to stop the footer without changing how bonus tickets are earned or mailed."
 },
 "GUILDSYNC_COMMUNITY_TRADER_WINDOW": {
  "section": "",
  "help": "Time base for the Market Moguls and Pack Mules trader cards. Raffle counts the same 50/50 span the two buyer cards use, from the previous draw to this raffle's draw; 14 days counts back from each refresh. The two buyer cards always follow the raffle."
 },
 "GUILDSYNC_COMMUNITY_TRADER_TOP_LIMIT": {
  "section": "",
  "help": "Entries listed on each guild trader card, from 1 to 25. Members are listed on the seller and buyer cards; Hot Cargo lists items. The default is the top 5. Other highlights keep their own size."
 },
 "GUILDSYNC_COMMUNITY_TRADER_GOLD_VISIBILITY": {
  "section": "",
  "help": "Who sees gold amounts on the trader cards. Users shows them to approved users and admins and withholds them from read-only viewers; Admins shows them only to admins; Never withholds them from everyone. Unrecognised roles and the Discord bot never receive amounts."
 },
 "GUILDSYNC_COMMUNITY_HIDDEN_HIGHLIGHTS": {
  "section": "",
  "help": "Card ids to remove from Community Highlights, comma separated, for example trader-visitor-buyers,guild-joins. Blank shows every card. Valid ids: guild-joins, discord-joins, longest-member, newest-member, discord-busiest, discord-posts, discord-reactions, tickets-biweekly, tickets-monthly, raffle-bonus, raffle-spending, trader-sales, trader-items, trader-top-items, trader-member-buyers, trader-visitor-buyers."
 },
 "GUILDSYNC_HIGHLIGHTS_ENABLED": {
  "section": "Scheduling",
  "help": "Master switch for automatic public highlight posts. Nothing is posted on its own unless this is on and an enabled schedule below is due. Manual /highlights is unaffected. Defaults off."
 },
 "GUILDSYNC_HIGHLIGHTS_SCHEDULES": {
  "section": "Scheduling",
  "help": "Per-channel posting times. Each row picks a channel, one card or the entire listing, and a daily, weekly or monthly time in Eastern Time (EST/EDT). A new, edited or newly enabled schedule starts with its next occurrence; leave empty for no automatic posts."
 },
 "GUILDSYNC_HIGHLIGHTS_MOVEMENT_ENABLED": {
  "section": "Movement",
  "help": "Adds NEW, up and down markers to ranked cards, comparing each card with the last time it was posted publicly in that channel. The card also shows the Eastern date and time the comparison starts from. First posts and new raffle periods establish a fresh baseline."
 },
 "GUILDSYNC_COMMUNITY_BUYER_RAFFLE_LINGER_HOURS": {
  "section": "",
  "help": "Hours a closed 50/50 raffle stays on the Guild Regulars and Window Shoppers cards after its draw so its buyer standings can still be quoted. After that, the next community statistics refresh shows the new raffle. A draw is one hour after ticket sales close. Set 0 to switch at the draw itself. The default is 1 hour; enter 0 to 168."
 },
 "GUILDSYNC_FUNDRAISING_ENABLED": {
  "section": "Weekly refresh",
  "help": "Reads the auction and Fishing For The Guild Google Sheets for the Guild Fundraising section of Reports. The startup read fills the report; each workbook then refreshes on its own day and time below, and an admin can refresh both on demand from Reports."
 },
 "GUILDSYNC_FUNDRAISING_AUCTION_REFRESH_DAY": {
  "section": "Weekly refresh",
  "help": "Weekday the auction workbook is read again. Choose Off to refresh it only from the Reports page. Auctions are still being scheduled, so this starts on the same slot as FFTG."
 },
 "GUILDSYNC_FUNDRAISING_AUCTION_REFRESH_TIME": {
  "section": "Weekly refresh",
  "help": "Time of day in Eastern time for the auction refresh, written as 24-hour HH:MM. Daylight saving time is handled automatically. The default is 00:00, which is midnight at the start of the chosen day."
 },
 "GUILDSYNC_FUNDRAISING_FFTG_REFRESH_DAY": {
  "section": "Weekly refresh",
  "help": "Weekday the FFTG workbook is read again. FFTG runs on Sunday, so Monday is the default and picks up Sunday's event. Choose Off to refresh it only from the Reports page."
 },
 "GUILDSYNC_FUNDRAISING_FFTG_REFRESH_TIME": {
  "section": "Weekly refresh",
  "help": "Time of day in Eastern time for the FFTG refresh, written as 24-hour HH:MM. Daylight saving time is handled automatically. The default is 00:00, which is midnight at the start of the chosen day."
 },
 "GUILDSYNC_SHEETS_NOTIFY_DEBOUNCE_MINUTES": {
  "section": "Sheet edit notifications",
  "help": "How long GuildSync waits after the auction or FFTG workbook reports an edit before reading the changed worksheets. Every further edit restarts the wait, and edits to several worksheets in the same workbook are read together when it expires. 1-1440 minutes; 15 is the default."
 },
 "GUILDSYNC_DEPOSIT_MAIL_SUBJECT_TEMPLATE": {
  "section": "",
  "help": "Subject used for ESO raffle deposit receipt mail. Use the placeholders below to include purchase or raffle details."
 },
 "GUILDSYNC_DEPOSIT_MAIL_BODY_TEMPLATE": {
  "section": "",
  "help": "Body used for ESO raffle deposit receipt mail. {bonus_note_block} is the built-in combined section: the bonus deadline, percentage, bonus tickets, total, the rest of the bonus schedule and any note, with one blank line above the transaction ID whether or not those lines are present. {bonus_block} adds the bonus details alone; a missing bonus block is appended automatically. {bonus_upsell} adds the early-purchase nudge when the raffle has bonuses and the purchase missed a higher bonus percentage; it names that percentage and its deadline, and it is appended at the bottom of the body when the template omits it."
 },
 "GUILDSYNC_GUILD_CHAT_MIN_RANK": {
  "section": "Who can see it",
  "help": "Hides the Guild Chat tab from approved members below this ESO guild rank. Everyone shows it to every approved account. The rank is the highest of the member's linked active roster ranks and any matching Discord rank role. The chat archive is a separate public site, so this hides the tab rather than the site itself."
 },
 "GUILDSYNC_BANKING_OTHER_MIN_RANK": {
  "section": "Who can see it",
  "help": "Hides the Other deposits card and section on Bank Deposits / Raffle Tickets from approved members below this ESO guild rank. Everyone shows it to every approved account. The rank is the highest of the member's linked active roster ranks and any matching Discord rank role. Bi-Weekly and 50/50 deposits are unaffected."
 },
 "GUILDSYNC_DESKTOP_HELP_SOURCE": {
  "section": "Help",
  "help": "Chooses how the desktop client shows the user manual. Bundled opens the copy installed with the client, so a help update ships with a new client release. Online opens this server's /manual/ pages, so help changes when the server is updated. The client falls back to its bundled copy when the server cannot be reached."
 }
};
const define=(owner,group,key,label,type,defaultValue,extra={})=>({owner,group,key,label,type,defaultValue,...configurationHelp[key],...extra});
const onboarding=(key,label,type,value,extra)=>define('bot','Member onboarding','GUILDSYNC_ONBOARDING_'+key,label,type,value,extra);
const raffle=(key,label,type,value,extra)=>define('bot','Raffle announcements','GUILDSYNC_RAFFLE_'+key,label,type,value,extra);
export const configurationCatalog=[
 define('backend','Discord membership DMs','GUILDSYNC_MEMBERSHIP_DM_ENABLED','Enable officer-initiated membership DMs','boolean',false),
 define('backend','Discord membership DMs','GUILDSYNC_MEMBERSHIP_DM_REPEAT_DAYS','Minimum days between membership DMs','number',30,{min:1,max:365}),
 define('backend','Discord membership DMs','GUILDSYNC_MEMBERSHIP_DM_MIN_SECONDS','Shortest wait between membership DMs (seconds)','number',600,{min:10,max:86400}),
 define('backend','Discord membership DMs','GUILDSYNC_MEMBERSHIP_DM_MAX_SECONDS','Longest wait between membership DMs (seconds)','number',900,{min:10,max:86400}),
 define('backend','Discord membership DMs','GUILDSYNC_MEMBERSHIP_DM_MESSAGE','Membership DM message','template',DEFAULT_MEMBERSHIP_DM,{placeholders:['name','guild','suggested_link'],maxLength:1500}),
 define('backend','Discord membership DMs','GUILDSYNC_MEMBERSHIP_DM_DESTINATION_TYPE','Forward replies to','select','channel',{options:['channel','user']}),
 define('backend','Discord membership DMs','GUILDSYNC_MEMBERSHIP_DM_DESTINATION_ID','Reply destination user or channel ID','id',''),
 define('backend','Discord membership DMs','GUILDSYNC_MEMBERSHIP_DM_COMMUNITY_ROLE_ID','Optional community role ID','id',''),
 define('bot','Voice channel mute','GUILDSYNC_VOICE_MUTE_ENABLED','Enable voice channel hotkey mute','boolean',false),
 define('bot','Voice channel mute','GUILDSYNC_VOICE_MUTE_ALLOWED_ROLE_IDS','Allowed requester roles (names or IDs, comma separated)','roles',''),
 define('bot','Voice channel mute','GUILDSYNC_VOICE_MUTE_RANK_ROLE_IDS','Guild rank roles (names or IDs, lowest to highest)','roles',''),
 onboarding('ENABLED','Enable member onboarding','boolean',false),
 onboarding('PROMOTION_ENABLED','Promote linked Gangsters to Associates','boolean',true),
 onboarding('PROMOTION_NOTIFY_ENABLED','Notify members after promotion','boolean',true),
 onboarding('REMINDER_ENABLED','Send unlinked member reminders','boolean',true),
 onboarding('REMINDER_HOURS','Reminder delay (hours)','number',24,{min:0.01,max:8760}),
 onboarding('CHANNEL_ID','Notification channel ID','id',''),
 onboarding('NOTIFICATION_MODE','Notification delivery','select','private_thread',{options:['private_thread','channel']}),
 onboarding('GANGSTER_ROLE_ID','Gangsters role name or ID (blank: discover by name)','role',''),
 onboarding('ASSOCIATE_ROLE_ID','Associates role name or ID (blank: discover by name)','role',''),
 onboarding('PROMOTION_MESSAGE','Promotion message','template','{mention}, your Discord account is now linked to ESO account **{eso_name}**. You have been promoted to {associate_role} and should now have full server access.',{placeholders:['mention','eso_name','associate_role','hours'],maxLength:1800}),
 onboarding('REMINDER_MESSAGE','Unlinked member reminder','template','{mention}, please update your Discord server nickname to match your ESO account name so GuildSync can link your accounts and grant full server access.',{placeholders:['mention','eso_name','associate_role','hours'],maxLength:1800}),
 raffle('ANNOUNCEMENTS_ENABLED','Enable raffle announcements','boolean',true),
 raffle('CHANNEL_ID','Raffle announcement channel ID','id',''),
 raffle('INTERVAL_HOURS','Announcement interval (hours)','number',48,{min:0.01,max:8760}),
 raffle('ANNOUNCE_ON_PURCHASE','Update raffle values when ticket purchases are recorded','boolean',false),
 raffle('BIWEEKLY_THRESHOLD','Bi-Weekly prize milestone (gold)','number',200000,{min:1,max:1000000000000}),
 raffle('MONTHLY_THRESHOLD','50/50 prize milestone (gold)','number',500000,{min:1,max:1000000000000}),
 raffle('BONUS_REMINDER_HOURS','Bonus reminder lead hours (comma separated)','hours','1'),
 raffle('SALES_CLOSE_REMINDER_HOURS','Sales closing reminder lead hours (comma separated)','hours','2'),
 define('bot','Archive notifications','GUILDSYNC_RAFFLE_ARCHIVE_ANNOUNCEMENTS_ENABLED','Enable archive notifications','boolean',true),
 define('bot','Archive notifications','GUILDSYNC_RAFFLE_ARCHIVE_CHANNEL_IDS','Archive notification channel IDs (comma separated)','ids',''),
 define('backend','Spreadsheet automation','GUILDSYNC_GOOGLE_SHEETS_ENABLED','Enable ordinary spreadsheet writes','boolean',false),
 define('backend','Spreadsheet automation','GUILDSYNC_GOOGLE_SHEETS_ROLLOVER_ENABLED','Enable automatic raffle rollover','boolean',false),
 define('backend','Spreadsheet automation','GUILDSYNC_GOOGLE_SHEETS_ROLLOVER_DELAY_HOURS','Rollover delay (hours)','number',4,{min:0,max:8760}),
 define('backend','Community highlights','GUILDSYNC_COMMUNITY_BUYER_RAFFLE_LINGER_HOURS','Keep a closed 50/50 raffle on the buyer cards (hours)','number',1,{min:0,max:168}),
 define('backend','Community highlights','GUILDSYNC_COMMUNITY_TRADER_WINDOW','Trader card time base','select','raffle',{options:['raffle','14 days']}),
 define('backend','Community highlights','GUILDSYNC_COMMUNITY_TRADER_TOP_LIMIT','Entries listed per trader card','number',5,{min:1,max:25}),
 define('backend','Community highlights','GUILDSYNC_COMMUNITY_TRADER_GOLD_VISIBILITY','Who sees trader gold','select','user',{options:['user','admin','never']}),
 define('backend','Community highlights','GUILDSYNC_COMMUNITY_HIDDEN_HIGHLIGHTS','Hidden highlight cards (ids, comma separated)','cards',''),
 define('backend','Guild fundraising','GUILDSYNC_FUNDRAISING_ENABLED','Enable the auction and FFTG report','boolean',true),
 define('backend','Guild fundraising','GUILDSYNC_FUNDRAISING_AUCTION_REFRESH_DAY','Auction sheet refresh day','select','Monday',{options:['Off','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday','Sunday']}),
 define('backend','Guild fundraising','GUILDSYNC_FUNDRAISING_AUCTION_REFRESH_TIME','Auction sheet refresh time (Eastern)','time','00:00'),
 define('backend','Guild fundraising','GUILDSYNC_FUNDRAISING_FFTG_REFRESH_DAY','FFTG sheet refresh day','select','Monday',{options:['Off','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday','Sunday']}),
 define('backend','Guild fundraising','GUILDSYNC_FUNDRAISING_FFTG_REFRESH_TIME','FFTG sheet refresh time (Eastern)','time','00:00'),
 define('backend','Guild fundraising','GUILDSYNC_SHEETS_NOTIFY_DEBOUNCE_MINUTES','Minutes to wait after a sheet edit','number',15,{min:1,max:1440}),
 define('bot','Community highlights','GUILDSYNC_HIGHLIGHTS_ENABLED','Enable automatic highlight posts','boolean',false),
 define('bot','Community highlights','GUILDSYNC_HIGHLIGHTS_SCHEDULES','Highlight posting schedules','schedules','[]',{cardOptions:HIGHLIGHT_SCHEDULE_CARDS}),
 define('bot','Community highlights','GUILDSYNC_HIGHLIGHTS_MOVEMENT_ENABLED','Show ranking movement on posted cards','boolean',false),
 define('backend','Receipt messages','GUILDSYNC_DEPOSIT_MAIL_BONUS_NUDGE_ENABLED','Send the early-purchase nudge','boolean',true),
 define('backend','Access and visibility','GUILDSYNC_GUILD_CHAT_MIN_RANK','Minimum guild rank to see Guild Chat','select','everyone',{options:['everyone',...GUILD_RANK_KEYS]}),
 define('backend','Access and visibility','GUILDSYNC_BANKING_OTHER_MIN_RANK','Minimum guild rank to see Other deposits','select','everyone',{options:['everyone',...GUILD_RANK_KEYS]}),
 define('backend','SmartChatMsg integration','GUILDSYNC_SMARTCHATMSG_ENABLED','Enable SmartChatMsg integration','boolean',false,{help:'Allows approved clients to check availability for this backend’s bound ESO guild. The published database is authoritative; designated officers/admins publish and local enabled/disabled choices remain local. Server connection credentials must be configured in the backend environment. Desktop updates require local file-access opt-in and either reviewed manual Apply or a separate automatic subscription. Both use the same verified write path and require ESO to be closed. Automatic distribution checks revisions and never uploads subscriber edits.'}),
 define('backend','SmartChatMsg integration','GUILDSYNC_SMARTCHATMSG_PUBLISHER_IDS','Designated officer/admin Discord IDs','ids','',{help:'Comma-separated Discord account IDs explicitly authorized to publish shared SmartChatMsg definitions. Starts empty: no one can publish, including administrators, until designated here. Each account must currently have approved User or Admin access and use its own account. Viewer and switched-account publishing are denied. Local enabled/disabled choices are never published.'}),
 define('backend','Desktop client','GUILDSYNC_DESKTOP_HELP_SOURCE','Desktop help source','select','bundled',{options:['bundled','online']}),
define('backend','Receipt messages','GUILDSYNC_DEPOSIT_MAIL_SUBJECT_TEMPLATE','Receipt subject','template','Raffle ticket deposit received',{maxLength:200,placeholders:['recipient','amount','ticket_quantity','event_id','related_transaction_id','ticket_type','ticket_type_raw','transaction_type','account_name','display_name','deposit_amount','raw_amount','raw_deposit_amount','tickets','purchased_tickets','gold_cost','raw_ticket_gold_cost','raw_gold_cost','purchase_date','data_source','event_datetime','event_timestamp','raffle_datetime_eastern','raffle_date_time_eastern','raffle_datetime','mail_request_id','mail_batch_id','ticket_gold_cost','bonus_percent','bonus_tickets','total_tickets','bonus_deadline','bonus_label','bonus_schedule','bonus_block','bonus_note_block','bonus_upsell','bonus_upsell_tickets','bonus_upsell_deadline','note','note_block']}),
 define('backend','Receipt messages','GUILDSYNC_DEPOSIT_MAIL_BODY_TEMPLATE','Receipt body','template','Hi {recipient},\n\nThank you for supporting Alphabet Mafia!\n\nWe received your guild bank deposit of {amount} gold.\nTicket Credit Earned: {ticket_quantity}\n{bonus_note_block}\nTransaction ID: {event_id}\n\n-- Alphabet Mafia',{maxLength:10000,placeholders:['recipient','amount','ticket_quantity','event_id','related_transaction_id','ticket_type','ticket_type_raw','transaction_type','account_name','display_name','deposit_amount','raw_amount','raw_deposit_amount','tickets','purchased_tickets','gold_cost','raw_ticket_gold_cost','raw_gold_cost','purchase_date','data_source','event_datetime','event_timestamp','raffle_datetime_eastern','raffle_date_time_eastern','raffle_datetime','mail_request_id','mail_batch_id','ticket_gold_cost','bonus_percent','bonus_tickets','total_tickets','bonus_deadline','bonus_label','bonus_schedule','bonus_block','bonus_note_block','bonus_upsell','bonus_upsell_tickets','bonus_upsell_deadline','note','note_block']})
 ,define('backend','System diagnostics','SYSTEM_LOG_ENABLED','Collect centralized logs','boolean',true,{surface:'diagnostics',section:'Logging',restartRequired:false,applyNote:'Applies live. Turning collection off flushes queued entries first.',help:'Stores backend and Discord bot log entries in the GuildSync database for the System Logs viewer. Console output can stay enabled independently.'}),
 define('backend','System diagnostics','SYSTEM_LOG_LEVEL','Minimum stored severity','select','INFO',{surface:'diagnostics',section:'Logging',restartRequired:false,applyNote:'Applies live to new entries; existing rows are unchanged.',options:['TRACE','DEBUG','INFO','WARN','ERROR','FATAL'],help:'Entries below this severity are not stored centrally. Producers never send below their own configured level, so a lower stored level cannot recover entries the producer did not emit.'}),
 define('backend','System diagnostics','SYSTEM_LOG_BACKEND_LEVEL','Backend stored severity override','select','INHERIT',{surface:'diagnostics',section:'Logging',restartRequired:false,applyNote:'Applies live to new backend entries.',options:['INHERIT','TRACE','DEBUG','INFO','WARN','ERROR','FATAL'],help:'Optional per-service minimum for the backend. INHERIT uses the minimum stored severity above.'}),
 define('backend','System diagnostics','SYSTEM_LOG_BOT_LEVEL','Discord bot stored severity override','select','INHERIT',{surface:'diagnostics',section:'Logging',restartRequired:false,applyNote:'Applies live; the bot receives the setting over its authenticated connection.',options:['INHERIT','TRACE','DEBUG','INFO','WARN','ERROR','FATAL'],help:'Optional per-service minimum for the Discord bot. INHERIT uses the minimum stored severity above.'}),
 define('backend','System diagnostics','SYSTEM_LOG_RETENTION_DAYS','Log retention (days)','number',30,{surface:'diagnostics',section:'Logging',restartRequired:false,applyNote:'Applies at the next retention pass.',min:1,max:365,help:'Stored entries older than this many days are removed by the automatic and manual retention cleanup. Audit records are kept separately.'}),
 define('backend','System diagnostics','SYSTEM_LOG_MAX_ROWS','Maximum database log entries','number',500000,{surface:'diagnostics',section:'Logging',restartRequired:false,applyNote:'Applies at the next retention pass; the oldest rows are removed first.',min:100,max:5000000,help:'Caps table growth. Higher values use more database storage and can make exports slower.'}),
 define('backend','System diagnostics','SYSTEM_LOG_LIVE_ENABLED','Enable live log streaming','boolean',true,{surface:'diagnostics',section:'Logging',restartRequired:false,applyNote:'Applies live to new connections and subscriptions.',help:'Allows administrators to follow new entries in the System Logs viewer. Historical search and exports remain available when disabled.'}),
 define('backend','System diagnostics','SYSTEM_LOG_CONSOLE_ENABLED','Preserve console output','boolean',true,{surface:'diagnostics',section:'Logging',restartRequired:false,applyNote:'Applies live to new entries.',help:'Keeps writing log lines to the service console or host log collector in addition to central storage.'}),
 define('backend','System diagnostics','SYSTEM_LOG_BATCH_SIZE','Database batch size','number',100,{surface:'diagnostics',section:'Logging',restartRequired:false,applyNote:'Applies live to the next queue flush.',min:1,max:500,help:'Maximum entries written in one database batch. Larger batches reduce round trips but hold a bigger write longer.'}),
 define('backend','System diagnostics','SYSTEM_LOG_FLUSH_INTERVAL_MS','Database flush interval (ms)','number',1000,{surface:'diagnostics',section:'Logging',restartRequired:false,applyNote:'Applies live; the flush timer restarts with the new interval.',min:100,max:60000,help:'How often queued entries are sent to the database. Shorter intervals increase database load.'}),
 define('backend','System diagnostics','SYSTEM_LOG_QUEUE_LIMIT','Maximum pending log entries','number',1000,{surface:'diagnostics',section:'Logging',restartRequired:false,applyNote:'Applies live to newly queued entries.',min:1,max:10000,help:'In-memory queue cap. When the database is unavailable, additional entries are dropped rather than consuming unbounded memory; local fallback logging can still preserve them.'}),
 define('backend','System diagnostics','SYSTEM_LOG_FILE_FALLBACK','Local fallback logging','boolean',true,{surface:'diagnostics',section:'Logging',restartRequired:false,applyNote:'Applies live to the next queue flush.',help:'Writes entries to a bounded local file queue when the database cannot accept them, then replays them after reconnection.'}),
 define('backend','System diagnostics','SYSTEM_LOG_FALLBACK_MAX_BYTES','Maximum fallback storage (bytes)','number',5242880,{surface:'diagnostics',section:'Logging',restartRequired:false,applyNote:'Applies live; the oldest fallback files are removed as needed.',min:32768,max:268435456,help:'Total disk budget for fallback log files. The oldest files are removed first when the budget is reached. Each file is also capped by SYSTEM_LOG_FALLBACK_FILE_BYTES.'}),
 define('backend','System diagnostics','SYSTEM_LOG_FALLBACK_RETENTION_DAYS','Fallback retention (days)','number',30,{surface:'diagnostics',section:'Logging',restartRequired:false,applyNote:'Applies at the next fallback write or status check.',min:1,max:365,help:'Fallback files older than this are removed so a long outage cannot leave stale local data indefinitely.'}),
 define('backend','System diagnostics','SYSTEM_HEALTH_HEARTBEAT_INTERVAL_SECONDS','Heartbeat interval (seconds)','number',15,{surface:'diagnostics',section:'Health monitoring',restartRequired:false,applyNote:'Applies live; the backend and connected bot restart their heartbeat timers.',min:5,max:300,help:'How often each service publishes a health snapshot. Shorter intervals give faster detection at the cost of more database and socket traffic.'}),
 define('backend','System diagnostics','SYSTEM_HEALTH_STALE_SECONDS','Stale heartbeat threshold (seconds)','number',45,{surface:'diagnostics',section:'Health monitoring',restartRequired:false,applyNote:'Applies live to status calculation.',min:10,max:3600,help:'A service whose last heartbeat is older than this is shown as stale. It must be at least twice the heartbeat interval.'}),
 define('backend','System diagnostics','SYSTEM_HEALTH_UNREACHABLE_SECONDS','Unreachable threshold (seconds)','number',90,{surface:'diagnostics',section:'Health monitoring',restartRequired:false,applyNote:'Applies live to status calculation.',min:15,max:7200,help:'A service with no heartbeat for this long is shown as unreachable. It must be longer than the stale threshold plus one heartbeat interval.'}),
 define('backend','System diagnostics','SYSTEM_HEALTH_DESKTOP_RETENTION_SECONDS','Disconnected desktop retention (seconds)','number',300,{surface:'diagnostics',section:'Health monitoring',restartRequired:false,applyNote:'Applies live to the next registry cleanup.',min:30,max:86400,help:'How long a disconnected desktop client stays in the instance list before it is removed. Every launch registers a new instance, so older rows are kept only long enough to show the disconnect.'}),
 define('backend','System diagnostics','SYSTEM_HEALTH_DB_CHECK_INTERVAL_SECONDS','Database health check interval (seconds)','number',30,{surface:'diagnostics',section:'Health monitoring',restartRequired:false,applyNote:'Applies live; the database check timer restarts.',min:10,max:3600,help:'How often GuildSync probes the database and persists the current health snapshot.'}),
 define('backend','System diagnostics','SYSTEM_HEALTH_HISTORY_RETENTION_DAYS','Health history retention (days)','number',30,{surface:'diagnostics',section:'Health monitoring',restartRequired:false,applyNote:'Applies at the next health cleanup.',min:1,max:365,help:'How long service state changes and snapshots are kept in health history.'}),
 define('backend','System diagnostics','SYSTEM_HEALTH_OPTIONAL_COMPONENTS_ENABLED','Monitor optional components','boolean',true,{surface:'diagnostics',section:'Health monitoring',restartRequired:false,applyNote:'Applies live to the next health evaluation.',help:'Includes optional sync workers and spreadsheet jobs in overall health. Core backend, API, database, logging and health-history monitoring always remain active.'})
];
const byKey=new Map(configurationCatalog.map(item=>[item.key,item]));
const recordKey='admin_configuration';
function typed(item,value){
 if(item.type==='boolean'){if(value===true||typeof value==='string'&&value.trim().toLowerCase()==='true')return true;if(value===false||typeof value==='string'&&value.trim().toLowerCase()==='false')return false;throw Error(item.label+' must be true or false.');}
 if(item.type==='number'){const n=Number(value);if(String(value).trim()===''||!Number.isFinite(n)||n<item.min||n>item.max || (item.key.endsWith('DELAY_HOURS')&&!Number.isSafeInteger(n*3600)))throw Error(item.label+' is outside its allowed range.');if(item.key.endsWith('THRESHOLD')&&!Number.isSafeInteger(n))throw Error(item.label+' must be a whole number.');
 if(item.key.endsWith('_SECONDS')&&!Number.isSafeInteger(n))throw Error(item.label+' must be whole seconds.');return n;}
 if(item.type==='schedules'){
  const raw=typeof value==='string'?value:JSON.stringify(value??[]);
  let list;try{list=JSON.parse(raw||'[]');}catch{throw Error(item.label+' must contain valid schedule data.');}
  if(!Array.isArray(list))throw Error(item.label+' must contain a list of schedules.');
  if(list.length>50)throw Error(item.label+' can hold at most 50 schedules.');
  const ids=new Set(),identities=new Set(),clean=list.map(entry=>{
   if(!entry||typeof entry!=='object'||Array.isArray(entry))throw Error(item.label+' has an invalid schedule row.');
   const id=String(entry.id||'').trim();
   if(!/^[a-z0-9][a-z0-9-]{0,39}$/.test(id))throw Error(item.label+' has an invalid schedule id.');
   if(ids.has(id))throw Error(item.label+' has a duplicate schedule id.');
   ids.add(id);
   const channelId=String(entry.channelId||'').trim();
   if(!/^[1-9]\d{0,31}$/.test(channelId))throw Error(item.label+' needs a Discord channel ID on every row.');
   const card=String(entry.card||'').trim().toLowerCase();
   if(!HIGHLIGHT_SCHEDULE_CARD_IDS.has(card))throw Error(item.label+' has an unknown card on a row.');
   const frequency=['daily','weekly','monthly'].includes(entry.frequency)?entry.frequency:null;
   if(!frequency)throw Error(item.label+' needs a daily, weekly or monthly frequency on every row.');
   const time=String(entry.time||'').trim();
   if(!/^([01]\d|2[0-3]):[0-5]\d$/.test(time))throw Error(item.label+' needs a 24-hour Eastern time on every row.');
   const enabled=!(entry.enabled===false||String(entry.enabled??'').trim().toLowerCase()==='false');
   const schedule={id,enabled,channelId,card,frequency,time};
   if(frequency==='weekly'){
    const weekdays=[...new Set((Array.isArray(entry.weekdays)?entry.weekdays:[]).map(Number))].sort((a,b)=>a-b);
    if(!weekdays.length||weekdays.some(day=>!Number.isInteger(day)||day<0||day>6))throw Error(item.label+' needs one or more weekdays for a weekly row.');
    schedule.weekdays=weekdays;
   }
   if(frequency==='monthly'){
    const dayOfMonth=Number(entry.dayOfMonth);
    if(!Number.isInteger(dayOfMonth)||dayOfMonth<1||dayOfMonth>31)throw Error(item.label+' needs a day of the month for a monthly row.');
    schedule.dayOfMonth=dayOfMonth;
   }
   const identity=JSON.stringify([channelId,card,frequency,time,schedule.weekdays||[],schedule.dayOfMonth||null]);
   if(identities.has(identity))throw Error(item.label+' has two schedules for the same channel, card and time.');
   identities.add(identity);
   return schedule;
  });
  // Two different rows can still fire the same card at the same moment: all plus
  // one card, daily plus weekly, or weekly ranges that share a weekday. Reject the
  // overlap here so the scheduler cannot post that card twice in one minute.
  const cardsOverlap=(a,b)=>a.card==='all'||b.card==='all'||a.card===b.card;
  const schedulesOverlap=(a,b)=>{
   if(a.channelId!==b.channelId||a.time!==b.time||!cardsOverlap(a,b))return false;
   if(a.frequency==='daily'||b.frequency==='daily')return true;
   if(a.frequency==='weekly'&&b.frequency==='weekly')return a.weekdays.some(day=>b.weekdays.includes(day));
   if(a.frequency==='monthly'&&b.frequency==='monthly')return a.dayOfMonth===b.dayOfMonth;
   return true;
  };
  for(let i=0;i<clean.length;i++)for(let j=i+1;j<clean.length;j++){
   if(schedulesOverlap(clean[i],clean[j]))throw Error(item.label+' has schedules that would post the same card at the same time.');
  }
  return JSON.stringify(clean);
 }
 if(typeof value!=='string')throw Error(item.label+' must be text.');
 const text=item.type==='template'?value:value.trim();
 if(text.length>(item.maxLength || 2000))throw Error(item.label+' is too long.');
 if(item.type==='id' && text && !/^\d+$/.test(text))throw Error(item.label+' must be a Discord ID.');
 if(item.type==='ids' && text && text.split(',').some(id=>!/^\d+$/.test(id.trim())))throw Error(item.label+' must contain comma-separated Discord IDs.');
 if(item.type==='role' && text && /[,\x00-\x1f\x7f@]/.test(text))throw Error(item.label+' must be one role name or ID without @.');
 if(item.type==='roles' && text && text.split(',').some(ref=>!ref.trim()||/[\x00-\x1f\x7f]/.test(ref)||ref.trim().startsWith('@')||ref.includes('<@')))throw Error(item.label+' must contain comma-separated role names or IDs without @.');
 if(item.type==='hours' && (!text || text.split(',').some(v=>!v.trim() || !Number.isFinite(Number(v))||Number(v)<=0||Number(v)>8760)))throw Error(item.label+' must contain positive hours.');
 if(item.type==='cards' && text && text.split(',').some(id=>!COMMUNITY_HIGHLIGHT_IDS.includes(id.trim().toLowerCase())))throw Error(item.label+' must contain comma-separated card ids.');
 if(item.type==='time' && !/^([01]\d|2[0-3]):[0-5]\d$/.test(text))throw Error(item.label+' must be a 24-hour time like 00:00.');
 if(item.type==='select'&&!item.options.includes(text))throw Error('Invalid '+item.label+'.');
 if(item.type==='template'&&!text.trim())throw Error(item.label+' cannot be blank; use the .env default instead.');
 if(item.type==='template')for(const match of text.matchAll(/\{([^{}]+)\}/g))if(!item.placeholders.includes(match[1]))throw Error('Unknown placeholder: '+match[1]);
 return text;
}
export function createConfigurationService(db,{env=process.env,onApply=()=>{},applyAtBoundary=async fn=>fn()}={}){
 const baseline=Object.fromEntries(configurationCatalog.filter(i=>i.owner==='backend').map(i=>[i.key,env[i.key]]));
 let current={revision:0,overrides:{},botDefaults:{}};
 const defaultFor=(i,record=current)=>{const raw=i.owner==='backend'?baseline[i.key]:record.botDefaults[i.key];return typed(i,raw===undefined||raw===null||raw===''?i.defaultValue:raw);};
 const effective=(i,record=current)=>Object.hasOwn(record.overrides,i.key)?record.overrides[i.key]:defaultFor(i,record);
 const validate=record=>{
  for(const [key,value] of Object.entries(record.overrides)){const item=byKey.get(key);if(!item)throw Error('Unknown configuration setting: '+key);typed(item,value);}
  const get=k=>effective(byKey.get(k),record);
  if(get('GUILDSYNC_MEMBERSHIP_DM_ENABLED')&&!get('GUILDSYNC_MEMBERSHIP_DM_DESTINATION_ID'))throw Error('Select a reply destination before enabling membership DMs.');
  if(!Number.isInteger(Number(get('GUILDSYNC_MEMBERSHIP_DM_REPEAT_DAYS'))))throw Error('Membership DM repeat interval must be whole days.');
  if(Number(get('GUILDSYNC_MEMBERSHIP_DM_MAX_SECONDS'))<Number(get('GUILDSYNC_MEMBERSHIP_DM_MIN_SECONDS')))throw Error('Membership DM maximum wait must be at least the minimum.');
  if(get('GUILDSYNC_ONBOARDING_ENABLED')&&(get('GUILDSYNC_ONBOARDING_REMINDER_ENABLED')||(get('GUILDSYNC_ONBOARDING_PROMOTION_ENABLED')&&get('GUILDSYNC_ONBOARDING_PROMOTION_NOTIFY_ENABLED')))&&!get('GUILDSYNC_ONBOARDING_CHANNEL_ID'))throw Error('Select an onboarding notification channel before enabling notifications.');
 const heartbeat=Number(get('SYSTEM_HEALTH_HEARTBEAT_INTERVAL_SECONDS')),stale=Number(get('SYSTEM_HEALTH_STALE_SECONDS')),unreachable=Number(get('SYSTEM_HEALTH_UNREACHABLE_SECONDS'));
 if(stale<heartbeat*2)throw Error('The stale heartbeat threshold must be at least twice the heartbeat interval.');
 if(unreachable<=stale+heartbeat)throw Error('The unreachable threshold must be longer than the stale threshold plus one heartbeat interval.');
 };
 const apply=async()=>applyAtBoundary(()=>{for(const item of configurationCatalog.filter(i=>i.owner==='backend')){
  if(Object.hasOwn(current.overrides,item.key))env[item.key]=String(current.overrides[item.key]);
  else if(baseline[item.key]===undefined)delete env[item.key];else env[item.key]=baseline[item.key];
 }onApply(current);});
 const read=async connection=>{const [rows]=await connection.execute('SELECT value FROM guildsync_settings WHERE setting_key = ? FOR UPDATE',[recordKey]);return rows.length?JSON.parse(rows[0].value):{revision:0,overrides:{},botDefaults:{}};};
 const view=()=>({revision:current.revision,botDefaultsReported:!!current.botReportedAt,settings:configurationCatalog.map(i=>{
  const override=Object.hasOwn(current.overrides,i.key),environment=baseline[i.key]!==undefined&&baseline[i.key]!==null&&baseline[i.key]!=='';
  return {...i,value:effective(i),defaultValue:defaultFor(i),source:override?'GuildSync override':environment?'.env':'Built-in default',sourceKind:override?'override':environment?'environment':'default'};
 })});
 const mutate=async fn=>{const connection=await db.getConnection();let next;try{await connection.beginTransaction();next=await read(connection);await fn(next);await connection.execute('INSERT INTO guildsync_settings (setting_key, value) VALUES (?, ?) ON DUPLICATE KEY UPDATE value = VALUES(value)',[recordKey,JSON.stringify(next)]);await connection.commit();}catch(error){await connection.rollback();throw error;}finally{connection.release();}current=next;await apply();return view();};
 return {async initialize(){await db.execute('INSERT IGNORE INTO guildsync_settings (setting_key, value) VALUES (?, \'{"revision":0,"overrides":{},"botDefaults":{}}\')',[recordKey]);current=await read(db);validate(current);await apply();return view();},view,
 async save(input,{diagnostics=false}={}){return mutate(async next=>{if(input?.revision!==next.revision)throw Error('Configuration changed. Reload before saving.');if(!input.changes||typeof input.changes!=='object'||Array.isArray(input.changes))throw Error('Provide configuration changes.');for(const [key,value]of Object.entries(input.changes)){const i=byKey.get(key);if(!i)throw Error('Unknown configuration setting: '+key);if((i.surface==='diagnostics')!==diagnostics)throw Error('Use the appropriate settings page for this setting.');if(value===null)delete next.overrides[key];else next.overrides[key]=typed(i,value);}validate(next);next.revision++;});},
 async registerBotDefaults(defaults){return mutate(async next=>{for(const[key,value]of Object.entries(defaults)){const i=byKey.get(key);if(!i||i.owner!=='bot')throw Error('Only bot configuration defaults may be reported.');next.botDefaults[key]=typed(i,value);}next.botReportedAt=new Date().toISOString();validate(next);});},
 async botConfiguration(){return {revision:current.revision,keys:configurationCatalog.filter(i=>i.owner==='bot').map(i=>({key:i.key,defaultValue:i.defaultValue})),overrides:Object.fromEntries(Object.entries(current.overrides).filter(([key])=>byKey.get(key)?.owner==='bot'))};}
 };
}
