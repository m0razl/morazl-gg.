
const express = require("express");
const session = require("express-session");
const passport = require("passport");
const SteamStrategy = require("passport-steam").Strategy;

const app = express();
const PORT = process.env.PORT || 3000;

const STEAM_API_KEY = process.env.STEAM_API_KEY;
const SESSION_SECRET = process.env.SESSION_SECRET;

const FRONTEND_URL = "https://morazl-gg.onrender.com";
const BACKEND_URL = "https://m0razl-steam-api.onrender.com";

if (!STEAM_API_KEY || !SESSION_SECRET) {
  console.error("Missing STEAM_API_KEY or SESSION_SECRET");
  process.exit(1);
}

// CORS
app.use((req, res, next) => {
  res.header("Access-Control-Allow-Origin", FRONTEND_URL);
  res.header("Access-Control-Allow-Credentials", "true");
  res.header(
    "Access-Control-Allow-Headers",
    "Origin, X-Requested-With, Content-Type, Accept"
  );
  res.header("Access-Control-Allow-Methods", "GET, POST, OPTIONS");

  if (req.method === "OPTIONS") {
    return res.sendStatus(204);
  }

  next();
});

app.use(express.json());

// Sessions
app.use(
  session({
    secret: SESSION_SECRET,
    resave: false,
    saveUninitialized: false,
    cookie: {
      httpOnly: true,
      secure: true,
      sameSite: "none",
      maxAge: 7 * 24 * 60 * 60 * 1000
    }
  })
);

app.use(passport.initialize());
app.use(passport.session());

// Steam authentication
passport.serializeUser((user, done) => {
  done(null, user);
});

passport.deserializeUser((user, done) => {
  done(null, user);
});

passport.use(
  new SteamStrategy(
    {
      returnURL: `${BACKEND_URL}/api/auth/steam/return`,
      realm: `${BACKEND_URL}/`,
      apiKey: STEAM_API_KEY
    },
    (identifier, profile, done) => {
      const steamId = profile.id;

      done(null, {
        steamId,
        name: profile.displayName,
        avatar:
          profile.photos?.[2]?.value ||
          profile.photos?.[1]?.value ||
          profile.photos?.[0]?.value ||
          ""
      });
    }
  )
);

// Steam profile API
async function getSteamProfile(steamId) {
  const response = await fetch(
    `https://api.steampowered.com/ISteamUser/GetPlayerSummaries/v2/?key=${STEAM_API_KEY}&steamids=${steamId}`
  );

  if (!response.ok) {
    throw new Error("Steam profile request failed");
  }

  const data = await response.json();
  const player = data.response?.players?.[0];

  if (!player) {
    throw new Error("Steam profile not found");
  }

  return player;
}

// Steam games API
async function getSteamGames(steamId) {
  const response = await fetch(
    `https://api.steampowered.com/IPlayerService/GetOwnedGames/v1/?key=${STEAM_API_KEY}&steamid=${steamId}&include_appinfo=true&include_played_free_games=true`
  );

  if (!response.ok) {
    throw new Error("Steam games request failed");
  }

  return response.json();
}

// Build profile data
async function getFullSteamData(steamId) {
  const [player, gamesData] = await Promise.all([
    getSteamProfile(steamId),
    getSteamGames(steamId)
  ]);

  const games = gamesData.response?.games || [];

  const totalMinutes = games.reduce(
    (sum, game) => sum + (game.playtime_forever || 0),
    0
  );

  const formattedGames = games
    .map(game => ({
      appId: game.appid,
      name: game.name,
      icon: game.img_icon_url
        ? `https://media.steampowered.com/steamcommunity/public/images/apps/${game.appid}/${game.img_icon_url}.jpg`
        : "",
      playtimeMinutes: game.playtime_forever || 0,
      recentMinutes: game.playtime_2weeks || 0
    }))
    .sort((a, b) => b.playtimeMinutes - a.playtimeMinutes);

  return {
    profile: {
      steamId: player.steamid,
      name: player.personaname,
      avatar: player.avatarfull || player.avatarmedium || "",
      profileUrl: player.profileurl,
      accountId: Number(steamId) - 76561197960265728
    },
    library: {
      totalGames: games.length,
      totalMinutes,
      totalHours: Math.round((totalMinutes / 60) * 10) / 10,
      games: formattedGames
    },
    recentGames: formattedGames
      .filter(game => game.recentMinutes > 0)
      .sort((a, b) => b.recentMinutes - a.recentMinutes)
  };
}

// Root
app.get("/", (req, res) => {
  res.json({
    status: "online",
    service: "M0RAZL.GG Steam API"
  });
});

// Login through Steam
app.get(
  "/api/auth/steam",
  passport.authenticate("steam", {
    failureRedirect: FRONTEND_URL
  })
);

// Steam callback
app.get(
  "/api/auth/steam/return",
  passport.authenticate("steam", {
    failureRedirect: FRONTEND_URL
  }),
  (req, res) => {
    res.redirect(FRONTEND_URL);
  }
);

// Current user
app.get("/api/auth/me", (req, res) => {
  if (!req.isAuthenticated()) {
    return res.json({
      authenticated: false
    });
  }

  res.json({
    authenticated: true,
    user: req.user
  });
});

// Logout
app.post("/api/auth/logout", (req, res, next) => {
  req.logout(err => {
    if (err) {
      return next(err);
    }

    req.session.destroy(() => {
      res.clearCookie("connect.sid", {
        httpOnly: true,
        secure: true,
        sameSite: "none"
      });

      res.json({
        success: true
      });
    });
  });
});

// Authenticated Steam profile
app.get("/api/steam/profile", async (req, res) => {
  if (!req.isAuthenticated()) {
    return res.status(401).json({
      error: "Not authenticated"
    });
  }

  try {
    const data = await getFullSteamData(req.user.steamId);
    res.json(data);
  } catch (error) {
    console.error(error);
    res.status(500).json({
      error: "Failed to load Steam data"
    });
  }
});

// Legacy route: profile by Steam ID
app.get("/api/steam/profile/:steamId", async (req, res) => {
  try {
    const data = await getFullSteamData(req.params.steamId);
    res.json(data);
  } catch (error) {
    console.error(error);
    res.status(500).json({
      error: "Failed to load Steam profile"
    });
  }
});

app.listen(PORT, () => {
  console.log(`M0RAZL.GG API running on port ${PORT}`);
});
