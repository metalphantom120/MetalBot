
const {
  Client,
  GatewayIntentBits,
  REST,
  Routes,
  SlashCommandBuilder,
  PermissionFlagsBits
} = require("discord.js");

require("dotenv").config();

const client = new Client({
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildMessages
  ]
});

const commands = [
  new SlashCommandBuilder()
    .setName("ping")
    .setDescription("MetalBot kapcsolat ellenőrzése"),

  new SlashCommandBuilder()
    .setName("cleanup")
    .setDescription("Üzenetek törlése")
    .setDefaultMemberPermissions(
      PermissionFlagsBits.ManageMessages
    )
    .addIntegerOption(option =>
      option
        .setName("mennyiseg")
        .setDescription("Törlendő üzenetek száma (1-100)")
        .setMinValue(1)
        .setMaxValue(100)
        .setRequired(true)
    )
].map(command => command.toJSON());

client.once("ready", async () => {
  console.log(`💀 MetalBot online: ${client.user.tag}`);

  const rest = new REST({ version: "10" })
    .setToken(process.env.DISCORD_TOKEN);

  try {
    await rest.put(
      Routes.applicationCommands(process.env.CLIENT_ID),
      { body: commands }
    );

    console.log("🤘 PhantomZone parancsok regisztrálva!");
  } catch (error) {
    console.error("Parancsregisztrációs hiba:", error);
  }
});

client.on("interactionCreate", async interaction => {
  if (!interaction.isChatInputCommand()) return;

  if (interaction.commandName === "ping") {
    await interaction.reply({
      content: "💀 MetalBot online! PhantomZone védelmi rendszer aktív.",
      ephemeral: true
    });
  }

  if (interaction.commandName === "cleanup") {
    if (!interaction.memberPermissions.has(
      PermissionFlagsBits.ManageMessages
    )) {
      return interaction.reply({
        content: "⛔ Ehhez nincs jogosultságod!",
        ephemeral: true
      });
    }

    const amount = interaction.options.getInteger("mennyiseg");

    await interaction.deferReply({ ephemeral: true });

    try {
      const deleted = await interaction.channel.bulkDelete(
        amount,
        true
      );

      await interaction.editReply(
        `🧹 MetalBot: ${deleted.size} üzenet törölve!`
      );
    } catch (error) {
      console.error(error);
      await interaction.editReply(
        "❌ Nem sikerült törölni az üzeneteket."
      );
    }
  }
});


client.once("ready", async () => {
    console.log(`MetalBot online: ${client.user.tag}`);

    try {
        const rest = new REST({ version: "10" })
            .setToken(process.env.DISCORD_TOKEN);

        const applicationId = client.application.id;

        await rest.put(
            Routes.applicationCommands(applicationId),
            {
                body: commands.map(command => command.toJSON())
            }
        );

        console.log("Slash parancsok sikeresen regisztrálva!");
    } catch (error) {
        console.error("Parancsregisztrációs hiba:", error);
    }
});

client.login(process.env.DISCORD_TOKEN);


