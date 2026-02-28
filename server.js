const express = require("express");
const fs = require("fs");
const path = require("path");
const bcrypt = require("bcrypt");
const app = express();
const http = require("http").createServer(app);
const io = require("socket.io")(http);

app.use(express.json());
app.use(express.urlencoded({ extended: true }));

const BASE_DIR = path.dirname(__filename);
const USERS_FILE = path.join(BASE_DIR, "users.json");
const SETTINGS_FILE = path.join(BASE_DIR, "settings.json");
const MAX_MESSAGES = 100;
// Admin token for simple auth (should be set via env in production) // duplicate removed
// Admin token for simple auth (should be set via env in production)
const ADMIN_TOKEN = process.env.ADMIN_TOKEN || "DEV_ADMIN_TOKEN";

let messagesByRoom = {};

// Admin audit log helper
function logAdmin(action, detail) {
  const line = `${new Date().toISOString()} ${action} ${JSON.stringify(detail)}\n`;
  try {
    fs.appendFileSync(path.join(BASE_DIR, 'admin.log'), line);
  } catch (e) {
    // ignore
  }
}
// Map username -> socket.id for targeted actions (admin/kick)
let userSockets = {};

function getMessagesFilePath(room) {
  return path.join(BASE_DIR, `messages_${room}.json`);
}

function getMessages(room) {
  if (!messagesByRoom[room]) {
    const filePath = getMessagesFilePath(room);
    try {
      if (fs.existsSync(filePath)) {
        const data = fs.readFileSync(filePath, "utf-8");
        messagesByRoom[room] = JSON.parse(data);
      } else {
        messagesByRoom[room] = [];
      }
    } catch (err) {
      messagesByRoom[room] = [];
    }
  }
  return messagesByRoom[room];
}

function saveMessage(room, msg) {
  let messages = getMessages(room);
  messages.push(msg);
  if (messages.length > MAX_MESSAGES) {
    messages = messages.slice(-MAX_MESSAGES);
  }
  messagesByRoom[room] = messages;
  const filePath = getMessagesFilePath(room);
  try {
    fs.writeFileSync(filePath, JSON.stringify(messages));
  } catch (err) {
    console.error(`Error saving message to ${room}:`, err);
  }
}

// Admin auth middleware
function verifyAdminToken(req, res, next) {
  const token = req.headers["x-admin-token"] || req.headers["X-Admin-Token"];
  if (!token || token !== ADMIN_TOKEN) {
    return res.status(401).json({ error: "Unauthorized (admin)" });
  }
  next();
}

function getUsers() {
  let users = {};
  try {
    const data = fs.readFileSync(USERS_FILE, "utf-8");
    if (data) {
      const parsed = JSON.parse(data);
      for (const [username, value] of Object.entries(parsed)) {
        if (typeof value === 'string') {
          users[username] = {
            password: value,
            avatar: `https://api.dicebear.com/7.x/avataaars/svg?seed=${username}`,
            bio: "Henüz biyografi yok",
            color: "#0ff",
            bgColor: "#0a0a0a",
            font: "Segoe UI",
            isAdmin: false,
            lastSeen: Date.now()
          };
        } else {
          users[username] = value;
        }
      }
      fs.writeFileSync(USERS_FILE, JSON.stringify(users, null, 2));
    }
  } catch (err) {
    users = {};
    fs.writeFileSync(USERS_FILE, JSON.stringify(users));
  }
  return users;
}

function saveUsers(users) {
  fs.writeFileSync(USERS_FILE, JSON.stringify(users, null, 2));
}

function getSettings() {
  let settings = {};
  try {
    const data = fs.readFileSync(SETTINGS_FILE, "utf-8");
    if (data) settings = JSON.parse(data);
  } catch (err) {
    settings = {};
    fs.writeFileSync(SETTINGS_FILE, JSON.stringify(settings));
  }
  return settings;
}

function saveSettings(settings) {
  fs.writeFileSync(SETTINGS_FILE, JSON.stringify(settings, null, 2));
}

const SCORES_FILE = path.join(BASE_DIR, "scores.json");

function getScores() {
  try {
    if (fs.existsSync(SCORES_FILE)) {
      const data = fs.readFileSync(SCORES_FILE, "utf-8");
      return JSON.parse(data);
    }
  } catch (err) { }
  return [];
}

function saveScores(scores) {
  try {
    fs.writeFileSync(SCORES_FILE, JSON.stringify(scores, null, 2));
  } catch (err) { }
}

app.get("/api/scores", (req, res) => {
  const period = req.query.period || "all";
  const scores = getScores();
  const now = Date.now();

  let filtered = scores;
  if (period === "daily") {
    const dayAgo = now - 24 * 60 * 60 * 1000;
    filtered = scores.filter(s => s.date > dayAgo);
  } else if (period === "weekly") {
    const weekAgo = now - 7 * 24 * 60 * 60 * 1000;
    filtered = scores.filter(s => s.date > weekAgo);
  }

  // Her kullanıcı için o periyottaki en iyi skoru al
  const bestPerUser = {};
  filtered.forEach(s => {
    if (!bestPerUser[s.username] || s.score > bestPerUser[s.username].score) {
      bestPerUser[s.username] = s;
    }
  });

  const result = Object.values(bestPerUser)
    .sort((a, b) => b.score - a.score)
    .slice(0, 10);

  res.json(result);
});

app.post("/api/scores", (req, res) => {
  const { username, score } = req.body;
  if (!username || typeof score !== 'number') {
    return res.status(400).json({ success: false, message: "Geçersiz veri" });
  }

  const scores = getScores();
  // Tüm skorları geçmiş olarak saklıyoruz (periyot filtreleme için)
  scores.push({ username, score, date: Date.now() });

  // Dosya boyutunu korumak için son 5000 skoru tutalım
  if (scores.length > 5000) {
    scores.shift();
  }

  saveScores(scores);
  res.json({ success: true });
});

app.get("/", (req, res) => {
  res.redirect("/login/index.html");
});

app.post("/register", (req, res) => {
  // Kayıt kapalı - sadece admin kullanıcı ekleyebilir
  return res.status(403).json({ success: false, message: "Kayıt sistemi kapalıdır. Admin ile iletişime geçin." });
});

app.post("/login", async (req, res) => {
  const { username, password } = req.body;

  if (!username || !password) {
    return res.status(400).json({ success: false, message: "Kullanıcı adı ve şifre zorunludur!" });
  }

  const users = getUsers();
  const user = users[username];

  if (!user) {
    return res.status(401).json({ success: false, message: "Kullanıcı bulunamadı!" });
  }

  const storedPassword = typeof user === 'string' ? user : user.password;
  const match = await bcrypt.compare(password, storedPassword);
  if (!match) {
    return res.status(401).json({ success: false, message: "Şifre yanlış!" });
  }

  const userData = typeof user === 'object' ? user : {
    password: storedPassword,
    avatar: `https://api.dicebear.com/7.x/avataaars/svg?seed=${username}`,
    bio: "Henüz biyografi yok",
    color: "#0ff",
    bgColor: "#0a0a0a",
    font: "Segoe UI",
    isAdmin: false,
    lastSeen: Date.now()
  };

  userData.lastSeen = Date.now();
  users[username] = userData;
  saveUsers(users);

  res.json({
    success: true,
    username: username,
    user: userData,
    message: "Giriş başarılı!"
  });
});

app.post("/profile", (req, res) => {
  const { username, avatar, bio, color, bgColor, font } = req.body;
  const users = getUsers();

  if (users[username]) {
    if (avatar) users[username].avatar = avatar;
    if (bio) users[username].bio = bio;
    if (color) users[username].color = color;
    if (bgColor) users[username].bgColor = bgColor;
    if (font) users[username].font = font;
    if (req.body.grade) users[username].grade = req.body.grade;
    if (req.body.instagram) users[username].instagram = req.body.instagram;
    if (req.body.hobby) users[username].hobby = req.body.hobby;
    saveUsers(users);
    res.json({ success: true, user: users[username] });
  } else {
    res.status(404).json({ success: false, message: "Kullanıcı bulunamadı!" });
  }
});

app.get("/user/:username", (req, res) => {
  const users = getUsers();
  const user = users[req.params.username];
  if (user) {
    res.json({
      username: req.params.username,
      avatar: user.avatar,
      bio: user.bio,
      lastSeen: user.lastSeen,
      isAdmin: user.isAdmin || false,
      isMuted: user.isMuted || false,
      mutedUntil: user.mutedUntil || null,
      isBanned: user.isBanned || false,
      grade: user.grade || "",
      instagram: user.instagram || "",
      hobby: user.hobby || ""
    });
  } else {
    res.status(404).json({ error: "Kullanıcı bulunamadı" });
  }
});

app.get("/admin/users", verifyAdminToken, (req, res) => {
  const users = getUsers();
  const userList = Object.entries(users).map(([username, data]) => ({
    username,
    avatar: data.avatar,
    bio: data.bio,
    isAdmin: data.isAdmin || false,
    isMuted: data.isMuted || false,
    mutedUntil: data.mutedUntil,
    isBanned: data.isBanned || false,
    lastSeen: data.lastSeen
  }));
  res.json(userList);
  logAdmin('ADMIN_LIST', { count: userList.length, admin: 'unknown' });
});

app.post("/admin/set-admin", verifyAdminToken, (req, res) => {
  const { adminUsername, targetUsername, isAdmin } = req.body;
  const users = getUsers();

  if (!users[adminUsername] || !users[adminUsername].isAdmin) {
    return res.status(403).json({ success: false, message: "Admin yetkin yok!" });
  }

  if (users[targetUsername]) {
    users[targetUsername].isAdmin = isAdmin;
    saveUsers(users);
    io.emit("user updated", { username: targetUsername, isAdmin });
    logAdmin('SET_ADMIN', { admin: adminUsername, target: targetUsername, isAdmin });
    res.json({ success: true, message: `${targetUsername} artık ${isAdmin ? 'admin' : 'kullanıcı'}` });
  } else {
    res.status(404).json({ success: false, message: "Kullanıcı bulunamadı!" });
  }
});

app.post("/admin/ban", verifyAdminToken, (req, res) => {
  const { adminUsername, targetUsername, reason } = req.body;
  const users = getUsers();

  if (!users[adminUsername] || !users[adminUsername].isAdmin) {
    return res.status(403).json({ success: false, message: "Admin yetkin yok!" });
  }

  if (users[targetUsername]) {
    users[targetUsername].isBanned = true;
    users[targetUsername].banReason = reason || "Yasaklandı";
    users[targetUsername].bannedAt = Date.now();
    saveUsers(users);
    io.emit("user banned", { username: targetUsername, reason });
    res.json({ success: true, message: `${targetUsername} banlandı!` });
  } else {
    res.status(404).json({ success: false, message: "Kullanıcı bulunamadı!" });
  }
});

app.post("/admin/unban", verifyAdminToken, (req, res) => {
  const { adminUsername, targetUsername } = req.body;
  const users = getUsers();

  if (!users[adminUsername] || !users[adminUsername].isAdmin) {
    return res.status(403).json({ success: false, message: "Admin yetkin yok!" });
  }

  if (users[targetUsername]) {
    users[targetUsername].isBanned = false;
    users[targetUsername].banReason = null;
    users[targetUsername].bannedAt = null;
    saveUsers(users);
    io.emit("user unbanned", { username: targetUsername });
    res.json({ success: true, message: `${targetUsername} banı kaldırıldı!` });
  } else {
    res.status(404).json({ success: false, message: "Kullanıcı bulunamadı!" });
  }
});

app.post("/admin/mute", verifyAdminToken, (req, res) => {
  const { adminUsername, targetUsername, duration } = req.body;
  const users = getUsers();

  if (!users[adminUsername] || !users[adminUsername].isAdmin) {
    return res.status(403).json({ success: false, message: "Admin yetkin yok!" });
  }

  if (users[targetUsername]) {
    const mutedUntil = Date.now() + (duration || 300000);
    users[targetUsername].isMuted = true;
    users[targetUsername].mutedUntil = mutedUntil;
    saveUsers(users);
    io.emit("user muted", { username: targetUsername, mutedUntil });
    res.json({ success: true, message: `${targetUsername} ${duration ? duration / 60000 : 5} dakika susturuldu!` });
  } else {
    res.status(404).json({ success: false, message: "Kullanıcı bulunamadı!" });
  }
});

app.post("/admin/unmute", verifyAdminToken, (req, res) => {
  const { adminUsername, targetUsername } = req.body;
  const users = getUsers();

  if (!users[adminUsername] || !users[adminUsername].isAdmin) {
    return res.status(403).json({ success: false, message: "Admin yetkin yok!" });
  }

  if (users[targetUsername]) {
    users[targetUsername].isMuted = false;
    users[targetUsername].mutedUntil = null;
    saveUsers(users);
    io.emit("user unmuted", { username: targetUsername });
    res.json({ success: true, message: `${targetUsername} artık konuşabilir!` });
  } else {
    res.status(404).json({ success: false, message: "Kullanıcı bulunamadı!" });
  }
});

app.post("/admin/kick", verifyAdminToken, (req, res) => {
  const { adminUsername, targetUsername, reason } = req.body;
  const users = getUsers();

  if (!users[adminUsername] || !users[adminUsername].isAdmin) {
    return res.status(403).json({ success: false, message: "Admin yetkin yok!" });
  }

  io.emit("kick user", { username: targetUsername, reason });
  res.json({ success: true, message: `${targetUsername} atıldı!` });
});

app.post("/admin/delete-user", verifyAdminToken, (req, res) => {
  const { adminUsername, targetUsername } = req.body;
  const users = getUsers();

  if (!users[adminUsername] || !users[adminUsername].isAdmin) {
    return res.status(403).json({ success: false, message: "Admin yetkin yok!" });
  }

  if (!users[targetUsername]) {
    return res.status(404).json({ success: false, message: "Kullanıcı bulunamadı!" });
  }

  if (targetUsername === adminUsername) {
    return res.status(400).json({ success: false, message: "Kendini silemezsin!" });
  }

  delete users[targetUsername];
  saveUsers(users);
  io.emit("user banned", { username: targetUsername, reason: "Hesabın silindi." });
  logAdmin("DELETE_USER", { admin: adminUsername, target: targetUsername });
  res.json({ success: true, message: `${targetUsername} silindi!` });
});

app.post("/admin/create-user", verifyAdminToken, async (req, res) => {
  const { adminUsername, newUsername, newPassword } = req.body;
  const users = getUsers();

  if (!users[adminUsername] || !users[adminUsername].isAdmin) {
    return res.status(403).json({ success: false, message: "Admin yetkin yok!" });
  }

  if (!newUsername || !newPassword) {
    return res.status(400).json({ success: false, message: "Kullanıcı adı ve şifre zorunludur!" });
  }

  if (newUsername.length < 3 || newUsername.length > 20) {
    return res.status(400).json({ success: false, message: "Kullanıcı adı 3-20 karakter arasında olmalı!" });
  }

  if (newPassword.length < 4) {
    return res.status(400).json({ success: false, message: "Şifre en az 4 karakter olmalı!" });
  }

  if (users[newUsername]) {
    return res.status(400).json({ success: false, message: "Bu kullanıcı adı zaten mevcut!" });
  }

  const hashed = await bcrypt.hash(newPassword, 10);
  users[newUsername] = {
    password: hashed,
    avatar: `https://api.dicebear.com/7.x/avataaars/svg?seed=${newUsername}`,
    bio: "Henüz biyografi yok",
    color: "#0ff",
    bgColor: "#0a0a0a",
    font: "Segoe UI",
    isAdmin: false,
    lastSeen: Date.now()
  };
  saveUsers(users);
  logAdmin("CREATE_USER", { admin: adminUsername, newUser: newUsername });
  res.json({ success: true, message: `${newUsername} başarıyla oluşturuldu!` });
});

const rooms = {
  genel: { name: "Genel" },
  oyun: { name: "Oyun" },
  muzik: { name: "Müzik" },
  spor: { name: "Spor" }
};

let usersOnline = [];
let typingUsers = {};
let socketRooms = {};

io.on("connection", (socket) => {
  let currentUser = "";
  let currentRoom = "genel";

  socket.on("join", (data) => {
    currentUser = data.username;
    currentRoom = data.room || "genel";

    socketRooms[socket.id] = currentRoom;
    socket.join(currentRoom);
    // Join a normalized lowercase room for invites/whispers
    if (currentUser) {
      socket.join(currentUser.toLowerCase().trim());
    }

    if (!usersOnline.includes(currentUser)) {
      usersOnline.push(currentUser);
    }

    io.emit("user list", usersOnline);

    const messages = getMessages(currentRoom);
    socket.emit("chat history", messages.slice(-50));

    io.to(currentRoom).emit("system message", { text: `${currentUser} sohbete katıldı`, room: currentRoom });
  });

  socket.on("join room", (room) => {
    if (rooms[room] && room !== currentRoom) {
      const oldRoom = currentRoom;
      currentRoom = room;

      socket.leave(oldRoom);
      socket.join(currentRoom);
      socketRooms[socket.id] = currentRoom;

      io.to(oldRoom).emit("system message", { text: `${currentUser} odadan ayrıldı`, room: oldRoom });
      io.to(currentRoom).emit("system message", { text: `${currentUser} ${rooms[room].name} odasına katıldı`, room: currentRoom });

      const messages = getMessages(currentRoom);
      socket.emit("chat history", messages.slice(-50));
    }
  });

  socket.on("typing", () => {
    if (!typingUsers[currentRoom]) typingUsers[currentRoom] = [];
    if (!typingUsers[currentRoom].includes(currentUser)) {
      typingUsers[currentRoom].push(currentUser);
    }
    socket.to(currentRoom).emit("typing", typingUsers[currentRoom]);
  });

  socket.on("stop typing", () => {
    if (typingUsers[currentRoom]) {
      typingUsers[currentRoom] = typingUsers[currentRoom].filter(u => u !== currentUser);
      socket.to(currentRoom).emit("typing", typingUsers[currentRoom]);
    }
  });

  socket.on("chat message", (data) => {
    const users = getUsers();
    const userData = users[currentUser];

    if (userData && userData.isBanned) {
      socket.emit("error", { message: "Banlısın! Chat kullanamazsın." });
      return;
    }

    if (userData && userData.isMuted && userData.mutedUntil && userData.mutedUntil > Date.now()) {
      const remaining = Math.ceil((userData.mutedUntil - Date.now()) / 60000);
      socket.emit("error", { message: `Susturuldun! ${remaining} dakika sonra konuşabilirsin.` });
      return;
    }

    if (userData && userData.isMuted && !userData.mutedUntil) {
      socket.emit("error", { message: "Susturuldun! Admin ile iletişime geç." });
      return;
    }

    const msg = {
      id: Date.now() + Math.random().toString(36).substring(2, 9),
      user: currentUser,
      text: data.text,
      avatar: userData.avatar || "🐕",
      color: userData.color || "#0ff",
      userStyle: data.userStyle || {},
      room: currentRoom,
      timestamp: Date.now()
    };
    saveMessage(currentRoom, msg);
    io.to(currentRoom).emit("chat message", msg);
  });

  socket.on("whisper", (data) => {
    io.to(data.to).emit("whisper", {
      from: currentUser,
      text: data.text,
      timestamp: Date.now()
    });
    socket.emit("whisper sent", { to: data.to, text: data.text });
  });

  socket.on("like", (data) => {
    io.to(currentRoom).emit("like", { messageId: data.messageId, user: currentUser });
  });

  socket.on("logout", () => {
    if (currentUser) {
      usersOnline = usersOnline.filter(u => u !== currentUser);
      if (typingUsers[currentRoom]) {
        typingUsers[currentRoom] = typingUsers[currentRoom].filter(u => u !== currentUser);
        io.to(currentRoom).emit("typing", typingUsers[currentRoom]);
      }
      io.emit("user list", usersOnline);
      io.to(currentRoom).emit("system message", `${currentUser} çıkış yaptı`);
    }
  });

  socket.on("disconnect", () => {
    if (currentUser) {
      usersOnline = usersOnline.filter(u => u !== currentUser);
      if (typingUsers[currentRoom]) {
        typingUsers[currentRoom] = typingUsers[currentRoom].filter(u => u !== currentUser);
        io.to(currentRoom).emit("typing", typingUsers[currentRoom]);
      }

      // Clear XOX if player leaves
      if (xoxGames[currentRoom]) {
        const game = xoxGames[currentRoom];
        if (game.players['X'] === currentUser || game.players['O'] === currentUser) {
          game.active = false;
          io.to(currentRoom).emit("xox state", game);
        }
        game.spectators = game.spectators.filter(s => s !== currentUser);
      }

      io.emit("user list", usersOnline);
      io.to(currentRoom).emit("system message", `${currentUser} çıkış yaptı`);
    }
  });
});

app.use(express.static("public"));

// Admin Middleware
function verifyAdmin(req, res, next) {
  const token = req.headers.authorization?.split(" ")[1] || req.headers["x-admin-token"];
  if (!token || token !== ADMIN_TOKEN) {
    return res.status(401).json({ error: "Geçersiz admin token" });
  }
  next();
}

// Admin Routes
app.post("/api/admin/verify", (req, res) => {
  const token = req.headers.authorization?.split(" ")[1];
  if (!token || token !== ADMIN_TOKEN) {
    return res.status(401).json({ error: "Geçersiz token" });
  }
  res.json({ success: true });
});

// Get Admin Stats
app.get("/api/admin/stats", verifyAdmin, (req, res) => {
  const users = getUsers();
  const userCount = Object.keys(users).length;

  let bannedCount = 0;
  let totalMessages = 0;

  for (const [username, userData] of Object.entries(users)) {
    if (userData.banned) bannedCount++;
  }

  for (const room of ["genel", "oyun", "spor"]) {
    totalMessages += getMessages(room).length;
  }

  res.json({
    totalUsers: userCount,
    activeUsers: usersOnline.length,
    totalMessages: totalMessages,
    bannedUsers: bannedCount
  });
});

// Get All Users
app.get("/api/admin/users", verifyAdmin, (req, res) => {
  const users = getUsers();
  const usersList = Object.entries(users).map(([username, data]) => ({
    username,
    email: data.email || "N/A",
    banned: data.banned || false,
    createdAt: data.createdAt || Date.now()
  }));
  res.json(usersList);
});

// Ban User
app.post("/api/admin/ban-user", verifyAdmin, (req, res) => {
  const { username } = req.body;
  const users = getUsers();

  if (!users[username]) {
    return res.status(404).json({ error: "Kullanıcı bulunamadı" });
  }

  users[username].banned = true;
  saveUsers(users);
  logAdmin("BAN_USER", { username });

  res.json({ success: true });
});

// Unban User
app.post("/api/admin/unban-user", verifyAdmin, (req, res) => {
  const { username } = req.body;
  const users = getUsers();

  if (!users[username]) {
    return res.status(404).json({ error: "Kullanıcı bulunamadı" });
  }

  users[username].banned = false;
  saveUsers(users);
  logAdmin("UNBAN_USER", { username });

  res.json({ success: true });
});

// Delete User
app.post("/api/admin/delete-user", verifyAdmin, (req, res) => {
  const { username } = req.body;
  const users = getUsers();

  if (!users[username]) {
    return res.status(404).json({ error: "Kullanıcı bulunamadı" });
  }

  delete users[username];
  saveUsers(users);
  logAdmin("DELETE_USER", { username });

  res.json({ success: true });
});

// Get Messages
app.get("/api/admin/messages", verifyAdmin, (req, res) => {
  const room = req.query.room || "genel";
  const messages = getMessages(room);
  res.json(messages);
});

// Delete Message
app.post("/api/admin/delete-message", verifyAdmin, (req, res) => {
  const { room, messageId } = req.body;
  let messages = getMessages(room);

  messages = messages.filter(m => m.id !== messageId);
  messagesByRoom[room] = messages;

  const filePath = getMessagesFilePath(room);
  try {
    fs.writeFileSync(filePath, JSON.stringify(messages));
  } catch (err) {
    console.error("Error saving messages:", err);
  }

  logAdmin("DELETE_MESSAGE", { room, messageId });
  io.to(room).emit("message deleted", { room, messageId });
  res.json({ success: true });
});

// Get All Messages (All Rooms)
app.get("/api/admin/all-messages", verifyAdmin, (req, res) => {
  const allMessages = {};
  for (const room of ["genel", "oyun", "spor"]) {
    allMessages[room] = getMessages(room);
  }
  res.json(allMessages);
});

// Add User
app.post("/api/admin/add-user", verifyAdmin, async (req, res) => {
  const { username, password } = req.body;

  if (!username || !password) {
    return res.status(400).json({ error: "Kullanıcı adı ve şifre gereklidir" });
  }

  if (password.length < 8) {
    return res.status(400).json({ error: "Şifre en az 8 karakter olmalı" });
  }

  const users = getUsers();

  if (users[username]) {
    return res.status(400).json({ error: "Kullanıcı adı zaten kullanımda" });
  }

  try {
    const { username, password, gender } = req.body;
    const hashedPassword = await bcrypt.hash(password, 10);

    // Set color based on gender
    let userColor = "#0ff"; // Default cyan
    if (gender === "erkek") userColor = "#3498db"; // Blue
    if (gender === "kız") userColor = "#e91e63"; // Pink

    users[username] = {
      password: hashedPassword,
      avatar: `https://api.dicebear.com/7.x/avataaars/svg?seed=${username}`,
      bio: "Yeni kullanıcı",
      color: userColor,
      gender: gender || "belirtilmemiş",
      bgColor: "#0a0a0a",
      font: "Segoe UI",
      isAdmin: false,
      banned: false,
      createdAt: Date.now()
    };

    saveUsers(users);
    logAdmin("ADD_USER", { username });

    res.json({ success: true, message: "Kullanıcı başarıyla oluşturuldu" });
  } catch (err) {
    console.error("Error adding user:", err);
    res.status(500).json({ error: "Kullanıcı eklenemedi" });
  }
});

// Get Rooms
app.get("/api/admin/rooms", verifyAdmin, (req, res) => {
  const rooms = [
    {
      key: "genel",
      name: "Genel",
      activeUsers: usersOnline.length,
      messageCount: getMessages("genel").length,
      createdAt: Date.now()
    },
    {
      key: "oyun",
      name: "Oyun",
      activeUsers: usersOnline.length,
      messageCount: getMessages("oyun").length,
      createdAt: Date.now()
    },
    {
      key: "spor",
      name: "Spor",
      activeUsers: usersOnline.length,
      messageCount: getMessages("spor").length,
      createdAt: Date.now()
    }
  ];
  res.json(rooms);
});

// Clear Room
app.post("/api/admin/clear-room", verifyAdmin, (req, res) => {
  const { room } = req.body;
  messagesByRoom[room] = [];
  const filePath = getMessagesFilePath(room);
  fs.writeFileSync(filePath, JSON.stringify([]));
  logAdmin("CLEAR_ROOM", { room });

  res.json({ success: true });
});

app.get("/clear-messages", (req, res) => {
  const room = req.query.room || "genel";
  messagesByRoom[room] = [];
  fs.writeFileSync(`messages_${room}.json`, JSON.stringify([]));
  res.json({ success: true });
});

app.get("/game", (req, res) => {
  res.sendFile(__dirname + "/public/game/index.html");
});

app.get("/admin", (req, res) => {
  res.sendFile(__dirname + "/public/admin/index.html");
});

app.get("/game/xox", (req, res) => {
  res.sendFile(__dirname + "/public/game/xox.html");
});

const PORT = process.env.PORT || 3001;
http.listen(PORT, () => {
  console.log(`Server çalışıyor: http://localhost:${PORT}`);
});
