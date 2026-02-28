const socket = io();
const chatBox = document.getElementById("chat-box");
const usersList = document.getElementById("users");
const messageInput = document.getElementById("message");
let currentUser = "";
let currentRoom = "genel";
let userAvatar = "👤";
function getAdminToken() { return localStorage.getItem("ADMIN_TOKEN") || "DEV_ADMIN_TOKEN"; }

const params = new URLSearchParams(window.location.search);
currentUser = params.get("user") ? params.get("user").trim() : "";

if (!currentUser) {
  alert("Lütfen giriş yapın!");
  window.location.href = "../login/index.html";
} else {
  loadUserProfile();
  socket.emit("join", { username: currentUser, room: currentRoom });

  // --- Message Handling ---
  socket.on("chat history", (messages) => {
    chatBox.innerHTML = "";
    messages.filter(m => !m.room || m.room === currentRoom).forEach(data => addMessageToChat(data));
  });

  socket.on("chat message", (data) => addMessageToChat(data));

  function addMessageToChat(data) {
    if (data.room && data.room !== currentRoom) return;

    const div = document.createElement("div");
    const isOwn = data.user === currentUser;
    div.className = `message ${isOwn ? 'own-message' : ''}`;
    div.setAttribute("data-id", data.id);

    const time = data.timestamp ? new Date(data.timestamp).toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' }) : new Date().toLocaleTimeString();

    // Apply user voice/style
    const userStyle = data.userStyle || {};
    const nameColor = data.color || userStyle.color || (isOwn ? 'var(--accent)' : 'var(--text-main)');
    const messageFont = userStyle.font || 'inherit';

    div.innerHTML = `
            <div class="message-header">
                <span class="message-user" style="color: ${nameColor}">${data.user}</span>
                <span class="message-time">${time}</span>
            </div>
            <div class="message-bubble" style="font-family: ${messageFont}">${escapeHtml(data.text)}</div>
        `;

    chatBox.appendChild(div);
    chatBox.scrollTop = chatBox.scrollHeight;
  }

  socket.on("message deleted", (data) => {
    const msgDiv = document.querySelector(`.message[data-id="${data.messageId}"]`);
    if (msgDiv) {
      msgDiv.style.opacity = "0";
      setTimeout(() => msgDiv.remove(), 300);
    }
  });

  async function sendMessage() {
    const text = messageInput.value.trim();
    if (!text) return;

    // Get current user style
    const res = await fetch(`/user/${currentUser}`);
    const userData = await res.json();
    const userStyle = {
      color: userData.color || '#22d3ee',
      font: userData.font || 'Outfit'
    };

    socket.emit("chat message", {
      user: currentUser,
      text,
      avatar: userAvatar,
      room: currentRoom,
      userStyle: userStyle
    });
    messageInput.value = "";
    messageInput.style.height = "auto";
  }

  document.getElementById("send-btn").addEventListener("click", sendMessage);
  messageInput.addEventListener("keypress", (e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); sendMessage(); } });

  // --- Typing Indicator ---
  let typingTimeout;
  messageInput.addEventListener("input", () => {
    socket.emit("typing");
    clearTimeout(typingTimeout);
    typingTimeout = setTimeout(() => socket.emit("stop typing"), 1000);
  });

  socket.on("typing", (users) => {
    const typing = users.filter(u => u !== currentUser);
    const indicator = document.getElementById("typing-indicator");
    indicator.textContent = typing.length > 0 ? `${typing.join(", ")} yazıyor...` : "";
  });

  socket.on("system message", (data) => {
    const banner = document.getElementById("system-notification-banner");
    const text = data.text || data.msg || data;

    // If it's a game invite, we still might want it to pop up but lets keep it in the banner
    banner.innerHTML = `🔔 <strong>${data.user || 'SİSTEM'}</strong>: ${text}`;
    banner.style.display = "block";
    banner.style.color = data.color || "var(--accent)";

    // Auto-hide banner after 4 seconds
    if (window.bannerTimeout) clearTimeout(window.bannerTimeout);
    window.bannerTimeout = setTimeout(() => {
      banner.style.display = "none";
    }, 4000);
  });

  // --- Room Navigation ---
  document.querySelectorAll(".room-btn").forEach(btn => {
    btn.onclick = () => {
      const nextRoom = btn.dataset.room;
      if (nextRoom === currentRoom) return;
      document.querySelectorAll(".room-btn").forEach(b => b.classList.remove("active"));
      btn.classList.add("active");
      currentRoom = nextRoom;
      document.getElementById("current-room-name").textContent = `💬 ${btn.textContent.trim()}`;
      chatBox.innerHTML = "";
      socket.emit("join room", currentRoom);
    };
  });

  // --- Online Users ---
  socket.on("user list", (users) => {
    document.getElementById("online-count").textContent = users.length;
    usersList.innerHTML = users.map(u => `
            <li class="${u === currentUser ? 'current-user' : ''}" onclick="showUserProfile('${u}')">
                <span>${u}</span>
                <small>${u === currentUser ? '(Sen)' : ''}</small>
            </li>
        `).join("");
  });

  // --- Modals Toggle ---
  const toggleModal = (id, show) => document.getElementById(id).classList.toggle("show", show);
  document.getElementById("settings-btn").onclick = () => toggleModal("settings-modal", true);
  document.getElementById("close-settings").onclick = () => toggleModal("settings-modal", false);
  document.getElementById("admin-btn").onclick = () => { toggleModal("admin-modal", true); loadAdminUsers(); };
  document.getElementById("close-admin").onclick = () => toggleModal("admin-modal", false);
  document.getElementById("logout-btn").onclick = () => { socket.emit("logout"); window.location.href = "/"; };
  document.getElementById("open-game").onclick = () => {
    const frame = document.getElementById("game-frame");
    document.querySelector(".game-window .modal-header h2").innerHTML = "🎮 Block Blast";
    frame.src = "/game/index.html?user=" + currentUser;
    toggleModal("game-modal", true);
  };
  document.getElementById("open-breakout").onclick = () => {
    const frame = document.getElementById("game-frame");
    document.querySelector(".game-window .modal-header h2").innerHTML = "🎾 Nebula Breakout";
    frame.src = "/game/breakout.html?user=" + currentUser;
    toggleModal("game-modal", true);
  };

  // NEW: XOX Game Event
  window.openXOX = () => {
    const frame = document.getElementById("game-frame");
    frame.src = "/game/xox?user=" + currentUser;
    toggleModal("game-modal", true);
  };

  document.getElementById("close-game").onclick = () => {
    document.getElementById("game-frame").src = "";
    toggleModal("game-modal", false);
  };

  // --- Profile & Settings ---
  async function loadUserProfile() {
    try {
      const res = await fetch(`/user/${currentUser}`);
      const data = await res.json();
      if (!data.username) return;

      userAvatar = data.avatar || "👤";
      document.getElementById("my-username").textContent = data.username;
      document.getElementById("my-bio").textContent = data.bio || "Nebula kullanıcısı";

      const avatarMain = document.getElementById("my-avatar");
      if (userAvatar.startsWith("http")) {
        avatarMain.innerHTML = `<img src="${userAvatar}" class="avatar-img">`;
      } else {
        avatarMain.textContent = userAvatar;
      }

      if (data.isAdmin) document.getElementById("admin-btn").style.display = "block";
      document.getElementById("bio-input").value = data.bio || "";
      updateSettingsPreview();
    } catch (err) { console.error(err); }
  }

  function updateSettingsPreview() {
    const img = document.getElementById("settings-avatar-img");
    const emoji = document.getElementById("settings-avatar-emoji");
    if (userAvatar.startsWith("http")) {
      img.src = userAvatar; img.style.display = "block"; emoji.style.display = "none";
    } else {
      emoji.textContent = userAvatar; emoji.style.display = "block"; img.style.display = "none";
    }
  }

  document.querySelectorAll(".avatar-option").forEach(opt => {
    opt.onclick = () => {
      document.querySelectorAll(".avatar-option").forEach(o => o.classList.remove("selected"));
      opt.classList.add("selected");
      userAvatar = opt.dataset.img || opt.dataset.emoji;
      updateSettingsPreview();
    };
  });
  document.getElementById("save-settings").onclick = async () => {
    const bio = document.getElementById("bio-input").value;

    const res = await fetch("/profile", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        username: currentUser,
        avatar: userAvatar,
        bio
      })
    });
    if ((await res.json()).success) {
      loadUserProfile();
      toggleModal("settings-modal", false);
    }
  };

  // --- Admin Panel Actions ---
  async function loadAdminUsers() {
    const res = await fetch("/admin/users", { headers: { "X-Admin-Token": getAdminToken() } });
    const users = await res.json();
    const tbody = document.querySelector("#admin-user-table tbody");
    tbody.innerHTML = users.map(u => {
      const status = `${u.isAdmin ? '👑' : ''}${u.isBanned ? ' 🚫' : ''}${u.isMuted ? ' 🔇' : ''}`;
      const online = u.isOnline ? '🟢' : '🔴';
      return `<tr data-user="${u.username}">
                <td>${u.username}</td>
                <td>${status}</td>
                <td>${online}</td>
                <td class="actions">
                  <button class="action-btn" data-action="toggle-admin">${u.isAdmin ? '❌' : '👑'}</button>
                  <button class="action-btn" data-action="ban">🚫</button>
                  <button class="action-btn" data-action="unban">✔️</button>
                  <button class="action-btn" data-action="mute">🔇</button>
                  <button class="action-btn" data-action="unmute">🎤</button>
                  <button class="action-btn" data-action="kick">👢</button>
                  <button class="action-btn" data-action="delete">🗑️</button>
                </td>
              </tr>`;
    }).join("");
  }

  document.querySelector("#admin-user-table tbody").addEventListener("click", async (e) => {
    if (!e.target.classList.contains("action-btn")) return;
    const tr = e.target.closest("tr");
    const username = tr.dataset.user;
    const action = e.target.dataset.action;
    const pathMap = {
      'toggle-admin': "/admin/set-admin",
      ban: "/admin/ban",
      unban: "/admin/unban",
      mute: "/admin/mute",
      unmute: "/admin/unmute",
      kick: "/admin/kick",
      delete: "/admin/delete-user"
    };
    const body = { adminUsername: currentUser, targetUsername: username };
    if (action === 'toggle-admin') body.isAdmin = !tr.querySelector('td:nth-child(2)').textContent.includes('👑');
    if (action === 'ban') body.reason = 'Admin kararı';
    if (action === 'mute') body.duration = 300000;
    const res = await fetch(pathMap[action], {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Admin-Token': getAdminToken() },
      body: JSON.stringify(body)
    });
    const data = await res.json();
    alert(data.message);
    loadAdminUsers();
  });

  document.querySelectorAll(".admin-tab").forEach(tab => {
    tab.onclick = () => {
      document.querySelectorAll(".admin-tab").forEach(t => t.classList.remove("active"));
      document.querySelectorAll(".admin-tab-content").forEach(c => c.classList.remove("active"));
      tab.classList.add("active");
      document.getElementById(`tab-${tab.dataset.tab}`).classList.add("active");
    };
  });

  // User Creation
  document.getElementById("btn-create-user").onclick = async () => {
    const newUsername = document.getElementById("new-user-name").value.trim();
    const newPassword = document.getElementById("new-user-password").value.trim();
    const gender = document.getElementById("new-user-gender").value;
    const msgDiv = document.getElementById("create-user-msg");

    if (!newUsername || !newPassword) {
      msgDiv.textContent = "Tüm alanları doldurun!";
      msgDiv.className = "form-feedback error";
      return;
    }

    const res = await fetch("/api/admin/add-user", {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Admin-Token": getAdminToken() },
      body: JSON.stringify({ adminUsername: currentUser, newUsername, newPassword, gender })
    });
    const data = await res.json();

    msgDiv.textContent = data.message;
    msgDiv.className = `form-feedback ${data.success ? 'success' : 'error'}`;
    if (data.success) {
      document.getElementById("new-user-name").value = "";
      document.getElementById("new-user-password").value = "";
      loadAdminUsers();
    }
  };

  // --- Utils ---
  function escapeHtml(text) {
    const div = document.createElement('div');
    div.textContent = text;
    return div.innerHTML;
  }

  window.showUserProfile = async (username) => {
    const res = await fetch(`/user/${username}`);
    const data = await res.json();
    document.getElementById("profile-username").textContent = data.username;
    document.getElementById("profile-bio").textContent = data.bio || "Sessiz bir kullanıcı...";

    const extraInfo = document.getElementById("profile-extra-info");
    extraInfo.innerHTML = `
      ${data.grade ? `<span>🎓 ${data.grade}</span>` : ''}
      ${data.hobby ? `<span style="margin-left: 10px;">🎸 ${data.hobby}</span>` : ''}
    `;

    const insta = document.getElementById("profile-instagram");
    if (data.instagram) {
      insta.textContent = `📸 @${data.instagram.replace('@', '')}`;
      insta.onclick = () => window.open(`https://instagram.com/${data.instagram.replace('@', '')}`, '_blank');
      insta.style.display = "block";
    } else {
      insta.style.display = "none";
    }

    const avatarImg = document.getElementById("profile-avatar");
    const avatarEmoji = document.getElementById("profile-emoji");

    if (data.avatar && data.avatar.startsWith("http")) {
      avatarImg.src = data.avatar; avatarImg.style.display = "block"; avatarEmoji.style.display = "none";
    } else {
      avatarEmoji.textContent = data.avatar || "🐕"; avatarEmoji.style.display = "block"; avatarImg.style.display = "none";
    }

    document.getElementById("profile-status").textContent = (Date.now() - data.lastSeen < 60000) ? "🟢 Çevrimiçi" : "🔴 Çevrimdışı";
    toggleModal("user-profile-modal", true);
  };

  document.getElementById("close-user-profile").onclick = () => toggleModal("user-profile-modal", false);

  // Emoji btn toggle
  document.getElementById("emoji-btn").onclick = (e) => {
    e.stopPropagation();
    document.getElementById("emoji-picker").classList.toggle("show");
  };

  document.addEventListener("click", (e) => {
    if (!e.target.closest(".emoji-picker") && !e.target.closest("#emoji-btn")) {
      document.getElementById("emoji-picker").classList.remove("show");
    }
  });

  document.querySelectorAll(".emoji-picker .emoji").forEach(e => {
    e.onclick = (event) => {
      event.stopPropagation();
      const emoji = e.dataset.emoji;
      const start = messageInput.selectionStart;
      const end = messageInput.selectionEnd;
      const text = messageInput.value;

      messageInput.value = text.substring(0, start) + emoji + text.substring(end);
      messageInput.setSelectionRange(start + emoji.length, start + emoji.length);
      messageInput.focus();

      // Trigger auto-resize if any
      const inputEvent = new Event('input', { bubbles: true });
      messageInput.dispatchEvent(inputEvent);
    };
  });

  // --- Mobile Menu Toggle ---
  const mobileToggle = document.getElementById("mobile-toggle");
  const sidebar = document.querySelector(".sidebar");
  const sidebarOverlay = document.getElementById("sidebar-overlay");

  function toggleSidebar() {
    mobileToggle.classList.toggle("active");
    sidebar.classList.toggle("active");
    sidebarOverlay.classList.toggle("active");
  }

  mobileToggle.onclick = (e) => {
    e.stopPropagation();
    toggleSidebar();
  };

  sidebarOverlay.onclick = toggleSidebar;

  // Close sidebar when clicking a room button on mobile
  document.querySelectorAll(".room-btn, .game-launch-btn").forEach(btn => {
    btn.addEventListener("click", () => {
      if (window.innerWidth <= 768) {
        toggleSidebar();
      }
    });
  });
}

