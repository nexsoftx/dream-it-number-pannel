/* =========================================================
   Dream IT Number Pannel — Frontend Controller (Cloud Sync)
   100% Compatible with https://number-bot.nexsoftx.workers.dev
   ========================================================= */

const WORKER_URL = "https://number-bot.nexsoftx.workers.dev";
const ORDER_DURATION_SEC = 600; // 10 minutes
const ORDER_DURATION_MS = ORDER_DURATION_SEC * 1000;

let currentCategory = "fb";
let syncTimer = null;
let countdownTimer = null;
let cachedCountries = [];
let cachedHistory = [];
let activeOrder = null;
let historyFilter = "all";
let serverTimeOffset = 0;

// Safe Storage Helper
const memStore = new Map();
function safeGet(key, useSession = false) {
  try {
    const s = useSession ? window.sessionStorage : window.localStorage;
    return s.getItem(key);
  } catch {
    return memStore.has(key) ? memStore.get(key) : null;
  }
}
function safeSet(key, val, useSession = false) {
  memStore.set(key, String(val));
  try {
    const s = useSession ? window.sessionStorage : window.localStorage;
    s.setItem(key, String(val));
  } catch {}
}
function safeRemove(key, useSession = false) {
  memStore.delete(key);
  try {
    const s = useSession ? window.sessionStorage : window.localStorage;
    s.removeItem(key);
  } catch {}
}

// Preferences
const prefs = {
  sound: safeGet("dreamit_pref_sound") !== "false",
  autoCopy: safeGet("dreamit_pref_autocopy") !== "false",
  theme: safeGet("dreamit_theme") || "light"
};

// DOM Elements
const loginScreen = document.getElementById("loginScreen");
const loginCard = document.getElementById("loginCard");
const appShell = document.getElementById("appShell");
const loginForm = document.getElementById("loginForm");
const loginUserInput = document.getElementById("loginUser");
const loginPassInput = document.getElementById("loginPass");
const rememberMeInput = document.getElementById("rememberMe");
const loginError = document.getElementById("loginError");
const loginErrorText = document.getElementById("loginErrorText");
const loginBtn = document.getElementById("loginBtn");

const loggedUserBadge = document.getElementById("loggedUserBadge");
const headerAvatar = document.getElementById("headerAvatar");
const balanceEl = document.getElementById("balanceAmount");
const stockListEl = document.getElementById("stockList");
const activeOrderBox = document.getElementById("activeOrderBox");
const orderStatusBadge = document.getElementById("orderStatusBadge");
const historyListEl = document.getElementById("historyList");
const historyCountLabel = document.getElementById("historyCountLabel");

const countrySearchInput = document.getElementById("countrySearch");
const clearSearchBtn = document.getElementById("clearSearchBtn");
const sortStockSelect = document.getElementById("sortStockSelect");
const inStockOnlyCheckbox = document.getElementById("inStockOnly");

// Stats
const statCountriesEl = document.getElementById("statCountries");
const statTotalOrdersEl = document.getElementById("statTotalOrders");
const statOtpSuccessEl = document.getElementById("statOtpSuccess");
const statSuccessRateEl = document.getElementById("statSuccessRate");

// Profile Drawer Elements
const profileModalOverlay = document.getElementById("profileModalOverlay");
const profileTriggerBtn = document.getElementById("profileTriggerBtn");
const closeProfileBtn = document.getElementById("closeProfileBtn");
const profileAvatarXl = document.getElementById("profileAvatarXl");
const profileModalTitle = document.getElementById("profileModalTitle");
const profileBalance = document.getElementById("profileBalance");
const profileOrders = document.getElementById("profileOrders");
const profileSuccess = document.getElementById("profileSuccess");
const profileUsername = document.getElementById("profileUsername");
const profileLoginTime = document.getElementById("profileLoginTime");
const prefSoundEl = document.getElementById("prefSound");
const prefAutoCopyEl = document.getElementById("prefAutoCopy");
const prefDarkModeEl = document.getElementById("prefDarkMode");

const mobileActiveDot = document.getElementById("mobileActiveDot");

// =========================================================
// UTILITIES
// =========================================================
function escapeHtml(str) {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function getFlagEmoji(countryCode) {
  const code = String(countryCode || "").trim().toUpperCase();
  if (!/^[A-Z]{2}$/.test(code)) return "🌐";
  return String.fromCodePoint(...[...code].map(c => 127397 + c.charCodeAt(0)));
}

function getInitials(name) {
  const clean = String(name || "W").trim();
  const parts = clean.split(/[\s._-]+/).filter(Boolean);
  if (parts.length >= 2) return (parts[0][0] + parts[1][0]).toUpperCase();
  return clean.slice(0, 2).toUpperCase();
}

function playOtpChime() {
  if (!prefs.sound) return;
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const notes = [587.33, 880];
    notes.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(freq, ctx.currentTime + idx * 0.13);
      gain.gain.setValueAtTime(0.001, ctx.currentTime + idx * 0.13);
      gain.gain.exponentialRampToValueAtTime(0.14, ctx.currentTime + idx * 0.13 + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + idx * 0.13 + 0.25);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(ctx.currentTime + idx * 0.13);
      osc.stop(ctx.currentTime + idx * 0.13 + 0.26);
    });
  } catch (e) {}
}

function showToast(msg, type = "info") {
  const container = document.getElementById("toastContainer");
  const item = document.createElement("div");
  item.className = `toast-item ${type}`;
  item.textContent = msg;
  container.appendChild(item);

  setTimeout(() => {
    item.style.opacity = "0";
    item.style.transform = "translateY(8px)";
    item.style.transition = "all 0.2s ease";
    setTimeout(() => item.remove(), 220);
  }, 2600);
}

// =========================================================
// THEME MANAGEMENT
// =========================================================
function applyTheme(theme) {
  prefs.theme = theme;
  document.documentElement.setAttribute("data-theme", theme);
  safeSet("dreamit_theme", theme);
  const darkIcon = document.getElementById("themeIconDark");
  const lightIcon = document.getElementById("themeIconLight");
  if (darkIcon && lightIcon) {
    darkIcon.classList.toggle("hidden", theme === "dark");
    lightIcon.classList.toggle("hidden", theme !== "dark");
  }
  if (prefDarkModeEl) prefDarkModeEl.checked = theme === "dark";
}
applyTheme(prefs.theme);

// =========================================================
// AUTHENTICATION STORAGE & API
// =========================================================
function getAuth() {
  return {
    user: safeGet("sms_auth_user") || safeGet("sms_auth_user", true) || "",
    pass: safeGet("sms_auth_pass") || safeGet("sms_auth_pass", true) || ""
  };
}

function setAuth(user, pass, remember = true) {
  safeRemove("sms_auth_user", false);
  safeRemove("sms_auth_pass", false);
  safeRemove("sms_auth_user", true);
  safeRemove("sms_auth_pass", true);

  safeSet("sms_auth_user", user, !remember);
  safeSet("sms_auth_pass", pass, !remember);
  safeSet("dreamit_login_time", new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }));
}

function clearAuth() {
  safeRemove("sms_auth_user", false);
  safeRemove("sms_auth_pass", false);
  safeRemove("sms_auth_user", true);
  safeRemove("sms_auth_pass", true);
  stopLiveSync();
  activeOrder = null;
  cachedHistory = [];
  closeProfileDrawer();
  appShell.classList.add("hidden");
  loginScreen.classList.remove("hidden");
}

async function apiFetch(path, customAuth = null) {
  const auth = customAuth || getAuth();
  const res = await fetch(`${WORKER_URL}${path}`, {
    headers: {
      "X-Auth-User": auth.user,
      "X-Auth-Pass": auth.pass
    }
  });
  if (res.status === 401) {
    if (!customAuth) clearAuth();
    throw new Error("Invalid username or password");
  }
  return res.json();
}

// =========================================================
// LOGIN HANDLER & PASSWORD VISIBILITY
// =========================================================
document.getElementById("togglePassBtn").addEventListener("click", () => {
  const isPass = loginPassInput.type === "password";
  loginPassInput.type = isPass ? "text" : "password";
  document.getElementById("eyeOpenIcon").classList.toggle("hidden", isPass);
  document.getElementById("eyeClosedIcon").classList.toggle("hidden", !isPass);
});

loginForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  loginError.classList.add("hidden");

  const user = loginUserInput.value.trim();
  const pass = loginPassInput.value;

  if (!user || !pass) {
    showLoginError("Please enter both username and password.");
    return;
  }

  setLoginLoading(true);

  try {
    const data = await apiFetch("/login", { user, pass });
    if (data.status === "success") {
      setAuth(user, pass, rememberMeInput.checked);
      enterDashboard(user);
      showToast(`Welcome back, ${user}!`, "success");
    } else {
      showLoginError(data.message || "Invalid username or password.");
    }
  } catch (err) {
    showLoginError("Invalid username or password. Please try again.");
  } finally {
    setLoginLoading(false);
  }
});

function setLoginLoading(loading) {
  loginBtn.disabled = loading;
  loginBtn.querySelector(".btn-label").textContent = loading ? "Signing in..." : "Sign In to Panel";
  loginBtn.querySelector(".btn-spinner").classList.toggle("hidden", !loading);
  loginBtn.querySelector(".btn-arrow").classList.toggle("hidden", loading);
}

function showLoginError(msg) {
  loginErrorText.textContent = msg;
  loginError.classList.remove("hidden");
  loginCard.classList.remove("shake");
  void loginCard.offsetWidth;
  loginCard.classList.add("shake");
}

// =========================================================
// DASHBOARD ENTRY & PROFILE SYNC
// =========================================================
function enterDashboard(username) {
  loginScreen.classList.add("hidden");
  appShell.classList.remove("hidden");

  const initials = getInitials(username);
  loggedUserBadge.textContent = username;
  headerAvatar.textContent = initials;
  profileAvatarXl.textContent = initials;
  profileModalTitle.textContent = username;
  profileUsername.textContent = username;
  profileLoginTime.textContent = safeGet("dreamit_login_time") || new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });

  prefSoundEl.checked = prefs.sound;
  prefAutoCopyEl.checked = prefs.autoCopy;
  prefDarkModeEl.checked = prefs.theme === "dark";

  loadBalance();
  loadStock();
  syncState(false);
  startLiveSync();
}

// =========================================================
// BALANCE & STOCK
// =========================================================
async function loadBalance() {
  try {
    const data = await apiFetch("/balance");
    if (data.balance !== undefined) {
      const formatted = `$${parseFloat(data.balance).toFixed(3)}`;
      balanceEl.textContent = formatted;
      profileBalance.textContent = formatted;
    }
  } catch (err) {
    console.error("Balance error:", err);
  }
}

function renderStockSkeletons() {
  stockListEl.innerHTML = Array(5).fill('<div class="skeleton-row"></div>').join("");
}

async function loadStock(category = currentCategory) {
  renderStockSkeletons();
  try {
    const data = await apiFetch(`/stock?category=${category}`);
    cachedCountries = data.countries || [];
    const availableCount = cachedCountries.filter(c => c.stock !== 0).length;
    statCountriesEl.textContent = availableCount;
    renderFilteredStock();
  } catch (err) {
    cachedCountries = [];
    statCountriesEl.textContent = "0";
    stockListEl.innerHTML = `<div class="placeholder-text" style="text-align:center;padding:28px;">Failed to load stock. Click refresh to retry.</div>`;
  }
}

function renderFilteredStock() {
  const query = countrySearchInput.value.trim().toLowerCase();
  const sortBy = sortStockSelect.value;
  const onlyInStock = inStockOnlyCheckbox.checked;

  clearSearchBtn.classList.toggle("hidden", !query);

  let list = cachedCountries.filter(c => {
    if (onlyInStock && c.stock === 0) return false;
    if (!query) return true;
    const name = String(c.country || "").toLowerCase();
    const code = String(c.countryCode || "").toLowerCase();
    return name.includes(query) || code.includes(query);
  });

  if (sortBy === "price-asc") {
    list.sort((a, b) => parseFloat(a.price || 0) - parseFloat(b.price || 0));
  } else if (sortBy === "price-desc") {
    list.sort((a, b) => parseFloat(b.price || 0) - parseFloat(a.price || 0));
  } else if (sortBy === "stock-desc") {
    list.sort((a, b) => (parseInt(b.stock, 10) || 0) - (parseInt(a.stock, 10) || 0));
  } else if (sortBy === "name-asc") {
    list.sort((a, b) => String(a.country || "").localeCompare(String(b.country || "")));
  }

  if (!list.length) {
    stockListEl.innerHTML = `<div class="placeholder-text" style="text-align:center;padding:30px;">No matching countries found.</div>`;
    return;
  }

  stockListEl.innerHTML = list.map(c => {
    const code = String(c.countryCode || "").toLowerCase();
    const safeCountry = escapeHtml(c.country || "Unknown");
    const safeCode = escapeHtml(c.countryCode || "--");
    const safePrice = escapeHtml(c.price ?? "0");
    const isDisabled = c.stock === 0;
    const stockText = isDisabled ? "Out of stock" : (c.stock ? `${c.stock} available` : "Available");
    const flag = getFlagEmoji(c.countryCode);

    return `
      <div class="stock-item ${isDisabled ? "out-of-stock" : ""}">
        <div class="country-left">
          <div class="country-flag" aria-hidden="true">${flag}</div>
          <div class="country-info">
            <div class="country-name-row">
              <strong>${safeCountry}</strong>
              <span class="iso-tag">${safeCode}</span>
            </div>
            <div class="country-meta">
              <span class="price-tag">$${safePrice}</span>
              <span class="stock-pill ${isDisabled ? "out" : "in"}">${stockText}</span>
            </div>
          </div>
        </div>
        <button class="btn btn-primary" ${isDisabled ? "disabled" : ""} onclick="rentNumber('${escapeHtml(currentCategory)}', '${escapeHtml(code)}', '${safeCountry.replace(/'/g, "\\'")}')">
          Get Number
        </button>
      </div>
    `;
  }).join("");
}

// =========================================================
// RENT NUMBER & CLOUD LIVE SYNC (PC + PHONE + RELOAD)
// =========================================================
function stopLiveSync() {
  if (syncTimer) clearInterval(syncTimer);
  if (countdownTimer) clearInterval(countdownTimer);
  syncTimer = null;
  countdownTimer = null;
  mobileActiveDot.classList.add("hidden");
}

function startLiveSync() {
  stopLiveSync();

  // Live sync every 4 seconds across all devices
  syncTimer = setInterval(() => {
    syncState(true);
  }, 4000);

  // Smooth 1-second countdown bar & timer
  countdownTimer = setInterval(() => {
    updateCountdownUI();
  }, 1000);
}

async function syncState(isBackground = false) {
  try {
    const data = await apiFetch("/sync");
    if (data.status !== "success") return;

    if (data.serverTime) {
      serverTimeOffset = data.serverTime - Date.now();
    }

    const prevId = activeOrder ? String(activeOrder.order_id) : "";
    const prevOtp = activeOrder ? String(activeOrder.otp || "") : "";
    const prevStatus = activeOrder ? String(activeOrder.status || "") : "";

    activeOrder = data.activeOrder || null;
    cachedHistory = data.history || [];

    const newId = activeOrder ? String(activeOrder.order_id) : "";
    const newOtp = activeOrder ? String(activeOrder.otp || "") : "";
    const newStatus = activeOrder ? String(activeOrder.status || "") : "";

    // Trigger OTP alert if OTP just arrived on this or another device
    if (isBackground && newId && newOtp && (newId !== prevId || !prevOtp)) {
      playOtpChime();
      loadBalance();
      if (prefs.autoCopy) {
        copyText(newOtp, true);
        showToast(`OTP Received & Auto-Copied: ${newOtp}`, "success");
      } else {
        showToast(`SMS Code Received: ${newOtp}`, "success");
      }
    } else if (isBackground && newId === prevId && prevStatus === "running" && newStatus === "expired") {
      loadBalance();
      showToast("Order expired without SMS", "error");
    }

    renderActiveOrderFromState(activeOrder);
    renderHistory();
    updateStats();
  } catch (err) {
    console.error("Sync error:", err);
  }
}

window.manualCheckOtp = function() {
  syncState(false);
  showToast("Checking OTP now...", "info");
};

window.rentNumber = async function(category, country, countryName) {
  setBadge("running", "Ordering...");

  if (window.innerWidth <= 768) {
    switchMobilePanel("active");
  }

  try {
    const data = await apiFetch(
      `/order?category=${encodeURIComponent(category)}&country=${encodeURIComponent(country)}&countryName=${encodeURIComponent(countryName)}`
    );

    if (!data.phone || !data.order_id) {
      setBadge("failed", "Failed");
      showToast(data.message || "Order failed or insufficient balance", "error");
      return;
    }

    if (data.serverTime) {
      serverTimeOffset = data.serverTime - Date.now();
    }

    if (data.order) {
      activeOrder = data.order;
      renderActiveOrderFromState(activeOrder);
    }

    loadBalance();
    syncState(false);
    showToast(`Number rented (${countryName})`, "success");
  } catch (err) {
    setBadge("failed", "Error");
    showToast("Could not create order", "error");
  }
};

function getRemainingSeconds(order) {
  if (!order || order.status !== "running" || !order.expiresAt) return 0;
  const now = Date.now() + serverTimeOffset;
  return Math.max(0, Math.ceil((order.expiresAt - now) / 1000));
}

function updateCountdownUI() {
  if (!activeOrder || activeOrder.status !== "running") return;
  const remaining = getRemainingSeconds(activeOrder);
  const timerText = document.getElementById("otpTimerText");
  const barFill = document.getElementById("otpProgressFill");

  if (timerText) {
    const m = Math.floor(remaining / 60);
    const s = String(remaining % 60).padStart(2, "0");
    timerText.textContent = `${m}:${s} left`;
  }
  if (barFill) {
    const pct = Math.max(0, Math.min(100, (remaining / ORDER_DURATION_SEC) * 100));
    barFill.style.width = `${pct}%`;
  }
}

function renderActiveOrderFromState(order) {
  if (!order) {
    mobileActiveDot.classList.add("hidden");
    setBadge("idle", "Idle");
    activeOrderBox.classList.add("empty");
    activeOrderBox.innerHTML = `
      <div class="empty-illustration">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><rect x="5" y="2" width="14" height="20" rx="2" ry="2"/><path d="M9 7h6"/><path d="M9 11h6"/><line x1="12" y1="18" x2="12.01" y2="18"/></svg>
      </div>
      <h4>No Active Number</h4>
      <p class="placeholder-text">Select any available country to rent a number and receive your OTP instantly.</p>
    `;
    return;
  }

  const isWaiting = order.status === "running" && !order.otp;
  const isOtpReady = Boolean(order.otp);
  const isExpired = !isWaiting && !isOtpReady;

  mobileActiveDot.classList.toggle("hidden", !isWaiting);

  if (isOtpReady) {
    setBadge("success", "OTP Received");
  } else if (isWaiting) {
    setBadge("running", "Waiting SMS");
  } else {
    setBadge("failed", order.status === "expired" ? "Expired" : "Failed");
  }

  const remainingSec = getRemainingSeconds(order);
  const pct = Math.max(0, Math.min(100, (remainingSec / ORDER_DURATION_SEC) * 100));
  const m = Math.floor(remainingSec / 60);
  const s = String(remainingSec % 60).padStart(2, "0");

  const otpText = isOtpReady ? order.otp : (isWaiting ? "Waiting for SMS..." : "Expired / No SMS");
  const safePhone = escapeHtml(order.phone);
  const safeOtp = escapeHtml(otpText);
  const safeCountry = escapeHtml(order.country || "Unknown");
  const safeOrderId = escapeHtml(order.order_id);

  activeOrderBox.classList.remove("empty");
  activeOrderBox.innerHTML = `
    ${isWaiting ? `
      <div class="order-progress-wrap">
        <div class="order-progress-meta">
          <span>Auto-checking every 4s</span>
          <span id="otpTimerText">${m}:${s} left</span>
        </div>
        <div class="progress-track">
          <div id="otpProgressFill" class="progress-fill" style="width: ${pct}%"></div>
        </div>
      </div>
    ` : ""}

    <div class="field-row">
      <div>
        <span class="field-label">Phone Number (${safeCountry})</span>
        <span class="field-value">${safePhone}</span>
      </div>
      <button class="btn-secondary" onclick="copyText('${safePhone.replace(/'/g, "\\'")}')">Copy</button>
    </div>

    <div class="field-row ${isOtpReady ? "otp-ready" : ""}">
      <div>
        <span class="field-label">SMS Code (OTP)</span>
        ${isWaiting
          ? `<span class="field-value otp-waiting"><span class="mini-spinner"></span> ${safeOtp}</span>`
          : `<span class="field-value ${isOtpReady ? "otp-value" : ""}">${safeOtp}</span>`
        }
      </div>
      ${isOtpReady
        ? `<button class="btn btn-primary" onclick="copyText('${safeOtp.replace(/'/g, "\\'")}')">Copy OTP</button>`
        : ""
      }
    </div>

    <div class="order-footer-bar">
      <span class="order-id-text">Order ID: #${safeOrderId}</span>
      <div class="order-footer-actions">
        ${isWaiting ? `<button class="btn-secondary" onclick="manualCheckOtp()">Check Now</button>` : ""}
      </div>
    </div>
  `;
}

function setBadge(type, text) {
  orderStatusBadge.className = `badge ${type}`;
  orderStatusBadge.textContent = text;
}

window.copyText = function(text, silent = false) {
  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(text).catch(() => fallbackCopy(text));
  } else {
    fallbackCopy(text);
  }
  if (!silent) showToast("Copied: " + text, "success");
};

function fallbackCopy(text) {
  const ta = document.createElement("textarea");
  ta.value = text;
  ta.style.position = "fixed";
  ta.style.opacity = "0";
  document.body.appendChild(ta);
  ta.select();
  document.execCommand("copy");
  ta.remove();
}

// =========================================================
// ORDER HISTORY, STATS & CSV EXPORT (FROM CLOUD KV)
// =========================================================
function getItemStatus(item) {
  if (item.otp) return "received";
  if (item.status === "running") return "waiting";
  return "expired";
}

function getItemOtpLabel(item) {
  if (item.otp) return item.otp;
  if (item.status === "running") return "Waiting...";
  return "Expired";
}

function getItemTime(item) {
  if (item.time) return item.time;
  if (item.createdAt) {
    return new Date(item.createdAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  }
  return "";
}

function updateStats() {
  const list = cachedHistory;
  const total = list.length;
  const received = list.filter(i => getItemStatus(i) === "received").length;
  const rate = total > 0 ? Math.round((received / total) * 100) : 0;

  statTotalOrdersEl.textContent = total;
  statOtpSuccessEl.textContent = received;
  statSuccessRateEl.textContent = `${rate}%`;

  profileOrders.textContent = total;
  profileSuccess.textContent = `${rate}%`;
}

function renderHistory() {
  const list = cachedHistory;
  historyCountLabel.textContent = `${list.length} record${list.length === 1 ? "" : "s"}`;

  const filtered = list.filter(item => {
    if (historyFilter === "all") return true;
    return getItemStatus(item) === historyFilter;
  });

  if (!filtered.length) {
    historyListEl.innerHTML = `<div class="placeholder-text" style="text-align:center;padding:24px;">No orders found for this filter.</div>`;
    return;
  }

  historyListEl.innerHTML = filtered.map(item => {
    const status = getItemStatus(item);
    const otpLabel = getItemOtpLabel(item);
    const safePhone = escapeHtml(item.phone);
    const safeCountry = escapeHtml(item.country || "Unknown");
    const safeOtp = escapeHtml(otpLabel);
    const service = (item.category || item.service || "").toUpperCase();
    const timeStr = getItemTime(item);

    const metaParts = [safeCountry];
    if (service) metaParts.push(escapeHtml(service));
    if (timeStr) metaParts.push(escapeHtml(timeStr));

    return `
      <div class="history-item">
        <div class="history-left">
          <div class="history-phone" title="Click to copy number" onclick="copyText('${safePhone.replace(/'/g, "\\'")}')">
            ${safePhone}
          </div>
          <div class="history-meta">${metaParts.join(" • ")}</div>
        </div>
        <span class="history-otp ${status}" title="Click to copy OTP" onclick="copyText('${safeOtp.replace(/'/g, "\\'")}')">
          ${safeOtp}
        </span>
      </div>
    `;
  }).join("");
}

function exportHistoryCsv() {
  const list = cachedHistory;
  if (!list.length) {
    showToast("No order history to export", "error");
    return;
  }
  const rows = [["Phone Number", "Country", "Service", "OTP Code", "Order ID", "Time"]];
  list.forEach(item => {
    rows.push([
      item.phone || "",
      item.country || "",
      (item.category || item.service || "").toUpperCase(),
      getItemOtpLabel(item),
      item.order_id || "",
      getItemTime(item)
    ]);
  });
  const csv = rows.map(r => r.map(v => `"${String(v).replace(/"/g, '""')}"`).join(",")).join("\n");
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `dream-it-otp-history-${new Date().toISOString().slice(0, 10)}.csv`;
  a.click();
  URL.revokeObjectURL(url);
  showToast("History exported as CSV", "success");
}

// =========================================================
// PROFILE DRAWER & MOBILE NAV
// =========================================================
function openProfileDrawer() {
  updateStats();
  profileModalOverlay.classList.remove("hidden");
  document.body.style.overflow = "hidden";
}

function closeProfileDrawer() {
  profileModalOverlay.classList.add("hidden");
  document.body.style.overflow = "";
}

function switchMobilePanel(target) {
  if (target === "profile") {
    openProfileDrawer();
    return;
  }
  document.querySelectorAll(".mobile-panel").forEach(panel => {
    panel.classList.toggle("active", panel.dataset.mobilePanel === target);
  });
  document.querySelectorAll(".mnav-btn").forEach(btn => {
    btn.classList.toggle("active", btn.dataset.target === target);
  });
}

// =========================================================
// EVENT LISTENERS
// =========================================================
document.querySelectorAll(".tab-btn").forEach(btn => {
  btn.addEventListener("click", () => {
    document.querySelectorAll(".tab-btn").forEach(b => {
      b.classList.remove("active");
      b.setAttribute("aria-selected", "false");
    });
    btn.classList.add("active");
    btn.setAttribute("aria-selected", "true");
    currentCategory = btn.dataset.category;
    loadStock(currentCategory);
  });
});

countrySearchInput.addEventListener("input", renderFilteredStock);
clearSearchBtn.addEventListener("click", () => {
  countrySearchInput.value = "";
  renderFilteredStock();
  countrySearchInput.focus();
});
sortStockSelect.addEventListener("change", renderFilteredStock);
inStockOnlyCheckbox.addEventListener("change", renderFilteredStock);

document.getElementById("refreshBtn").addEventListener("click", (e) => {
  const svg = e.currentTarget.querySelector("svg");
  svg.classList.add("spinning");
  Promise.all([loadBalance(), loadStock(), syncState(false)]).finally(() => {
    setTimeout(() => svg.classList.remove("spinning"), 450);
  });
  showToast("Balance, stock & orders refreshed", "info");
});

document.getElementById("themeToggleBtn").addEventListener("click", () => {
  applyTheme(prefs.theme === "dark" ? "light" : "dark");
});

profileTriggerBtn.addEventListener("click", openProfileDrawer);
closeProfileBtn.addEventListener("click", closeProfileDrawer);
profileModalOverlay.addEventListener("click", (e) => {
  if (e.target === profileModalOverlay) closeProfileDrawer();
});

prefSoundEl.addEventListener("change", (e) => {
  prefs.sound = e.target.checked;
  safeSet("dreamit_pref_sound", prefs.sound);
  if (prefs.sound) playOtpChime();
});

prefAutoCopyEl.addEventListener("change", (e) => {
  prefs.autoCopy = e.target.checked;
  safeSet("dreamit_pref_autocopy", prefs.autoCopy);
});

prefDarkModeEl.addEventListener("change", (e) => {
  applyTheme(e.target.checked ? "dark" : "light");
});

function handleLogout() {
  clearAuth();
  showToast("Signed out successfully", "info");
}

document.getElementById("logoutBtn").addEventListener("click", handleLogout);
document.getElementById("drawerLogoutBtn").addEventListener("click", handleLogout);

document.getElementById("exportHistoryBtn").addEventListener("click", exportHistoryCsv);

document.getElementById("clearHistoryBtn").addEventListener("click", async () => {
  if (!cachedHistory.length) return;
  try {
    await apiFetch("/clear-history");
    cachedHistory = [];
    renderHistory();
    updateStats();
    showToast("Order history cleared", "info");
  } catch (e) {
    showToast("Failed to clear history", "error");
  }
});

document.querySelectorAll(".filter-pill").forEach(btn => {
  btn.addEventListener("click", () => {
    document.querySelectorAll(".filter-pill").forEach(b => b.classList.remove("active"));
    btn.classList.add("active");
    historyFilter = btn.dataset.filter;
    renderHistory();
  });
});

document.querySelectorAll(".mnav-btn").forEach(btn => {
  btn.addEventListener("click", () => switchMobilePanel(btn.dataset.target));
});

// Keyboard Shortcuts for PC Workers
document.addEventListener("keydown", (e) => {
  if (appShell.classList.contains("hidden")) return;
  const tag = (e.target.tagName || "").toLowerCase();
  if (e.key === "Escape") {
    closeProfileDrawer();
    return;
  }
  if (tag === "input" || tag === "textarea" || tag === "select") return;
  if (e.key === "/") {
    e.preventDefault();
    countrySearchInput.focus();
  } else if (e.key.toLowerCase() === "r") {
    document.getElementById("refreshBtn").click();
  }
});

// =========================================================
// INSTANT AUTO-LOGIN (NO LOGIN SCREEN FLASH ON RELOAD)
// =========================================================
const saved = getAuth();
if (saved.user && saved.pass) {
  enterDashboard(saved.user);
  apiFetch("/login", saved)
    .then((data) => {
      if (!data || data.status !== "success") clearAuth();
    })
    .catch(() => clearAuth());
}
