// Confirm Send to Protected Groups/Chats
// Supports WhatsApp Web + Telegram Web
// Improved: Forward dialog send detection (wds-ic-send-filled) + early interception

const STATE = {
  rules: [],
  confirmEverywhere: false,
  lastConfirmAt: 0,
  confirmCooldownMs: 1200
};

function parseRules(rulesText) {
  const lines = (rulesText || "")
    .split("\n")
    .map(l => l.trim())
    .filter(Boolean);

  return lines.map(line => {
    // Regex rule: /.../flags
    if (line.startsWith("/") && line.lastIndexOf("/") > 0) {
      const lastSlash = line.lastIndexOf("/");
      const pattern = line.slice(1, lastSlash);
      const flags = line.slice(lastSlash + 1);
      try {
        return { type: "regex", raw: line, re: new RegExp(pattern, flags) };
      } catch (e) {
        console.warn("Invalid regex rule:", line, e);
        return { type: "text", raw: line, text: line.toLowerCase() };
      }
    }
    return { type: "text", raw: line, text: line.toLowerCase() };
  });
}

function matchesProtected(title) {
  if (STATE.confirmEverywhere) return true;
  if (!title) return false;

  const t = title.toLowerCase();
  return STATE.rules.some(r => {
    if (r.type === "regex") return r.re.test(title);
    return t.includes(r.text);
  });
}

function shouldConfirmNow() {
  const t = Date.now();
  if (t - STATE.lastConfirmAt < STATE.confirmCooldownMs) return false;
  STATE.lastConfirmAt = t;
  return true;
}

function isWhatsApp() {
  return location.host.includes("web.whatsapp.com");
}

function isTelegram() {
  return location.host.includes("web.telegram.org");
}

/** ---------- WhatsApp: forward dialog detection ---------- **/

function getActiveDialog() {
  if (!isWhatsApp()) return null;
  const dialogs = Array.from(document.querySelectorAll('div[role="dialog"]'));
  if (!dialogs.length) return null;

  const visible = dialogs.filter(d => {
    const r = d.getBoundingClientRect();
    return r.width > 0 && r.height > 0;
  });

  return (visible.length ? visible : dialogs)[(visible.length ? visible : dialogs).length - 1];
}

function getForwardRecipients(dialogEl) {
  if (!dialogEl) return [];
  const names = new Set();

  // Selected row markers inside dialog
  const selectedSelectors = [
    '[aria-selected="true"] span[dir="auto"]',
    '[aria-checked="true"] span[dir="auto"]'
  ];

  for (const sel of selectedSelectors) {
    dialogEl.querySelectorAll(sel).forEach(el => {
      const t = (el.textContent || "").trim();
      if (t && t.length >= 2) names.add(t);
    });
  }

  // Chips/selected recipients (best effort)
  const chipSelectors = [
    'div[role="dialog"] [data-testid*="chip"] span[dir="auto"]',
    'div[role="dialog"] [data-testid*="selected"] span[dir="auto"]',
    'div[role="dialog"] [data-testid*="recipient"] span[dir="auto"]'
  ];
  for (const sel of chipSelectors) {
    dialogEl.querySelectorAll(sel).forEach(el => {
      const t = (el.textContent || "").trim();
      if (t && t.length >= 2) names.add(t);
    });
  }

  // Fallback: find likely recipient text spans in dialog (avoid dialog title)
  if (names.size === 0) {
    dialogEl.querySelectorAll('span[dir="auto"]').forEach(el => {
      const t = (el.textContent || "").trim();
      if (!t || t.length < 2) return;

      // avoid generic dialog title keywords
      const low = t.toLowerCase();
      if (low.includes("forward") || low.includes("teruskan") || low.includes("kirim")) return;

      // keep reasonable length (avoid paragraphs)
      if (t.length <= 60) names.add(t);
    });
  }

  return Array.from(names);
}

/** ---------- Normal chat title ---------- **/
function getChatTitle() {
  if (isWhatsApp()) {
    const candidates = [
      'header span[dir="auto"]',
      'header [data-testid="conversation-info-header-chat-title"]',
      'header [title]'
    ];
    for (const sel of candidates) {
      const el = document.querySelector(sel);
      const text = (el?.getAttribute("title") || el?.textContent || "").trim();
      if (text && text.length >= 2) return text;
    }
    return "";
  }

  if (isTelegram()) {
    const candidates = [
      ".chat-info .user-title",
      ".chat-info .peer-title",
      ".topbar .peer-title",
      ".chat-info .title"
    ];
    for (const sel of candidates) {
      const el = document.querySelector(sel);
      const text = (el?.textContent || "").trim();
      if (text) return text;
    }
    return "";
  }

  return "";
}

/** ---------- Send button detection ---------- **/
function isSendButton(el) {
  if (!el) return false;

  if (isWhatsApp()) {
    // Normal compose send
    if (el.closest('button[data-testid="compose-btn-send"]')) return true;

    // NEW: Forward dialog send (based on your inspect):
    // <div role="button"> ... <span aria-label="Kirim" data-icon="wds-ic-send-filled"> ...
    if (el.closest('div[role="button"] span[aria-label="Kirim"][data-icon="wds-ic-send-filled"]')) return true;
    if (el.closest('span[aria-label="Kirim"][data-icon="wds-ic-send-filled"]')) return true;
    if (el.closest('span[data-icon="wds-ic-send-filled"]')) return true;

    // Some WA builds have generic send icons
    if (el.closest('span[data-icon="send"]')) return true;

    // Fallback aria-label based
    if (el.closest('div[role="button"][aria-label*="Kirim"]')) return true;
    if (el.closest('button[aria-label*="Kirim"]')) return true;
    if (el.closest('div[role="button"][aria-label*="Send"]')) return true;
    if (el.closest('button[aria-label*="Send"]')) return true;

    return false;
  }

  if (isTelegram()) {
    return (
      !!el.closest("button.send") ||
      !!el.closest("button.send-button") ||
      !!el.closest('button[aria-label*="Send"]') ||
      !!el.closest('button[aria-label*="Kirim"]') ||
      !!el.closest('div[role="button"][aria-label*="Send"]') ||
      !!el.closest('div[role="button"][aria-label*="Kirim"]')
    );
  }

  return false;
}

function isMessageInput(el) {
  if (!el) return false;

  if (isWhatsApp()) {
    return (
      el.matches('[contenteditable="true"]') &&
      (el.getAttribute("data-tab") || el.closest("footer"))
    );
  }

  if (isTelegram()) {
    return el.matches('[contenteditable="true"], textarea');
  }

  return false;
}

function buildConfirmMessage(targets, isForward) {
  const list = targets.length ? targets : ["(unknown chat)"];
  const shown = list.slice(0, 8).join("\n");
  const more = list.length > 8 ? `\n… +${list.length - 8} more` : "";

  return (
    (isForward ? "You're about to FORWARD / SEND to:\n\n" : "You're about to send a message to:\n\n") +
    `${shown}${more}\n\nSend it?`
  );
}

function confirmBeforeSend() {
  // Forward dialog case (WhatsApp)
  if (isWhatsApp()) {
    const dialog = getActiveDialog();
    if (dialog) {
      const recipients = getForwardRecipients(dialog);
      const needsConfirm = STATE.confirmEverywhere || recipients.some(matchesProtected);

      if (!needsConfirm) return true;
      if (!shouldConfirmNow()) return false;

      return window.confirm(buildConfirmMessage(recipients, true));
    }
  }

  // Normal case
  const title = getChatTitle();
  if (!matchesProtected(title)) return true;
  if (!shouldConfirmNow()) return false;

  return window.confirm(buildConfirmMessage([title || "(unknown chat)"], false));
}

function installGuards() {
  // Enter-to-send
  document.addEventListener(
    "keydown",
    (e) => {
      if (e.key !== "Enter") return;
      if (e.shiftKey) return;

      const active = document.activeElement;
      if (!isMessageInput(active)) return;

      const ok = confirmBeforeSend();
      if (!ok) {
        e.preventDefault();
        e.stopImmediatePropagation();
      }
    },
    true
  );

  // Click/pointer send button (capture)
  const handler = (e) => {
    if (!isSendButton(e.target)) return;

    const ok = confirmBeforeSend();
    if (!ok) {
      e.preventDefault();
      e.stopImmediatePropagation();
    }
  };

  ["pointerdown", "mousedown", "click"].forEach(evt => {
    document.addEventListener(evt, handler, true);
  });
}

async function loadSettings() {
  const data = await chrome.storage.sync.get({
    rulesText: "",
    confirmEverywhere: false
  });
  STATE.rules = parseRules(data.rulesText);
  STATE.confirmEverywhere = !!data.confirmEverywhere;
}

function listenSettingsChanges() {
  chrome.storage.onChanged.addListener((changes, areaName) => {
    if (areaName !== "sync") return;
    if (changes.rulesText) STATE.rules = parseRules(changes.rulesText.newValue || "");
    if (changes.confirmEverywhere) STATE.confirmEverywhere = !!changes.confirmEverywhere.newValue;
  });
}

(async function main() {
  await loadSettings();
  listenSettingsChanges();
  installGuards();
  console.log("[Confirm Send] loaded");
})();
