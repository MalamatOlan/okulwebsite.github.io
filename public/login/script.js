// DOM Elements
const loginForm = document.getElementById("login-form");
const usernameInput = document.getElementById("username");
const passwordInput = document.getElementById("password");
const togglePasswordBtn = document.getElementById("togglePassword");
const rememberCheckbox = document.getElementById("remember");
const messageBox = document.getElementById("message");
const submitBtn = document.getElementById("submitBtn");
const btnText = document.querySelector(".btn-text");
const btnLoader = document.querySelector(".btn-loader");

// Show Message
function showMessage(msg, type) {
    messageBox.textContent = msg;
    messageBox.className = `alert-box ${type} show`;
}

function hideMessage() {
    messageBox.className = "alert-box";
}

// Toggle Password Visibility
togglePasswordBtn.addEventListener("click", (e) => {
    e.preventDefault();
    const isPassword = passwordInput.type === "password";
    passwordInput.type = isPassword ? "text" : "password";
    togglePasswordBtn.textContent = isPassword ? "🙈" : "👁️";
});

// Load saved username
window.addEventListener("load", () => {
    const savedUsername = localStorage.getItem("savedUsername");
    if (savedUsername) {
        usernameInput.value = savedUsername;
        rememberCheckbox.checked = true;
        usernameInput.focus();
    } else {
        passwordInput.focus();
    }
});

// Form Submit
loginForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    
    const username = usernameInput.value.trim();
    const password = passwordInput.value;
    const remember = rememberCheckbox.checked;
    
    // Validation
    if (!username) {
        showMessage("❌ Kullanıcı adı boş olamaz!", "error");
        usernameInput.focus();
        return;
    }
    
    if (password.length < 8) {
        showMessage("❌ Şifre en az 8 karakter olmalı!", "error");
        passwordInput.focus();
        return;
    }
    
    // Disable button and show loader
    submitBtn.disabled = true;
    btnText.style.display = "none";
    btnLoader.style.display = "inline-block";
    hideMessage();
    
    try {
        const response = await fetch("/login", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ username, password })
        });
        
        const data = await response.json();
        
        if (data.success) {
            // Save username if checked
            if (remember) {
                localStorage.setItem("savedUsername", username);
            } else {
                localStorage.removeItem("savedUsername");
            }
            
            showMessage("✅ " + data.message, "success");
            setTimeout(() => {
                window.location.href = `/chat/index.html?user=${encodeURIComponent(data.username)}`;
            }, 800);
        } else {
            showMessage("❌ " + (data.message || "Giriş başarısız!"), "error");
            submitBtn.disabled = false;
            btnText.style.display = "inline";
            btnLoader.style.display = "none";
            passwordInput.focus();
            passwordInput.select();
        }
    } catch (error) {
        console.error("Login Error:", error);
        showMessage("❌ Bir hata oluştu. Lütfen tekrar deneyiniz!", "error");
        submitBtn.disabled = false;
        btnText.style.display = "inline";
        btnLoader.style.display = "none";
    }
});

// Clear message on input change
usernameInput.addEventListener("input", hideMessage);
passwordInput.addEventListener("input", hideMessage);

// Enter key handling
usernameInput.addEventListener("keypress", (e) => {
    if (e.key === "Enter") {
        passwordInput.focus();
    }
});

passwordInput.addEventListener("keypress", (e) => {
    if (e.key === "Enter") {
        loginForm.dispatchEvent(new Event("submit"));
    }
});
