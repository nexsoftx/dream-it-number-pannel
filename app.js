/* =========================================================
   Dream IT Number Pannel — Frontend Controller
   100% Compatible with https://number-bot.nexsoftx.workers.dev
   ========================================================= */

const WORKER_URL = "https://number-bot.nexsoftx.workers.dev";

let currentCategory = "fb";
let pollTimer = null;
let countdownTimer = null;
let cachedCountries = [];
let activeOrder = null;
let historyFilter = "all";

// Safe Storage Helper (works in HTTPS, localhost, file://, and strict privacy modes)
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

// Preferences (persisted safely)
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
    const notes = [587.33, 880]; // D5 -> A5 pleasant notification chime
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
  } catch (e) {
    // Ignore audio context restrictions
  }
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
  stopPolling();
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

  renderHistory();
  updateStats();
  loadBalance();
  loadStock();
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
// RENT NUMBER & LIVE OTP POLLING
// =========================================================
function stopPolling() {
  if (pollTimer) clearInterval(pollTimer);
  if (countdownTimer) clearInterval(countdownTimer);
  pollTimer = null;
  countdownTimer = null;
  mobileActiveDot.classList.add("hidden");
}

window.rentNumber = async function(category, country, countryName) {
  stopPolling();
  setBadge("running", "Ordering...");

  if (window.innerWidth <= 768) {
    switchMobilePanel("active");
  }

  try {
    const data = await apiFetch(`/order?category=${category}&country=${country}`);
    if (!data.phone || !data.order_id) {
      setBadge("failed", "Failed");
      showToast(data.message || "Order failed or insufficient balance", "error");
      return;
    }

    const totalSeconds = 180;
    activeOrder = {
      phone: data.phone,
      orderId: data.order_id,
      countryName,
      category,
      remaining: totalSeconds,
      totalSeconds,
      status: "waiting"
    };

    mobileActiveDot.classList.remove("hidden");
    renderActiveOrder(data.phone, data.order_id, countryName, "Waiting for SMS...", false, totalSeconds);
    setBadge("running", "Waiting SMS");
    loadBalance();

    saveHistory({
      phone: data.phone,
      order_id: data.order_id,
      otp: "Waiting...",
      country: countryName,
      service: category.toUpperCase(),
      time: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })
    });

    startPolling(data.order_id, data.phone, countryName);
    showToast(`Number rented (${countryName})`, "success");
  } catch (err) {
    setBadge("failed", "Error");
    showToast("Could not create order", "error");
  }
};

function startPolling(orderId, phone, countryName) {
  let attempts = 0;
  const maxAttempts = 150;

  countdownTimer = setInterval(() => {
    if (!activeOrder || activeOrder.orderId !== orderId) return;
    activeOrder.remaining = Math.max(0, activeOrder.remaining - 1);
    const timerText = document.getElementById("otpTimerText");
    const barFill = document.getElementById("otpProgressFill");
    if (timerText) {
      const m = Math.floor(activeOrder.remaining / 60);
      const s = String(activeOrder.remaining % 60).padStart(2, "0");
      timerText.textContent = `${m}:${s} left`;
    }
    if (barFill) {
      const pct = (activeOrder.remaining / activeOrder.totalSeconds) * 100;
      barFill.style.width = `${pct}%`;
    }
  }, 1000);

  async function checkOtpOnce() {
    attempts++;
    try {
      const data = await apiFetch(`/otp?id=${orderId}`);
      if (data.otp) {
        stopPolling();
        if (activeOrder) activeOrder.status = "received";
        renderActiveOrder(phone, orderId, countryName, data.otp, true, 0);
        setBadge("success", "OTP Received");
        updateHistoryOtp(orderId, data.otp);
        playOtpChime();
        if (prefs.autoCopy) {
          copyText(data.otp, true);
          showToast(`OTP Received & Auto-Copied: ${data.otp}`, "success");
        } else {
          showToast(`SMS Code Received: ${data.otp}`, "success");
        }
        return;
      }

      if (["failed", "expired", "error"].includes(data.status) || attempts >= maxAttempts) {
        stopPolling();
        if (activeOrder) activeOrder.status = "expired";
        renderActiveOrder(phone, orderId, countryName, "Expired / No SMS", false, 0, true);
        setBadge("failed", data.status || "Timeout");
        updateHistoryOtp(orderId, "Expired");
        loadBalance();
        showToast("Order expired without SMS", "error");
      }
    } catch (err) {
      console.error("Polling error:", err);
    }
  }

  pollTimer = setInterval(checkOtpOnce, 4000);
  window.manualCheckOtp = checkOtpOnce;
}

function renderActiveOrder(phone, orderId, countryName, otpText, isOtpReady = false, remainingSec = 0, isExpired = false) {
  activeOrderBox.classList.remove("empty");
  const m = Math.floor(remainingSec / 60);
  const s = String(remainingSec % 60).padStart(2, "0");
  const isWaiting = !isOtpReady && !isExpired;
  const safePhone = escapeHtml(phone);
  const safeOtp = escapeHtml(otpText);
  const safeCountry = escapeHtml(countryName);
  const safeOrderId = escapeHtml(orderId);

  activeOrderBox.innerHTML = `
    ${isWaiting ? `
      <div class="order-progress-wrap">
        <div class="order-progress-meta">
          <span>Auto-checking every 4s</span>
          <span id="otpTimerText">${m}:${s} left</span>
        </div>
        <div class="progress-track">
          <div id="otpProgressFill" class="progress-fill" style="width: 100%"></div>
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
        ${isWaiting ? `<button class="btn-secondary" onclick="manualCheckOtp && manualCheckOtp(); showToast('Checking OTP now...', 'info')">Check Now</button>` : ""}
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
// ORDER HISTORY, STATS & CSV EXPORT
// =========================================================
function getHistory() {
  try {
    return JSON.parse(safeGet("sms_order_history") || "[]");
  } catch {
    return [];
  }
}

function saveHistory(item) {
  const list = getHistory();
  list.unshift(item);
  safeSet("sms_order_history", JSON.stringify(list.slice(0, 50)));
  renderHistory();
  updateStats();
}

function updateHistoryOtp(orderId, otp) {
  const list = getHistory();
  const target = list.find(i => i.order_id === orderId);
  if (target) target.otp = otp;
  safeSet("sms_order_history", JSON.stringify(list));
  renderHistory();
  updateStats();
}

function getOtpStatusType(otp) {
  const val = String(otp || "").toLowerCase();
  if (val.includes("waiting")) return "waiting";
  if (val.includes("expired") || val.includes("failed") || !val) return "expired";
  return "received";
}

function updateStats() {
  const list = getHistory();
  const total = list.length;
  const received = list.filter(i => getOtpStatusType(i.otp) === "received").length;
  const rate = total > 0 ? Math.round((received / total) * 100) : 0;

  statTotalOrdersEl.textContent = total;
  statOtpSuccessEl.textContent = received;
  statSuccessRateEl.textContent = `${rate}%`;

  profileOrders.textContent = total;
  profileSuccess.textContent = `${rate}%`;
}

function renderHistory() {
  const list = getHistory();
  historyCountLabel.textContent = `${list.length} record${list.length === 1 ? "" : "s"}`;

  const filtered = list.filter(item => {
    if (historyFilter === "all") return true;
    return getOtpStatusType(item.otp) === historyFilter;
  });

  if (!filtered.length) {
    historyListEl.innerHTML = `<div class="placeholder-text" style="text-align:center;padding:24px;">No orders found for this filter.</div>`;
    return;
  }

  historyListEl.innerHTML = filtered.map(item => {
    const status = getOtpStatusType(item.otp);
    const safePhone = escapeHtml(item.phone);
    const safeCountry = escapeHtml(item.country || "Unknown");
    const safeOtp = escapeHtml(item.otp);
    const metaParts = [safeCountry];
    if (item.service) metaParts.push(escapeHtml(item.service));
    if (item.time) metaParts.push(escapeHtml(item.time));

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
  const list = getHistory();
  if (!list.length) {
    showToast("No order history to export", "error");
    return;
  }
  const rows = [["Phone Number", "Country", "Service", "OTP Code", "Order ID", "Time"]];
  list.forEach(item => {
    rows.push([
      item.phone || "",
      item.country || "",
      item.service || "",
      item.otp || "",
      item.order_id || "",
      item.time || ""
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
  Promise.all([loadBalance(), loadStock()]).finally(() => {
    setTimeout(() => svg.classList.remove("spinning"), 450);
  });
  showToast("Balance & stock refreshed", "info");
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

document.getElementById("clearHistoryBtn").addEventListener("click", () => {
  if (!getHistory().length) return;
  safeRemove("sms_order_history");
  renderHistory();
  updateStats();
  showToast("Order history cleared", "info");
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
// AUTO-LOGIN CHECK ON PAGE LOAD
// =========================================================
const saved = getAuth();
if (saved.user && saved.pass) {
  apiFetch("/login", saved)
    .then((data) => {
      if (data && data.status === "success") {
        enterDashboard(saved.user);
      } else {
        clearAuth();
      }
    })
    .catch(() => clearAuth());
}
