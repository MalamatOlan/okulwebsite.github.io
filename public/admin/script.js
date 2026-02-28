let adminToken = null;
let currentRoomFilter = 'genel';

// DOM Elements
const loginSection = document.getElementById('loginSection');
const dashboardSection = document.getElementById('dashboardSection');
const loginForm = document.getElementById('loginForm');
const adminTokenInput = document.getElementById('adminToken');
const loginError = document.getElementById('loginError');
const logoutBtn = document.getElementById('logoutBtn');
const navButtons = document.querySelectorAll('.nav-btn');
const tabContents = document.querySelectorAll('.tab-content');
const addUserForm = document.getElementById('addUserForm');
const roomFilter = document.getElementById('roomFilter');
const refreshMessagesBtn = document.getElementById('refreshMessages');
const refreshUsersBtn = document.getElementById('refreshUsers');

// Handle Login
loginForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    adminToken = adminTokenInput.value;

    try {
        const response = await fetch('/api/admin/verify', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${adminToken}`
            }
        });

        if (response.ok) {
            loginError.textContent = '';
            adminTokenInput.value = '';
            loginSection.style.display = 'none';
            dashboardSection.style.display = 'block';
            loadDashboard();
        } else {
            loginError.textContent = 'Geçersiz admin token!';
        }
    } catch (error) {
        loginError.textContent = 'Hata: ' + error.message;
    }
});

// Handle Logout
logoutBtn.addEventListener('click', () => {
    adminToken = null;
    loginSection.style.display = 'flex';
    dashboardSection.style.display = 'none';
    adminTokenInput.value = '';
    localStorage.removeItem('adminToken');
});

// Tab Navigation
navButtons.forEach(btn => {
    btn.addEventListener('click', () => {
        navButtons.forEach(b => b.classList.remove('active'));
        tabContents.forEach(tc => tc.classList.remove('active'));

        btn.classList.add('active');
        const tabId = btn.getAttribute('data-tab');
        document.getElementById(tabId).classList.add('active');

        if (tabId === 'users') loadUsers();
        else if (tabId === 'add-user') setupAddUserForm();
        else if (tabId === 'messages') loadMessages();
        else if (tabId === 'rooms') loadRooms();
        else if (tabId === 'stats') loadStats();
    });
});

// Load Dashboard
async function loadDashboard() {
    loadStats();
}

// Load Stats
async function loadStats() {
    try {
        const response = await fetch('/api/admin/stats', {
            headers: { 'Authorization': `Bearer ${adminToken}` }
        });

        if (response.ok) {
            const data = await response.json();
            document.getElementById('totalUsers').textContent = data.totalUsers || 0;
            document.getElementById('activeUsers').textContent = data.activeUsers || 0;
            document.getElementById('totalMessages').textContent = data.totalMessages || 0;
            document.getElementById('bannedUsers').textContent = data.bannedUsers || 0;
        }
    } catch (error) {
        console.error('İstatistik yüklenirken hata:', error);
    }
}

// Load Users
async function loadUsers() {
    try {
        const response = await fetch('/api/admin/users', {
            headers: { 'Authorization': `Bearer ${adminToken}` }
        });

        if (response.ok) {
            const users = await response.json();
            renderUsersTable(users);
        }
    } catch (error) {
        console.error('Kullanıcılar yüklenirken hata:', error);
    }
}

// Render Users Table
function renderUsersTable(users) {
    const tbody = document.getElementById('usersTableBody');
    tbody.innerHTML = '';

    users.forEach(user => {
        const row = document.createElement('tr');
        const statusClass = user.banned ? 'status-banned' : 'status-active';
        const statusText = user.banned ? 'Banlanmış' : 'Aktif';

        row.innerHTML = `
            <td>${user.username}</td>
            <td>${user.email || '-'}</td>
            <td><span class="user-status ${statusClass}">${statusText}</span></td>
            <td>
                <div class="user-actions">
                    ${user.banned ?
                `<button class="btn-small btn-unban" onclick="unbanUser('${user.username}')">Yasağı Kaldır</button>` :
                `<button class="btn-small btn-ban" onclick="banUser('${user.username}')">Banlama</button>`
            }
                    <button class="btn-small btn-delete" onclick="deleteUser('${user.username}')">Sil</button>
                </div>
            </td>
        `;
        tbody.appendChild(row);
    });
}

// Ban User
async function banUser(username) {
    if (!confirm(`${username} kullanıcısını banlamak istediğinize emin misiniz?`)) return;

    try {
        const response = await fetch('/api/admin/ban-user', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${adminToken}`
            },
            body: JSON.stringify({ username })
        });

        if (response.ok) {
            alert('Kullanıcı banlandı!');
            loadUsers();
        } else {
            alert('Hata: Kullanıcı banlanamadı!');
        }
    } catch (error) {
        alert('Hata: ' + error.message);
    }
}

// Unban User
async function unbanUser(username) {
    if (!confirm(`${username} kullanıcısının yasağını kaldırmak istediğinize emin misiniz?`)) return;

    try {
        const response = await fetch('/api/admin/unban-user', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${adminToken}`
            },
            body: JSON.stringify({ username })
        });

        if (response.ok) {
            alert('Yasak kaldırıldı!');
            loadUsers();
        } else {
            alert('Hata: Yasak kaldırılamadı!');
        }
    } catch (error) {
        alert('Hata: ' + error.message);
    }
}

// Delete User
async function deleteUser(username) {
    if (!confirm(`${username} kullanıcısını silmek istediğinize emin misiniz? Bu işlem geri alınamaz!`)) return;

    try {
        const response = await fetch('/api/admin/delete-user', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${adminToken}`
            },
            body: JSON.stringify({ username })
        });

        if (response.ok) {
            alert('Kullanıcı silindi!');
            loadUsers();
        } else {
            alert('Hata: Kullanıcı silinemedi!');
        }
    } catch (error) {
        alert('Hata: ' + error.message);
    }
}

// Setup Add User Form
function setupAddUserForm() {
    addUserForm.reset();
    document.getElementById('addUserMessage').className = 'message-box';
}

// Handle Add User Form
addUserForm.addEventListener('submit', async (e) => {
    e.preventDefault();

    const username = document.getElementById('newUsername').value.trim();
    const password = document.getElementById('newPassword').value;
    const confirmPassword = document.getElementById('confirmPassword').value;
    const gender = document.getElementById('newGender').value;
    const messageBox = document.getElementById('addUserMessage');

    // Validation
    if (!username) {
        showAddUserMessage('Kullanıcı adı boş olamaz!', 'error', messageBox);
        return;
    }

    if (password.length < 8) {
        showAddUserMessage('Şifre en az 8 karakter olmalı!', 'error', messageBox);
        return;
    }

    if (password !== confirmPassword) {
        showAddUserMessage('Şifreler eşleşmiyor!', 'error', messageBox);
        return;
    }

    try {
        const response = await fetch('/api/admin/add-user', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${adminToken}`
            },
            body: JSON.stringify({ username, password, gender })
        });

        const data = await response.json();

        if (response.ok) {
            showAddUserMessage('✅ Kullanıcı başarıyla oluşturuldu!', 'success', messageBox);
            addUserForm.reset();
            setTimeout(() => {
                messageBox.className = 'message-box';
            }, 3000);
        } else {
            showAddUserMessage('❌ ' + (data.error || 'Hata oluştu'), 'error', messageBox);
        }
    } catch (error) {
        showAddUserMessage('❌ Hata: ' + error.message, 'error', messageBox);
    }
});

// Show message in add user form
function showAddUserMessage(msg, type, messageBox) {
    messageBox.textContent = msg;
    messageBox.className = `message-box show ${type}`;
}

// Load Messages
async function loadMessages() {
    try {
        const response = await fetch('/api/admin/all-messages', {
            headers: { 'Authorization': `Bearer ${adminToken}` }
        });

        if (response.ok) {
            const allMessages = await response.json();
            const room = roomFilter.value || 'genel';

            if (room) {
                renderMessages(allMessages[room] || [], room);
            } else {
                // Show all messages from all rooms
                const combined = [];
                for (const [roomName, messages] of Object.entries(allMessages)) {
                    messages.forEach(msg => {
                        combined.push({ ...msg, room: roomName });
                    });
                }
                renderAllMessages(combined);
            }
        }
    } catch (error) {
        console.error('Mesajlar yüklenirken hata:', error);
    }
}

// Render Messages for single room
function renderMessages(messages, room) {
    const container = document.getElementById('messagesContainer');
    container.innerHTML = '';

    if (messages.length === 0) {
        container.innerHTML = '<p style="text-align: center; color: #999; padding: 20px;">Mesaj yok</p>';
        return;
    }

    messages.slice().reverse().forEach(msg => {
        const date = new Date(msg.timestamp);
        const timeStr = date.toLocaleTimeString('tr-TR');

        const item = document.createElement('div');
        item.className = 'message-item';
        item.innerHTML = `
            <div class="message-info">
                <div class="message-user">${escapeHtml(msg.user)}</div>
                <div class="message-text">${escapeHtml(msg.text)}</div>
                <div class="message-time">${timeStr}</div>
            </div>
            <div class="message-actions">
                <button class="btn-small btn-delete" onclick="deleteMessage('${room}', '${msg.id}')">Sil</button>
            </div>
        `;
        container.appendChild(item);
    });
}

// Render All Messages from all rooms
function renderAllMessages(messages) {
    const container = document.getElementById('messagesContainer');
    container.innerHTML = '';

    if (messages.length === 0) {
        container.innerHTML = '<p style="text-align: center; color: #999; padding: 20px;">Mesaj yok</p>';
        return;
    }

    messages.slice().reverse().forEach(msg => {
        const date = new Date(msg.timestamp);
        const timeStr = date.toLocaleTimeString('tr-TR');

        const item = document.createElement('div');
        item.className = 'message-item';
        item.innerHTML = `
            <div class="message-info">
                <div style="font-size: 12px; color: #667eea; margin-bottom: 3px;">📍 ${msg.room}</div>
                <div class="message-user">${escapeHtml(msg.user)}</div>
                <div class="message-text">${escapeHtml(msg.text)}</div>
                <div class="message-time">${timeStr}</div>
            </div>
            <div class="message-actions">
                <button class="btn-small btn-delete" onclick="deleteMessage('${msg.room}', '${msg.id}')">Sil</button>
            </div>
        `;
        container.appendChild(item);
    });
}

// Delete Message
async function deleteMessage(room, messageId) {
    // if (!confirm('Bu mesajı silmek istediğinize emin misiniz?')) return;

    try {
        const response = await fetch('/api/admin/delete-message', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${adminToken}`
            },
            body: JSON.stringify({ room, messageId })
        });

        if (response.ok) {
            loadMessages();
        } else {
            alert('Mesaj silinemedi!');
        }
    } catch (error) {
        alert('Hata: ' + error.message);
    }
}

// Load Rooms
async function loadRooms() {
    try {
        const response = await fetch('/api/admin/rooms', {
            headers: { 'Authorization': `Bearer ${adminToken}` }
        });

        if (response.ok) {
            const rooms = await response.json();
            renderRooms(rooms);
        }
    } catch (error) {
        console.error('Odalar yüklenirken hata:', error);
    }
}

// Render Rooms
function renderRooms(rooms) {
    const grid = document.getElementById('roomsGrid');
    grid.innerHTML = '';

    rooms.forEach(room => {
        const card = document.createElement('div');
        card.className = 'room-card';
        card.innerHTML = `
            <div class="room-name">${room.name}</div>
            <div class="room-stat">
                <span>Aktif Kullanıcı:</span>
                <strong>${room.activeUsers}</strong>
            </div>
            <div class="room-stat">
                <span>Toplam Mesaj:</span>
                <strong>${room.messageCount}</strong>
            </div>
            <div class="room-stat">
                <span>Oluşturulma:</span>
                <strong>${new Date(room.createdAt).toLocaleDateString('tr-TR')}</strong>
            </div>
            <div class="room-actions">
                <button class="btn-primary" onclick="clearRoom('${room.key}')">Temizle</button>
            </div>
        `;
        grid.appendChild(card);
    });
}

// Clear Room
async function clearRoom(roomKey) {
    if (!confirm('Bu odanın tüm mesajlarını silmek istediğinize emin misiniz?')) return;

    try {
        const response = await fetch('/api/admin/clear-room', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${adminToken}`
            },
            body: JSON.stringify({ room: roomKey })
        });

        if (response.ok) {
            alert('Oda temizlendi!');
            loadRooms();
        } else {
            alert('Oda temizlenemedi!');
        }
    } catch (error) {
        alert('Hata: ' + error.message);
    }
}

// Event Listeners
roomFilter.addEventListener('change', loadMessages);
refreshMessagesBtn.addEventListener('click', loadMessages);
refreshUsersBtn.addEventListener('click', loadUsers);

// Escape HTML
function escapeHtml(text) {
    const div = document.createElement('div');
    div.textContent = text;
    return div.innerHTML;
}

// Check auth on load
window.addEventListener('load', () => {
    const savedToken = localStorage.getItem('adminToken');
    if (savedToken) {
        adminToken = savedToken;
        loginSection.style.display = 'none';
        dashboardSection.style.display = 'block';
        loadDashboard();
    }
});

// Save token to localStorage
loginForm.addEventListener('submit', () => {
    localStorage.setItem('adminToken', adminToken);
});
