const express = require("express");
const fs = require("fs");
const path = require("path");
const bcrypt = require("bcrypt");
const mongoose = require("mongoose");
require("dotenv").config();

const app = express();
const http = require("http").createServer(app);
const io = require("socket.io")(http);

app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// MongoDB Connection
mongoose.connect(process.env.MONGODB_URI)
  .then(() => console.log("MongoDB Bağlantısı Başarılı ✅"))
  .catch(err => console.error("MongoDB Bağlantı Hatası ❌:", err));

// Schemas
const userSchema = new mongoose.Schema({
  username: { type: String, required: true, unique: true },
  password: { type: String, required: true },
  avatar: { type: String, default: "" },
  bio: { type: String, default: "Henüz biyografi yok" },
  color: { type: String, default: "#0ff" },
  bgColor: { type: String, default: "#0a0a0a" },
  font: { type: String, default: "Segoe UI" },
  isAdmin: { type: Boolean, default: false },
  isBanned: { type: Boolean, default: false },
  banReason: { type: String, default: "" },
  bannedAt: { type: Number, default: null },
  isMuted: { type: Boolean, default: false },
  mutedUntil: { type: Number, default: null },
  createdAt: { type: Number, default: Date.now },
  lastSeen: { type: Number, default: Date.now },
  grade: { type: String, default: "" },
  instagram: { type: String, default: "" },
  hobby: { type: String, default: "" }
});

const messageSchema = new mongoose.Schema({
  id: String,
  user: String,
  text: String,
  avatar: String,
  color: String,
  userStyle: Object,
  room: String,
  timestamp: { type: Number, default: Date.now }
});

const scoreSchema = new mongoose.Schema({
  username: String,
  score: Number,
  date: { type: Number, default: Date.now }
});

const User = mongoose.model("User", userSchema);
const Message = mongoose.model("Message", messageSchema);
const Score = mongoose.model("Score", scoreSchema);

const BASE_DIR = path.dirname(__filename);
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

// Helper functions removed as we now use MongoDB directly in routes


app.get("/api/scores", async (req, res) => {
  const period = req.query.period || "all";
  const now = Date.now();

  let filter = {};
  if (period === "daily") {
    filter.date = { $gt: now - 24 * 60 * 60 * 1000 };
  } else if (period === "weekly") {
    filter.date = { $gt: now - 7 * 24 * 60 * 60 * 1000 };
  }

  try {
    const scores = await Score.find(filter).sort({ score: -1 });

    // Get best score per user
    const bestPerUser = {};
    scores.forEach(s => {
      if (!bestPerUser[s.username] || s.score > bestPerUser[s.username].score) {
        bestPerUser[s.username] = s;
      }
    });

    const result = Object.values(bestPerUser)
      .sort((a, b) => b.score - a.score)
      .slice(0, 10);

    res.json(result);
  } catch (err) {
    res.status(500).json({ success: false, message: "Skorlar alınamadı" });
  }
});

app.post("/api/scores", async (req, res) => {
  const { username, score } = req.body;
  if (!username || typeof score !== 'number') {
    return res.status(400).json({ success: false, message: "Geçersiz veri" });
  }

  try {
    const newScore = new Score({ username, score, date: Date.now() });
    await newScore.save();
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ success: false, message: "Skor kaydedilemedi" });
  }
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

  try {
    const user = await User.findOne({ username });

    if (!user) {
      return res.status(401).json({ success: false, message: "Kullanıcı bulunamadı!" });
    }

    const match = await bcrypt.compare(password, user.password);
    if (!match) {
      return res.status(401).json({ success: false, message: "Şifre yanlış!" });
    }

    user.lastSeen = Date.now();
    await user.save();

    res.json({
      success: true,
      username: username,
      user: user,
      message: "Giriş başarılı!"
    });
  } catch (err) {
    res.status(500).json({ success: false, message: "Giriş yapılamadı" });
  }
});


app.post("/profile", async (req, res) => {
  const { username, avatar, bio, color, bgColor, font } = req.body;
  try {
    const user = await User.findOne({ username });

    if (user) {
      if (avatar) user.avatar = avatar;
      if (bio) user.bio = bio;
      if (color) user.color = color;
      if (bgColor) user.bgColor = bgColor;
      if (font) user.font = font;
      if (req.body.grade) user.grade = req.body.grade;
      if (req.body.instagram) user.instagram = req.body.instagram;
      if (req.body.hobby) user.hobby = req.body.hobby;

      await user.save();
      res.json({ success: true, user });
    } else {
      res.status(404).json({ success: false, message: "Kullanıcı bulunamadı!" });
    }
  } catch (err) {
    res.status(500).json({ success: false, message: "Profil güncellenemedi" });
  }
});


app.get("/user/:username", async (req, res) => {
  try {
    const user = await User.findOne({ username: req.params.username });
    if (user) {
      res.json({
        username: user.username,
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
  } catch (err) {
    res.status(500).json({ error: "Kullanıcı bilgisi alınamadı" });
  }
});


app.get("/admin/users", verifyAdminToken, async (req, res) => {
  try {
    const users = await User.find({});
    const userList = users.map(u => ({
      username: u.username,
      avatar: u.avatar,
      bio: u.bio,
      isAdmin: u.isAdmin || false,
      isMuted: u.isMuted || false,
      mutedUntil: u.mutedUntil,
      isBanned: u.isBanned || false,
      lastSeen: u.lastSeen
    }));
    res.json(userList);
    logAdmin('ADMIN_LIST', { count: userList.length, admin: 'unknown' });
  } catch (err) {
    res.status(500).json({ error: "Kullanıcı listesi alınamadı" });
  }
});


app.post("/admin/set-admin", verifyAdminToken, async (req, res) => {
  const { adminUsername, targetUsername, isAdmin } = req.body;

  try {
    const admin = await User.findOne({ username: adminUsername });
    if (!admin || !admin.isAdmin) {
      return res.status(403).json({ success: false, message: "Admin yetkin yok!" });
    }

    const target = await User.findOne({ username: targetUsername });
    if (target) {
      target.isAdmin = isAdmin;
      await target.save();
      io.emit("user updated", { username: targetUsername, isAdmin });
      logAdmin('SET_ADMIN', { admin: adminUsername, target: targetUsername, isAdmin });
      res.json({ success: true, message: `${targetUsername} artık ${isAdmin ? 'admin' : 'kullanıcı'}` });
    } else {
      res.status(404).json({ success: false, message: "Kullanıcı bulunamadı!" });
    }
  } catch (err) {
    res.status(500).json({ success: false, message: "İşlem yapılamadı" });
  }
});


app.post("/admin/ban", verifyAdminToken, async (req, res) => {
  const { adminUsername, targetUsername, reason } = req.body;

  try {
    const admin = await User.findOne({ username: adminUsername });
    if (!admin || !admin.isAdmin) {
      return res.status(403).json({ success: false, message: "Admin yetkin yok!" });
    }

    const target = await User.findOne({ username: targetUsername });
    if (target) {
      target.isBanned = true;
      target.banReason = reason || "Yasaklandı";
      target.bannedAt = Date.now();
      await target.save();
      io.emit("user banned", { username: targetUsername, reason });
      res.json({ success: true, message: `${targetUsername} banlandı!` });
    } else {
      res.status(404).json({ success: false, message: "Kullanıcı bulunamadı!" });
    }
  } catch (err) {
    res.status(500).json({ success: false, message: "Banlanamadı" });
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

app.post("/admin/delete-user", verifyAdminToken, async (req, res) => {
  const { adminUsername, targetUsername } = req.body;

  try {
    const admin = await User.findOne({ username: adminUsername });
    if (!admin || !admin.isAdmin) {
      return res.status(403).json({ success: false, message: "Admin yetkin yok!" });
    }

    if (targetUsername === adminUsername) {
      return res.status(400).json({ success: false, message: "Kendini silemezsin!" });
    }

    const deleted = await User.findOneAndDelete({ username: targetUsername });
    if (!deleted) {
      return res.status(404).json({ success: false, message: "Kullanıcı bulunamadı!" });
    }

    io.emit("user banned", { username: targetUsername, reason: "Hesabın silindi." });
    logAdmin("DELETE_USER", { admin: adminUsername, target: targetUsername });
    res.json({ success: true, message: `${targetUsername} silindi!` });
  } catch (err) {
    res.status(500).json({ success: false, message: "Silinemedi" });
  }
});


app.post("/admin/create-user", verifyAdminToken, async (req, res) => {
  const { adminUsername, newUsername, newPassword } = req.body;

  try {
    const admin = await User.findOne({ username: adminUsername });
    if (!admin || !admin.isAdmin) {
      return res.status(403).json({ success: false, message: "Admin yetkin yok!" });
    }

    if (!newUsername || !newPassword) {
      return res.status(400).json({ success: false, message: "Kullanıcı adı ve şifre zorunludur!" });
    }

    const exists = await User.findOne({ username: newUsername });
    if (exists) {
      return res.status(400).json({ success: false, message: "Bu kullanıcı adı zaten mevcut!" });
    }

    const hashed = await bcrypt.hash(newPassword, 10);
    const newUser = new User({
      username: newUsername,
      password: hashed,
      avatar: `https://api.dicebear.com/7.x/avataaars/svg?seed=${newUsername}`,
    });

    await newUser.save();
    logAdmin("CREATE_USER", { admin: adminUsername, newUser: newUsername });
    res.json({ success: true, message: `${newUsername} başarıyla oluşturuldu!` });
  } catch (err) {
    res.status(500).json({ success: false, message: "Oluşturulamadı" });
  }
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

  socket.on("join", async (data) => {
    currentUser = data.username;
    currentRoom = data.room || "genel";

    socketRooms[socket.id] = currentRoom;
    socket.join(currentRoom);
    if (currentUser) {
      socket.join(currentUser.toLowerCase().trim());
    }

    if (!usersOnline.includes(currentUser)) {
      usersOnline.push(currentUser);
    }

    io.emit("user list", usersOnline);

    try {
      const messages = await Message.find({ room: currentRoom }).sort({ timestamp: -1 }).limit(50);
      socket.emit("chat history", messages.reverse());
    } catch (err) {
      console.error("History error:", err);
    }

    io.to(currentRoom).emit("system message", { text: `${currentUser} sohbete katıldı`, room: currentRoom });
  });

  socket.on("join room", async (room) => {
    if (rooms[room] && room !== currentRoom) {
      const oldRoom = currentRoom;
      currentRoom = room;

      socket.leave(oldRoom);
      socket.join(currentRoom);
      socketRooms[socket.id] = currentRoom;

      io.to(oldRoom).emit("system message", { text: `${currentUser} odadan ayrıldı`, room: oldRoom });
      io.to(currentRoom).emit("system message", { text: `${currentUser} ${rooms[room].name} odasına katıldı`, room: currentRoom });

      try {
        const messages = await Message.find({ room: currentRoom }).sort({ timestamp: -1 }).limit(50);
        socket.emit("chat history", messages.reverse());
      } catch (err) {
        console.error("History error:", err);
      }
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

  socket.on("chat message", async (data) => {
    try {
      const userData = await User.findOne({ username: currentUser });

      if (userData && userData.isBanned) {
        socket.emit("error", { message: "Banlısın! Chat kullanamazsın." });
        return;
      }

      if (userData && userData.isMuted && userData.mutedUntil && userData.mutedUntil > Date.now()) {
        const remaining = Math.ceil((userData.mutedUntil - Date.now()) / 60000);
        socket.emit("error", { message: `Susturuldun! ${remaining} dakika sonra konuşabilirsin.` });
        return;
      }

      const msgData = {
        id: Date.now() + Math.random().toString(36).substring(2, 9),
        user: currentUser,
        text: data.text,
        avatar: userData.avatar || "🐕",
        color: userData.color || "#0ff",
        userStyle: data.userStyle || {},
        room: currentRoom,
        timestamp: Date.now()
      };

      const newMessage = new Message(msgData);
      await newMessage.save();
      io.to(currentRoom).emit("chat message", msgData);
    } catch (err) {
      console.error("Message save error:", err);
    }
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
app.post("/api/admin/ban-user", verifyAdmin, async (req, res) => {
  const { username } = req.body;
  try {
    const user = await User.findOne({ username });
    if (!user) return res.status(404).json({ error: "Kullanıcı bulunamadı" });

    user.isBanned = true;
    await user.save();
    logAdmin("BAN_USER", { username });
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: "Banlanamadı" });
  }
});

// Unban User
app.post("/api/admin/unban-user", verifyAdmin, async (req, res) => {
  const { username } = req.body;
  try {
    const user = await User.findOne({ username });
    if (!user) return res.status(404).json({ error: "Kullanıcı bulunamadı" });

    user.isBanned = false;
    await user.save();
    logAdmin("UNBAN_USER", { username });
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: "Ban kaldırılamadı" });
  }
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
app.get("/api/admin/messages", verifyAdmin, async (req, res) => {
  const room = req.query.room || "genel";
  try {
    const messages = await Message.find({ room }).sort({ timestamp: -1 }).limit(100);
    res.json(messages.reverse());
  } catch (err) {
    res.status(500).json({ error: "Mesajlar alınamadı" });
  }
});

// Delete Message
app.post("/api/admin/delete-message", verifyAdmin, async (req, res) => {
  const { room, messageId } = req.body;
  try {
    await Message.findOneAndDelete({ id: messageId });
    logAdmin("DELETE_MESSAGE", { room, messageId });
    io.to(room).emit("message deleted", { room, messageId });
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: "Mesaj silinemedi" });
  }
});

// Get All Messages (All Rooms)
app.get("/api/admin/all-messages", verifyAdmin, async (req, res) => {
  try {
    const allMessages = {};
    for (const room of ["genel", "oyun", "spor"]) {
      allMessages[room] = await Message.find({ room }).sort({ timestamp: -1 }).limit(50);
    }
    res.json(allMessages);
  } catch (err) {
    res.status(500).json({ error: "Mesajlar alınamadı" });
  }
});


// Add User
app.post("/api/admin/add-user", verifyAdmin, async (req, res) => {
  const { username, password, gender } = req.body;

  if (!username || !password) {
    return res.status(400).json({ error: "Kullanıcı adı ve şifre gereklidir" });
  }

  try {
    const exists = await User.findOne({ username });
    if (exists) return res.status(400).json({ error: "Kullanıcı adı zaten kullanımda" });

    const hashedPassword = await bcrypt.hash(password, 10);
    let userColor = "#0ff";
    if (gender === "erkek") userColor = "#3498db";
    if (gender === "kız") userColor = "#e91e63";

    const newUser = new User({
      username,
      password: hashedPassword,
      avatar: `https://api.dicebear.com/7.x/avataaars/svg?seed=${username}`,
      bio: "Yeni kullanıcı",
      color: userColor,
      grade: req.body.grade || "",
      instagram: req.body.instagram || "",
      hobby: req.body.hobby || ""
    });

    await newUser.save();
    logAdmin("ADD_USER", { username });
    res.json({ success: true, message: "Kullanıcı başarıyla oluşturuldu" });
  } catch (err) {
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
app.post("/api/admin/clear-room", verifyAdmin, async (req, res) => {
  const { room } = req.body;
  try {
    await Message.deleteMany({ room });
    logAdmin("CLEAR_ROOM", { room });
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: "Oda temizlenemedi" });
  }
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
