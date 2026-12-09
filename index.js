
const {
    Client,
    GatewayIntentBits,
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

// PHANTOMZONE PARANCSOK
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

// PARANCSOK KEZELÉSE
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

// BOT INDÍTÁSA
client.once("ready", async () => {
    console.log(`💀 MetalBot online: ${client.user.tag}`);

    try {
       await client.application.commands.set(commands, "635618019317514310");

        console.log("🤘 PhantomZone parancsok sikeresen regisztrálva!");

    } catch (error) {
        console.error("Parancsregisztrációs hiba:", error);
    }
});

// BEJELENTKEZÉS
client.login(process.env.DISCORD_TOKEN);


