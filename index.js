
const {
    Client,
    GatewayIntentBits,
    SlashCommandBuilder,
    PermissionFlagsBits,
    ChannelType
} = require("discord.js");

const fs = require("node:fs/promises");
const path = require("node:path");
require("dotenv").config();

const GUILD_ID = "635618019317514310";
const DATA_DIR = "/data";
const DATA_FILE = path.join(DATA_DIR, "phantompurge.json");
const DEFAULT_DELAY_DAYS = 30;

const client = new Client({
    intents: [
        GatewayIntentBits.Guilds,
        GatewayIntentBits.GuildMessages,
        GatewayIntentBits.GuildMembers
    ]
});

let data = {
    delayDays: DEFAULT_DELAY_DAYS,
    departures: {},
    queue: []
};

let saving = Promise.resolve();

async function loadData() {
    try {
        await fs.mkdir(DATA_DIR, { recursive: true });
        const saved = JSON.parse(await fs.readFile(DATA_FILE, "utf8"));


data = {
    delayDays: saved.delayDays || DEFAULT_DELAY_DAYS,
    departures: saved.departures || {},
    queue: saved.queue || [],
    scanCursors: saved.scanCursors || {},
    scanComplete: saved.scanComplete || {}
};


        console.log("💾 PhantomPurge adatok betöltve.");
    } catch (error) {
        if (error.code !== "ENOENT") {
            console.error("Adatbetöltési hiba:", error);
        }
        await saveData();
    }
}

function saveData() {
    saving = saving.then(async () => {
        await fs.mkdir(DATA_DIR, { recursive: true });
        const temporary = DATA_FILE + ".tmp";
        await fs.writeFile(temporary, JSON.stringify(data, null, 2));
        await fs.rename(temporary, DATA_FILE);
    }).catch(console.error);

    return saving;
}

function recordDeparture(userId, kind) {
    const existing = data.departures[userId];

    // A kitiltás besorolását ne írja felül egy kilépési esemény.
    if (existing?.kind === "banned" && kind === "left") return;

    data.departures[userId] = {
        kind,
        detectedAt: existing?.detectedAt || Date.now()
    };

    return saveData();
}

client.on("guildMemberRemove", async member => {
    await recordDeparture(member.id, "left");
    console.log(`👤 Kilépett tag rögzítve: ${member.user.tag}`);
});

client.on("guildBanAdd", async ban => {
    await recordDeparture(ban.user.id, "banned");
    console.log(`🔨 Kitiltott tag rögzítve: ${ban.user.tag}`);
});

client.on("guildMemberAdd", async member => {
    if (data.departures[member.id]) {
        delete data.departures[member.id];
        data.queue = data.queue.filter(item => item.authorId !== member.id);
        await saveData();
    }
});

client.on("guildBanRemove", async ban => {
    if (data.departures[ban.user.id]?.kind === "banned") {
        delete data.departures[ban.user.id];
        data.queue = data.queue.filter(item => item.authorId !== ban.user.id);
        await saveData();
    }
});

const commands = [
    new SlashCommandBuilder()
        .setName("ping")
        .setDescription("MetalBot kapcsolat ellenőrzése"),

    new SlashCommandBuilder()
        .setName("cleanup")
        .setDescription("Üzenetek törlése")
        .setDefaultMemberPermissions(PermissionFlagsBits.ManageMessages)
        .addIntegerOption(option =>
            option.setName("mennyiseg")
                .setDescription("Törlendő üzenetek száma (1-100)")
                .setMinValue(1)
                .setMaxValue(100)
                .setRequired(true)
        ),

    new SlashCommandBuilder()
        .setName("phantompurge-beallitas")
        .setDescription("PhantomPurge várakozási idő beállítása")
        .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
        .addIntegerOption(option =>
            option.setName("nap")
                .setDescription("Várakozás napokban (1-360)")
                .setMinValue(1)
                .setMaxValue(360)
                .setRequired(true)
        ),

    new SlashCommandBuilder()
        .setName("phantompurge-elozetes")
        .setDescription("Kilépett és kitiltott tagok üzeneteinek átvizsgálása")
        .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild),

    new SlashCommandBuilder()
        .setName("phantompurge-jovahagyas")
        .setDescription("Az előnézetben szereplő üzenetek törlése")
        .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
        .addStringOption(option =>
            option.setName("megerosites")
                .setDescription("Írd be pontosan: TORLES")
                .setRequired(true)
        ),

    new SlashCommandBuilder()
        .setName("phantompurge-allapot")
        .setDescription("PhantomPurge nyilvántartás állapota")
        .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
].map(command => command.toJSON());

function isAdmin(interaction) {
    return interaction.memberPermissions?.has(
        PermissionFlagsBits.ManageGuild
    );
}

async function getAllMessageChannels(guild) {
    const result = new Map();
    const channels = await guild.channels.fetch();

    for (const channel of channels.values()) {
        if (!channel || channel.type === ChannelType.GuildCategory) continue;

        if (channel.isThread()) {
            result.set(channel.id, channel);
            continue;
        }

        if (channel.isTextBased() && channel.messages) {
            result.set(channel.id, channel);
        }

        if (!channel.threads) continue;

        try {
            const active = await channel.threads.fetchActive();
            for (const thread of active.threads.values()) {
                result.set(thread.id, thread);
            }
        } catch (error) {
            console.warn(`Aktív szál kihagyva: ${channel.name}`, error.message);
        }

        for (const type of ["public", "private"]) {
            try {
                let before;

                for (let page = 0; page < 20; page++) {
                    const archived = await channel.threads.fetchArchived({
                        type,
                        limit: 100,
                        ...(before ? { before } : {})
                    });

                    for (const thread of archived.threads.values()) {
                        result.set(thread.id, thread);
                    }

                    if (!archived.hasMore || archived.threads.size === 0) break;

                    const oldest = [...archived.threads.values()]
                        .sort((a, b) => a.archiveTimestamp - b.archiveTimestamp)[0];

                    if (!oldest?.archiveTimestamp) break;
                    before = new Date(oldest.archiveTimestamp);
                }
            } catch (error) {
                console.warn(
                    `Archivált ${type} szál kihagyva: ${channel.name}`,
                    error.message
                );
            }
        }
    }

    return [...result.values()];
}


async function scanChannel(channel, guild, members, bans, found) {
    data.scanCursors ||= {};
    data.scanComplete ||= {};

    if (data.scanComplete[channel.id]) return 0;

    const before = data.scanCursors[channel.id];

    const messages = await channel.messages.fetch({
        limit: 100,
        ...(before ? { before } : {})
    });
        });

        console.log(
            `📦 ${channel.name}: ${messages.size} üzenet | Előző kurzor: ${before || "KEZDÉS"} | Következő kurzor: ${messages.last()?.id || "NINCS"}`
        );

        if (messages.size === 0) {
            data.scanComplete[channel.id] = true;
            delete data.scanCursors[channel.id];
            await saveData();
            return 0;
        }
  
    for (const message of messages.values()) {
        if (message.author.bot) continue;

        const authorId = message.author.id;

        if (members.has(authorId)) {
            if (data.departures[authorId]) {
                delete data.departures[authorId];
            }
            continue;
        }

        if (!data.departures[authorId]) {
            await recordDeparture(
                authorId,
                bans.has(authorId) ? "banned" : "left"
            );
        }

        const departure = data.departures[authorId];
        if (!departure) continue;

        const dueAt = departure.detectedAt +
            data.delayDays * 24 * 60 * 60 * 1000;

        if (Date.now() >= dueAt) {
            found.push({
                channelId: channel.id,
                messageId: message.id,
                authorId,
                kind: departure.kind
            });
        }
    }

    if (messages.size < 100) {
        data.scanComplete[channel.id] = true;
        delete data.scanCursors[channel.id];
    } else {
        data.scanCursors[channel.id] = messages.last().id;
    }

    await saveData();
    return messages.size;
}


async function createPreview(guild) {
    data.scanCursors ||= {};
    data.scanComplete ||= {};
    data.queue ||= [];

    const members = await guild.members.fetch();
    const bans = await guild.bans.fetch();
    const channels = await getAllMessageChannels(guild);

    const allComplete = channels.length > 0 &&
        channels.every(channel => data.scanComplete[channel.id]);

    if (allComplete) {
        data.scanCursors = {};
        data.scanComplete = {};
    }

    const found = [];
    let scanned = 0;
    let skipped = 0;
    let processedChannels = 0;

   for (const channel of channels) {
    if (data.scanComplete[channel.id]) continue;

    console.log(`🔍 Vizsgálat indul: ${channel.name} (${channel.id})`);

    try {
        scanned += await scanChannel(
            channel, guild, members, bans, found
        );

        processedChannels++;

        console.log(`✅ Vizsgálat kész: ${channel.name}`);
    } catch (error) {
        skipped++;
        console.warn(
            `Csatorna kihagyva: ${channel.name}`,
            error.message
        );
    }
}

    const existing = new Set(
        data.queue.map(item => `${item.channelId}:${item.messageId}`)
    );

    for (const item of found) {
        const key = `${item.channelId}:${item.messageId}`;
        if (!existing.has(key)) {
            data.queue.push(item);
            existing.add(key);
        }
    }

    await saveData();

    const completed = channels.filter(
        channel => data.scanComplete[channel.id]
    ).length;

    return {
        found: data.queue,
        scanned,
        skipped,
        channelCount: channels.length,
        processedChannels,
        completed,
        finished: completed === channels.length
    };
}


client.on("interactionCreate", async interaction => {
    if (!interaction.isChatInputCommand()) return;
    if (interaction.guildId !== GUILD_ID) return;

    const name = interaction.commandName;

    if (name === "ping") {
        return interaction.reply({
            content: "💀 MetalBot online! PhantomZone védelmi rendszer aktív.",
            ephemeral: true
        });
    }

    if (name === "cleanup") {
        if (!interaction.memberPermissions.has(
            PermissionFlagsBits.ManageMessages
        )) {
            return interaction.reply({
                content: "⛔ Ehhez nincs jogosultságod!",
                ephemeral: true
            });
        }

        await interaction.deferReply({ ephemeral: true });

        try {
            const amount = interaction.options.getInteger("mennyiseg");
            const deleted = await interaction.channel.bulkDelete(amount, true);

            return interaction.editReply(
                `🧹 MetalBot: ${deleted.size} üzenet törölve!`
            );
        } catch (error) {
            console.error(error);
            return interaction.editReply(
                "❌ Nem sikerült törölni az üzeneteket."
            );
        }
    }

    if (!isAdmin(interaction)) {
        return interaction.reply({
            content: "⛔ Ehhez szerverkezelési jogosultság szükséges.",
            ephemeral: true
        });
    }

    if (name === "phantompurge-beallitas") {
        data.delayDays = interaction.options.getInteger("nap");
        await saveData();

        return interaction.reply({
            content: `⏳ PhantomPurge várakozási idő: **${data.delayDays} nap**.`,
            ephemeral: true
        });
    }

    if (name === "phantompurge-allapot") {
        const left = Object.values(data.departures)
            .filter(item => item.kind === "left").length;
        const banned = Object.values(data.departures)
            .filter(item => item.kind === "banned").length;

        return interaction.reply({
            content:
                `💀 **PhantomPurge állapot**\n` +
                `⏳ Várakozási idő: ${data.delayDays} nap\n` +
                `🚪 Kilépettként nyilvántartva: ${left}\n` +
                `🔨 Kitiltottként nyilvántartva: ${banned}\n` +
                `🧹 Jóváhagyásra váró üzenetek: ${data.queue.length}`,
            ephemeral: true
        });
    }

    if (name === "phantompurge-elozetes") {
        await interaction.deferReply({ ephemeral: true });

        try {
            const result = await createPreview(interaction.guild);
           
return interaction.editReply(
    `🔎 **PhantomPurge előnézet!**\n` +
    `📨 Átvizsgált üzenetek ebben a körben: ${result.scanned}\n` +
    `📁 Összes csatorna és szál: ${result.channelCount}\n` +
    `🔄 Ebben a körben feldolgozott csatornák: ${result.processedChannels}\n` +
    `✅ Befejezett csatornák: ${result.completed}\n` +
    `⚠️ Kihagyott csatornák: ${result.skipped}\n` +
    `🧹 Törlésre váró üzenetek: ${result.found.length}\n` +
    `🏁 Teljes vizsgálat befejezve: ${result.finished ? "IGEN" : "NEM"}`
);

        } catch (error) {
            console.error(error);
            return interaction.editReply(
                "❌ Az átvizsgálás nem sikerült. Ellenőrizd a bot jogosultságait."
            );
        }
    }

    if (name === "phantompurge-jovahagyas") {
        const confirmation = interaction.options.getString("megerosites");

        if (confirmation !== "TORLES") {
            return interaction.reply({
                content: "⛔ A megerősítéshez pontosan ezt írd: TORLES",
                ephemeral: true
            });
        }

        if (data.queue.length === 0) {
            return interaction.reply({
                content: "ℹ️ Nincs jóváhagyásra váró üzenet.",
                ephemeral: true
            });
        }

        await interaction.deferReply({ ephemeral: true });

        let deleted = 0;
        let skipped = 0;

        for (const item of data.queue) {
            try {
                // Újra ellenőrizzük, hogy a szerző nem tag-e.
                try {
                    await interaction.guild.members.fetch(item.authorId);
                    skipped++;
                    continue;
                } catch (error) {
                    if (error.code !== 10007) throw error;
                }

                const departure = data.departures[item.authorId];
                if (!departure) {
                    skipped++;
                    continue;
                }

                const dueAt = departure.detectedAt +
                    data.delayDays * 24 * 60 * 60 * 1000;

                if (Date.now() < dueAt) {
                    skipped++;
                    continue;
                }

                const channel = await interaction.guild.channels.fetch(
                    item.channelId
                );

                if (!channel?.messages) {
                    skipped++;
                    continue;
                }

                const message = await channel.messages.fetch(item.messageId);
                if (message.author.id !== item.authorId) {
                    skipped++;
                    continue;
                }

                await message.delete();
                deleted++;
            } catch (error) {
                skipped++;
                console.warn("Üzenet kihagyva:", error.message);
            }
        }

        data.queue = [];
        await saveData();

        return interaction.editReply(
            `🧹 **PhantomPurge befejeződött!**\n` +
            `✅ Törölt üzenetek: ${deleted}\n` +
            `⚠️ Kihagyott üzenetek: ${skipped}`
        );
    }
});

client.once("ready", async () => {
    console.log(`💀 MetalBot online: ${client.user.tag}`);

    try {
        await client.application.commands.set(commands, GUILD_ID);
        console.log("🤘 PhantomZone parancsok sikeresen regisztrálva!");
    } catch (error) {
        console.error("Parancsregisztrációs hiba:", error);
    }
});

async function start() {
    await loadData();
    await client.login(process.env.DISCORD_TOKEN);
}

start().catch(console.error);
