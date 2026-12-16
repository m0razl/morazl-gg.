
const express = require("express");

const app = express();
const PORT = process.env.PORT || 3000;

const STEAM_API_KEY = process.env.STEAM_API_KEY;
const ALLOWED_ORIGIN = "https://morazl-gg.onrender.com";

app.use((req, res, next) => {
  res.setHeader("Access-Control-Allow-Origin", ALLOWED_ORIGIN);
  res.setHeader("Access-Control-Allow-Methods", "GET, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type");

  if (req.method === "OPTIONS") {
    return res.sendStatus(204);
  }

  next();
});

app.get("/", (req, res) => {
  res.json({
    service: "M0RAZL Steam API",
    status: "online"
  });
});

app.get("/api/steam/profile/:steamId", async (req, res) => {
  try {
    if (!STEAM_API_KEY) {
      return res.status(500).json({
        error: "Steam API key is not configured"
      });
    }

    const steamId = req.params.steamId;

    if (!/^\d{17}$/.test(steamId)) {
      return res.status(400).json({
        error: "Invalid SteamID64"
      });
    }

    const base = "https://api.steampowered.com";

    const playerUrl = new URL(
      `${base}/ISteamUser/GetPlayerSummaries/v2/`
    );

    playerUrl.searchParams.set("key", STEAM_API_KEY);
    playerUrl.searchParams.set("steamids", steamId);

    const gamesUrl = new URL(
      `${base}/IPlayerService/GetOwnedGames/v1/`
    );

    gamesUrl.searchParams.set("key", STEAM_API_KEY);
    gamesUrl.searchParams.set("steamid", steamId);
    gamesUrl.searchParams.set("include_appinfo", "true");
    gamesUrl.searchParams.set("include_played_free_games", "true");

    const recentUrl = new URL(
      `${base}/IPlayerService/GetRecentlyPlayedGames/v1/`
    );

    recentUrl.searchParams.set("key", STEAM_API_KEY);
    recentUrl.searchParams.set("steamid", steamId);
    recentUrl.searchParams.set("count", "10");

    const [playerResponse, gamesResponse, recentResponse] =
      await Promise.all([
        fetch(playerUrl),
        fetch(gamesUrl),
        fetch(recentUrl)
      ]);

    if (!playerResponse.ok || !gamesResponse.ok || !recentResponse.ok) {
      return res.status(502).json({
        error: "Steam API request failed"
      });
    }

    const [playerData, gamesData, recentData] =
      await Promise.all([
        playerResponse.json(),
        gamesResponse.json(),
        recentResponse.json()
      ]);

    const player = playerData.response?.players?.[0];

    if (!player) {
      return res.status(404).json({
        error: "Steam profile not found or unavailable"
      });
    }

    const games = gamesData.response?.games || [];
    const recentGames = recentData.response?.games || [];

    res.json({
      profile: {
        steamId: player.steamid,
        name: player.personaname,
        avatar: player.avatarfull,
        profileUrl: player.profileurl,
        country: player.loccountrycode || null,
        online: player.personastate
      },
      library: {
        totalGames: gamesData.response?.game_count ?? games.length,
        totalMinutes: games.reduce(
          (sum, game) => sum + (game.playtime_forever || 0),
          0
        ),
        games: games.map(game => ({
          appId: game.appid,
          name: game.name,
          icon: game.img_icon_url
            ? `https://media.steampowered.com/steamcommunity/public/images/apps/${game.appid}/${game.img_icon_url}.jpg`
            : null,
          playtimeMinutes: game.playtime_forever || 0,
          recentMinutes: game.playtime_2weeks || 0
        }))
      },
      recentGames: recentGames.map(game => ({
        appId: game.appid,
        name: game.name,
        icon: game.img_icon_url
          ? `https://media.steampowered.com/steamcommunity/public/images/apps/${game.appid}/${game.img_icon_url}.jpg`
          : null,
        recentMinutes: game.playtime_2weeks || 0
      }))
    });

  } catch (error) {
    console.error("Steam API error:", error);

    res.status(500).json({
      error: "Internal server error"
    });
  }
});

app.listen(PORT, "0.0.0.0", () => {
  console.log(`M0RAZL Steam API running on port ${PORT}`);
});
