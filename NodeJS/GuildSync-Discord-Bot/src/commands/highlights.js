import { SlashCommandBuilder, MessageFlags } from 'discord.js';
import { requestCommunityHighlights, highlightChoices } from '../community-highlights.js';
import { prepareHighlightsPost } from '../community-highlights-automation.js';
import { Log } from '../helper.js';

export const data = new SlashCommandBuilder()
  .setName('highlights')
  .setDescription('Show Community Highlights: raffle regulars, trader leaders, and Discord activity.')
  .addStringOption(option => option
    .setName('card')
    .setDescription('Post one highlight instead of the whole digest.')
    .setRequired(false)
    .addChoices(...highlightChoices()))
  .addBooleanOption(option => option.setName('public').setDescription('Show the response publicly instead of privately.'))
  .setDMPermission(false);

export async function execute(interaction, guildSyncSocket, log = Log) {
  if (!interaction.guildId || (process.env.DISCORD_GUILD_ID && interaction.guildId !== process.env.DISCORD_GUILD_ID)) {
    await interaction.reply({ content: 'Use this command in the configured GuildSync server.', flags: MessageFlags.Ephemeral });
    return;
  }
  const isPublic = interaction.options?.getBoolean?.('public') === true;
  const card = interaction.options?.getString?.('card') || '';
  const flags = isPublic ? undefined : MessageFlags.Ephemeral;
  await interaction.deferReply(flags ? { flags } : {});
  try {
    // The bot has no member identity, so the report is read-only and never includes gold.
    const report = await requestCommunityHighlights(guildSyncSocket);
    const prepared = await prepareHighlightsPost(report, card, { channelId: interaction.channelId, public: isPublic });
    if (!prepared.messages.length) throw new Error(card ? 'That highlight card has no records yet.' : 'No community highlights are available yet.');
    // Editing the deferred reply would PATCH the "Thinking" message, and Discord rejects
    // an embed that points at attachment:// on that edit with "Invalid URL". A follow-up is
    // a new message, so each painted card uploads and renders like a scheduled post.
    for (const payload of prepared.messages) {
      await interaction.followUp({
        ...payload,
        ...(isPublic ? {} : { flags: MessageFlags.Ephemeral }),
        allowedMentions: { parse: [] }
      });
    }
    // Only a public post is a new "last shown" point; a private reply must not move it.
    await prepared.record();
    // The deferred reply was only a placeholder; the cards are the response now.
    await interaction.deleteReply().catch(() => {});
  } catch (error) {
    log(`Community highlights failed: ${error.message}`);
    await interaction.editReply({ content: error.message, allowedMentions: { parse: [] } });
  }
}
