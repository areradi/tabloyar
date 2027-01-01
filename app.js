/*
 * Tabloyar — Telegram Mini App UI controller.
 * All engineering math lives in calculators.js; this file handles rendering,
 * routing, Telegram Web App integration, localStorage and interactions.
 */
(function () {
  'use strict';

  var calc = window.TabloyarCalc;
  var quizBank = window.TabloyarQuiz;
  var tg = (window.Telegram && window.Telegram.WebApp) ? window.Telegram.WebApp : null;

  /* ---------------------------------------------------------------------
   * Configuration and constants
   * ------------------------------------------------------------------- */

  var CONFIG = Object.assign({
    appUrl: '',
    botUsername: '',
    channelUrl: '',
    version: '1.0.0',
    payments: { enabled: false, invoiceLinks: {} }
  }, window.TABLOYAR_CONFIG || {});
  CONFIG.payments = Object.assign({ enabled: false, invoiceLinks: {} }, CONFIG.payments || {});
  CONFIG.payments.invoiceLinks = Object.assign(
    { monthly: '', quarterly: '', yearly: '' },
    CONFIG.payments.invoiceLinks || {}
  );

  var STORAGE_KEYS = {
    history: 'tabloyar.history.v1',
    quiz: 'tabloyar.quiz.v1',
    pro: 'tabloyar.pro.v1'
  };
  var HISTORY_LIMIT = 100;
  var HOME_RECENT_LIMIT = 5;
  var DISCLAIMER = 'نتیجه تقریبی است؛ طراحی نهایی را با استاندارد و جدول سازنده بررسی کنید.';

  var state = {
    isTelegram: false,
    route: null,
    routeStack: [],
    suppressStackPush: false,
    currentCalc: null,
    quizSession: null,
    confirmAction: null,
    mainButtonBound: false
  };

  var REDUCED_MOTION = false;
  try {
    REDUCED_MOTION = Boolean(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  } catch (e) { REDUCED_MOTION = false; }

  /* ---------------------------------------------------------------------
   * Small helpers
   * ------------------------------------------------------------------- */

  function $(selector, root) {
    return (root || document).querySelector(selector);
  }

  function $all(selector, root) {
    return Array.prototype.slice.call((root || document).querySelectorAll(selector));
  }

  function closestEl(target, selector) {
    if (!target || !target.closest) return null;
    return target.closest(selector);
  }

  function icon(name, extraClass) {
    return '<svg class="ico' + (extraClass ? ' ' + extraClass : '') + '" aria-hidden="true" focusable="false"><use href="#i-' + name + '"></use></svg>';
  }

  function escapeHtml(value) {
    return String(value === undefined || value === null ? '' : value)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function faDigits(value) {
    return String(value === undefined || value === null ? '' : value)
      .replace(/\d/g, function (d) { return String.fromCharCode(0x06F0 + Number(d)); });
  }

  function pad2(value) {
    return value < 10 ? '0' + value : String(value);
  }

  function safeDecode(value) {
    try { return decodeURIComponent(value); } catch (e) { return value; }
  }

  function scrollWindowTo(y, smooth) {
    try {
      window.scrollTo({ top: y, behavior: smooth && !REDUCED_MOTION ? 'smooth' : 'auto' });
    } catch (e) {
      window.scrollTo(0, y);
    }
  }

  function scrollElementIntoView(el, smooth, block) {
    if (!el) return;
    try {
      el.scrollIntoView({ behavior: smooth && !REDUCED_MOTION ? 'smooth' : 'auto', block: block || 'start' });
    } catch (e) {
      el.scrollIntoView();
    }
  }

  function haptic(kind) {
    if (!state.isTelegram || !tg || !tg.HapticFeedback) return;
    try {
      if (kind === 'success' || kind === 'error' || kind === 'warning') {
        tg.HapticFeedback.notificationOccurred(kind);
      } else {
        tg.HapticFeedback.impactOccurred(kind || 'light');
      }
    } catch (e) { /* haptics are best-effort */ }
  }

  /* ---------------------------------------------------------------------
   * Theme: Telegram themeParams with light/dark fallbacks
   * ------------------------------------------------------------------- */

  var THEME_FALLBACK = {
    light: {
      bg: '#eef3f6', surface: '#ffffff', text: '#10202b', hint: '#6b7f8c',
      accent: '#0f766e', accentText: '#ffffff', danger: '#dc2626'
    },
    dark: {
      bg: '#0f171e', surface: '#18232d', text: '#eef4f8', hint: '#8fa3b2',
      accent: '#2dd4bf', accentText: '#052e2b', danger: '#f87171'
    }
  };

  function parseColor(value) {
    if (typeof value !== 'string') return null;
    var text = value.trim();
    if (/^#[0-9a-fA-F]{3}$/.test(text)) {
      return [
        parseInt(text.charAt(1) + text.charAt(1), 16),
        parseInt(text.charAt(2) + text.charAt(2), 16),
        parseInt(text.charAt(3) + text.charAt(3), 16)
      ];
    }
    if (/^#[0-9a-fA-F]{6}$/.test(text)) {
      return [
        parseInt(text.slice(1, 3), 16),
        parseInt(text.slice(3, 5), 16),
        parseInt(text.slice(5, 7), 16)
      ];
    }
    return null;
  }

  function clampChannel(v) {
    return Math.max(0, Math.min(255, Math.round(v)));
  }

  function mix(c1, c2, weight) {
    var w = Math.max(0, Math.min(1, weight));
    return [
      clampChannel(c1[0] * (1 - w) + c2[0] * w),
      clampChannel(c1[1] * (1 - w) + c2[1] * w),
      clampChannel(c1[2] * (1 - w) + c2[2] * w)
    ];
  }

  function rgba(c, alpha) {
    return 'rgba(' + c[0] + ', ' + c[1] + ', ' + c[2] + ', ' + alpha + ')';
  }

  function rgbToHex(c) {
    return '#' + c.map(function (channel) {
      var hex = clampChannel(channel).toString(16);
      return hex.length === 1 ? '0' + hex : hex;
    }).join('');
  }

  function resolveScheme() {
    if (state.isTelegram && tg && tg.colorScheme) {
      return tg.colorScheme === 'dark' ? 'dark' : 'light';
    }
    try {
      if (window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches) return 'dark';
    } catch (e) { /* ignore */ }
    return 'light';
  }

  function applyTheme() {
    var scheme = resolveScheme();
    var fb = THEME_FALLBACK[scheme];
    var tp = (state.isTelegram && tg && tg.themeParams) ? tg.themeParams : {};
    var isDark = scheme === 'dark';

    var bg = parseColor(tp.bg_color) || parseColor(fb.bg);
    var surface = parseColor(tp.secondary_bg_color) || parseColor(tp.section_bg_color) || parseColor(fb.surface);
    var text = parseColor(tp.text_color) || parseColor(fb.text);
    var hint = parseColor(tp.hint_color) || mix(text, bg, 0.5);
    var accent = parseColor(tp.button_color) || parseColor(fb.accent);
    var accentText = parseColor(tp.button_text_color) || parseColor(fb.accentText);
    var danger = parseColor(tp.destructive_text_color) || parseColor(fb.danger);

    var surface2 = mix(surface, bg, isDark ? 0.55 : 0.72);
    var surface3 = mix(surface, text, isDark ? 0.10 : 0.07);
    var text2 = mix(text, bg, 0.26);
    var accentGradient = mix(accent, isDark ? [0, 0, 0] : [255, 255, 255], 0.12);
    var outer = mix(bg, isDark ? [0, 0, 0] : [15, 23, 42], isDark ? 0.35 : 0.12);

    var success = isDark ? [74, 222, 128] : [21, 128, 61];
    var gold = isDark ? [251, 191, 36] : [180, 83, 9];
    var goldContrast = isDark ? [36, 26, 4] : [255, 255, 255];
    var successSoft = rgba(success, isDark ? 0.13 : 0.11);
    var warnSoft = rgba(gold, isDark ? 0.12 : 0.11);

    var vars = {
      '--bg': rgbToHex(bg),
      '--bg-outer': rgbToHex(outer),
      '--surface': rgbToHex(surface),
      '--surface-2': rgbToHex(surface2),
      '--surface-3': rgbToHex(surface3),
      '--text': rgbToHex(text),
      '--text-2': rgbToHex(text2),
      '--hint': rgbToHex(hint),
      '--border': rgba(text, isDark ? 0.11 : 0.10),
      '--border-strong': rgba(text, isDark ? 0.20 : 0.17),
      '--accent': rgbToHex(accent),
      '--accent-gradient': rgbToHex(accentGradient),
      '--accent-text': rgbToHex(accentText),
      '--accent-soft': rgba(accent, isDark ? 0.14 : 0.10),
      '--accent-soft-2': rgba(accent, isDark ? 0.27 : 0.20),
      '--danger': rgbToHex(danger),
      '--danger-soft': rgba(danger, isDark ? 0.14 : 0.10),
      '--success': rgbToHex(success),
      '--success-soft': successSoft,
      '--warn': rgbToHex(gold),
      '--warn-soft': warnSoft,
      '--gold': rgbToHex(gold),
      '--gold-soft': rgba(gold, isDark ? 0.11 : 0.10),
      '--gold-border': rgba(gold, 0.28),
      '--gold-contrast': rgbToHex(goldContrast),
      '--shadow': isDark ? '0 12px 30px rgba(0,0,0,0.28)' : '0 10px 28px rgba(16,32,43,0.08)',
      '--shadow-sm': isDark ? '0 2px 10px rgba(0,0,0,0.18)' : '0 2px 8px rgba(16,32,43,0.05)',
      '--nav-bg': rgba(surface, 0.94),
      '--toast-bg': rgbToHex(text),
      '--toast-text': rgbToHex(bg)
    };

    var rootStyle = document.documentElement.style;
    Object.keys(vars).forEach(function (key) {
      rootStyle.setProperty(key, vars[key]);
    });
    document.documentElement.setAttribute('data-theme', scheme);

    var meta = $('#meta-theme-color');
    if (meta) meta.setAttribute('content', rgbToHex(bg));

    if (state.isTelegram && tg) {
      try { if (tg.setHeaderColor) tg.setHeaderColor(rgbToHex(bg)); } catch (e) { /* optional */ }
      try { if (tg.setBackgroundColor) tg.setBackgroundColor(rgbToHex(bg)); } catch (e) { /* optional */ }
    }
  }

  /* ---------------------------------------------------------------------
   * Telegram lifecycle
   * ------------------------------------------------------------------- */

  function initTelegram() {
    if (!tg) return;
    try { tg.ready(); } catch (e) { /* ignore */ }
    try { tg.expand(); } catch (e) { /* ignore */ }

    state.isTelegram = Boolean(
      (tg.initData && String(tg.initData).length > 0) ||
      (tg.platform && tg.platform !== 'unknown')
    );

    if (!state.isTelegram) return;

    try {
      if (tg.BackButton && tg.BackButton.onClick) tg.BackButton.onClick(goBack);
    } catch (e) { /* ignore */ }
    try {
      if (tg.onEvent) tg.onEvent('themeChanged', applyTheme);
    } catch (e) { /* ignore */ }
  }

  function handleMainButtonClick() {
    if (state.route && state.route.name === 'calc') {
      runCurrentForm({ scroll: true });
    }
  }

  function syncTelegramChrome(route) {
    if (!state.isTelegram || !tg) {
      document.documentElement.classList.remove('tg-main-button');
      return;
    }

    var isInner = route.name === 'calc' || route.name === 'terms' || route.name === 'edz';

    try {
      if (tg.BackButton) {
        if (isInner) tg.BackButton.show();
        else tg.BackButton.hide();
      }
    } catch (e) { /* ignore */ }

    try {
      if (tg.MainButton && route.name === 'calc') {
        if (!state.mainButtonBound) {
          tg.MainButton.onClick(handleMainButtonClick);
          state.mainButtonBound = true;
        }
        tg.MainButton.setText('محاسبه کن');
        tg.MainButton.show();
        document.documentElement.classList.add('tg-main-button');
      } else {
        if (tg.MainButton) tg.MainButton.hide();
        document.documentElement.classList.remove('tg-main-button');
      }
    } catch (e) {
      document.documentElement.classList.remove('tg-main-button');
    }
  }

  function openTelegramLink(url) {
    if (state.isTelegram && tg) {
      try {
        if (tg.openTelegramLink && /^https:\/\/t\.me\//i.test(url)) {
          tg.openTelegramLink(url);
          return;
        }
      } catch (e) { /* fall through */ }
      try {
        if (tg.openLink) {
          tg.openLink(url);
          return;
        }
      } catch (e) { /* fall through */ }
    }
    try { window.open(url, '_blank', 'noopener,noreferrer'); } catch (e) { /* ignore */ }
  }

  function getAppUrl() {
    var configured = String(CONFIG.appUrl || '').trim();
    if (configured) return configured;
    if (location.protocol === 'http:' || location.protocol === 'https:') {
      return location.origin + location.pathname;
    }
    if (CONFIG.channelUrl) return CONFIG.channelUrl;
    return 'https://t.me/' + String(CONFIG.botUsername || '').replace(/^@/, '');
  }

  function copyToClipboard(text, successMessage) {
    function fallback() {
      try {
        var area = document.createElement('textarea');
        area.value = text;
        area.setAttribute('readonly', '');
        area.style.position = 'fixed';
        area.style.opacity = '0';
        area.style.top = '0';
        document.body.appendChild(area);
        area.select();
        var copied = document.execCommand('copy');
        document.body.removeChild(area);
        showToast(copied ? successMessage : 'کپی متن ممکن نشد؛ متن را دستی کپی کنید.');
      } catch (e) {
        showToast('کپی متن ممکن نشد؛ متن را دستی کپی کنید.');
      }
    }

    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(function () {
        showToast(successMessage);
      }).catch(fallback);
    } else {
      fallback();
    }
  }

  function shareContent(text) {
    var appUrl = getAppUrl();
    var fullText = text + '\n\n' + appUrl;
    var shareUrl = 'https://t.me/share/url?url=' + encodeURIComponent(appUrl) + '&text=' + encodeURIComponent(text);

    haptic('light');

    if (state.isTelegram) {
      openTelegramLink(shareUrl);
      return;
    }

    if (navigator.share) {
      navigator.share({ title: 'تابلویار', text: text, url: appUrl }).catch(function (error) {
        if (error && error.name === 'AbortError') return;
        copyToClipboard(fullText, 'متن نتیجه کپی شد.');
      });
      return;
    }

    copyToClipboard(fullText, 'متن نتیجه کپی شد.');
  }

  function openChannel() {
    var url = String(CONFIG.channelUrl || '').trim();
    if (!url) {
      showToast('کانال تابلویار هنوز راه‌اندازی نشده است.');
      return;
    }
    haptic('light');
    openTelegramLink(url);
  }

  function openFeedback() {
    var username = String(CONFIG.botUsername || '').replace(/^@/, '').trim();
    if (!username) {
      showToast('ربات پشتیبانی هنوز راه‌اندازی نشده است؛ به‌زودی فعال می‌شود.');
      return;
    }
    haptic('light');
    openTelegramLink('https://t.me/' + encodeURIComponent(username) + '?start=feedback');
  }

  function inviteFriends() {
    haptic('light');
    shareContent('تابلویار؛ دستیار محاسبات تابلو برق برای مهندسان و تابلوسازان.\nجریان موتور، سایز کابل، کلید اصلی، ترانسفورماتور، شینه، تهویه و آزمون روزانه.\nبرای باز کردن روی لینک بزنید:');
  }

  function startEdzOrder(kind) {
    var username = String(CONFIG.botUsername || '').replace(/^@/, '').trim();
    if (!username) {
      showToast('ربات تابلویار هنوز آماده نیست؛ به‌زودی فعال می‌شود.');
      return;
    }
    haptic('light');
    var payload = kind === 'bulk' ? 'edz_bulk' : 'edz_single';
    openTelegramLink('https://t.me/' + encodeURIComponent(username) + '?start=' + payload);
  }

  /* ---------------------------------------------------------------------
   * Toast and confirm modal
   * ------------------------------------------------------------------- */

  function showToast(message) {
    var region = $('#toast-region');
    if (!region) return;
    while (region.children.length >= 2) region.removeChild(region.firstChild);

    var toast = document.createElement('div');
    toast.className = 'toast';
    toast.textContent = message;
    region.appendChild(toast);

    window.setTimeout(function () {
      toast.classList.add('is-leaving');
      window.setTimeout(function () {
        if (toast.parentNode) toast.parentNode.removeChild(toast);
      }, 220);
    }, 2600);
  }

  function closeModal() {
    var root = $('#modal-root');
    if (root) root.innerHTML = '';
    state.confirmAction = null;
    document.body.style.overflow = '';
  }

  function openConfirmModal(options) {
    var root = $('#modal-root');
    if (!root) return;
    state.confirmAction = options.onConfirm || null;
    root.innerHTML =
      '<div class="modal-backdrop" data-modal-backdrop>' +
        '<div class="modal" role="dialog" aria-modal="true" aria-labelledby="modal-title" aria-describedby="modal-desc">' +
          '<div class="modal-icon">' + icon('trash') + '</div>' +
          '<h2 id="modal-title">' + escapeHtml(options.title) + '</h2>' +
          '<p id="modal-desc">' + escapeHtml(options.message) + '</p>' +
          '<div class="modal-actions">' +
            '<button type="button" class="btn btn-outline" data-modal-action="cancel">انصراف</button>' +
            '<button type="button" class="btn modal-confirm-danger" data-modal-action="confirm">' + escapeHtml(options.confirmLabel || 'تأیید') + '</button>' +
          '</div>' +
        '</div>' +
      '</div>';
    document.body.style.overflow = 'hidden';
    var cancel = root.querySelector('[data-modal-action="cancel"]');
    if (cancel) {
      try { cancel.focus({ preventScroll: true }); } catch (e) { cancel.focus(); }
    }
  }

  function handleModalClick(event) {
    var root = $('#modal-root');
    if (!root || !root.firstElementChild) return;
    var backdrop = root.firstElementChild;
    if (event.target === backdrop) {
      closeModal();
      return;
    }
    var button = closestEl(event.target, '[data-modal-action]');
    if (!button) return;
    var action = button.getAttribute('data-modal-action');
    if (action === 'cancel') {
      closeModal();
    } else if (action === 'confirm') {
      var callback = state.confirmAction;
      closeModal();
      if (typeof callback === 'function') callback();
    }
  }

  /* ---------------------------------------------------------------------
   * localStorage stores: history, quiz, pro
   * ------------------------------------------------------------------- */

  function readStore(key, fallback) {
    try {
      var raw = window.localStorage.getItem(key);
      if (!raw) return fallback;
      var parsed = JSON.parse(raw);
      return parsed === null || parsed === undefined ? fallback : parsed;
    } catch (e) {
      return fallback;
    }
  }

  function writeStore(key, value) {
    try {
      window.localStorage.setItem(key, JSON.stringify(value));
      return true;
    } catch (e) {
      return false;
    }
  }

  function generateId(prefix) {
    return prefix + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  }

  function loadHistory() {
    var raw = readStore(STORAGE_KEYS.history, []);
    if (!Array.isArray(raw)) return [];
    return raw.filter(function (item) {
      return item && typeof item === 'object' &&
        typeof item.id === 'string' &&
        typeof item.calcId === 'string' &&
        Boolean(CALCULATORS[item.calcId]) &&
        item.inputs && typeof item.inputs === 'object';
    }).map(function (item) {
      return {
        id: item.id,
        calcId: item.calcId,
        title: typeof item.title === 'string' ? item.title : CALCULATORS[item.calcId].title,
        inputs: item.inputs,
        summary: typeof item.summary === 'string' ? item.summary : '',
        createdAt: typeof item.createdAt === 'string' ? item.createdAt : new Date(0).toISOString()
      };
    });
  }

  function saveHistoryList(list) {
    return writeStore(STORAGE_KEYS.history, list);
  }

  function addHistoryEntry(entry) {
    var list = loadHistory();
    list.unshift(entry);
    if (list.length > HISTORY_LIMIT) list = list.slice(0, HISTORY_LIMIT);
    return saveHistoryList(list) ? list : null;
  }

  function deleteHistoryEntry(id) {
    var list = loadHistory().filter(function (item) { return item.id !== id; });
    saveHistoryList(list);
    return list;
  }

  function clearHistoryList() {
    saveHistoryList([]);
  }

  function defaultQuizStore() {
    return { bestScore: 0, streak: 0, lastCompletedDate: null, today: null };
  }

  function loadQuizStore() {
    var raw = readStore(STORAGE_KEYS.quiz, null);
    if (!raw || typeof raw !== 'object') return defaultQuizStore();
    var maxScore = quizBank.DAILY_COUNT;
    var best = Number(raw.bestScore);
    var streak = Number(raw.streak);
    var today = null;
    if (raw.today && typeof raw.today === 'object' && typeof raw.today.date === 'string') {
      var todayScore = Number(raw.today.score);
      var todayTotal = Number(raw.today.total);
      if (Number.isFinite(todayScore) && Number.isFinite(todayTotal) && todayTotal > 0) {
        today = {
          date: raw.today.date,
          score: Math.max(0, Math.min(todayTotal, Math.round(todayScore))),
          total: Math.min(maxScore, Math.round(todayTotal)),
          completedAt: typeof raw.today.completedAt === 'string' ? raw.today.completedAt : null
        };
      }
    }
    return {
      bestScore: Number.isFinite(best) && best >= 0 ? Math.min(maxScore, Math.round(best)) : 0,
      streak: Number.isFinite(streak) && streak > 0 ? Math.round(streak) : 0,
      lastCompletedDate: typeof raw.lastCompletedDate === 'string' ? raw.lastCompletedDate : null,
      today: today
    };
  }

  function saveQuizStore(store) {
    return writeStore(STORAGE_KEYS.quiz, store);
  }

  /* ---------------------------------------------------------------------
   * Dates (local calendar keys and Persian display)
   * ------------------------------------------------------------------- */

  function dateKeyFromDate(date) {
    return date.getFullYear() + '-' + pad2(date.getMonth() + 1) + '-' + pad2(date.getDate());
  }

  function getTodayKey() {
    return dateKeyFromDate(new Date());
  }

  function addDaysToKey(key, delta) {
    var parts = String(key).split('-').map(Number);
    if (parts.length !== 3 || parts.some(function (n) { return !Number.isFinite(n); })) return key;
    var date = new Date(parts[0], parts[1] - 1, parts[2]);
    date.setDate(date.getDate() + delta);
    return dateKeyFromDate(date);
  }

  function sameLocalDay(a, b) {
    return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
  }

  function formatTime(date) {
    try {
      return new Intl.DateTimeFormat('fa-IR', { hour: '2-digit', minute: '2-digit', hour12: false }).format(date);
    } catch (e) {
      return pad2(date.getHours()) + ':' + pad2(date.getMinutes());
    }
  }

  function formatDate(iso, mode) {
    var date = new Date(iso);
    if (!date || isNaN(date.getTime())) return '';
    var now = new Date();
    var time = formatTime(date);

    if (mode === 'short') {
      if (sameLocalDay(date, now)) return 'امروز، ' + time;
      var yesterday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
      if (sameLocalDay(date, yesterday)) return 'دیروز، ' + time;
      try {
        return new Intl.DateTimeFormat('fa-IR', { month: 'short', day: 'numeric' }).format(date);
      } catch (e) {
        return date.toLocaleDateString('fa-IR');
      }
    }

    try {
      return new Intl.DateTimeFormat('fa-IR', {
        year: 'numeric', month: 'short', day: 'numeric',
        hour: '2-digit', minute: '2-digit', hour12: false
      }).format(date);
    } catch (e) {
      return date.toLocaleString('fa-IR');
    }
  }

  /* ---------------------------------------------------------------------
   * Calculator metadata and form schema (UI only; formulas live in calculators.js)
   * ------------------------------------------------------------------- */

  function numField(name, label, unit, defaultValue, options) {
    var opts = options || {};
    return {
      type: 'number',
      name: name,
      label: label,
      unit: unit || '',
      default: String(defaultValue),
      placeholder: opts.placeholder || '',
      help: opts.help || '',
      optional: Boolean(opts.optional),
      dynamic: opts.dynamic || null,
      modeSource: opts.modeSource || null,
      visibleWhen: opts.visibleWhen || null
    };
  }

  function segmentField(name, label, defaultValue, options, help, extra) {
    var field = {
      type: 'segment',
      name: name,
      label: label,
      default: String(defaultValue),
      options: options,
      help: help || ''
    };
    if (extra) Object.keys(extra).forEach(function (key) { field[key] = extra[key]; });
    return field;
  }

  function selectField(name, label, defaultValue, options, help) {
    return {
      type: 'select',
      name: name,
      label: label,
      default: String(defaultValue),
      options: options,
      help: help || ''
    };
  }

  function phaseField(defaultPhase) {
    return segmentField('phases', 'تعداد فاز', defaultPhase || '3', [
      { value: '3', label: 'سه‌فاز' },
      { value: '1', label: 'تک‌فاز' }
    ]);
  }

  var CALCULATOR_LIST = [
    {
      id: 'motor',
      fn: 'motorCurrent',
      title: 'جریان موتور',
      icon: 'motor',
      shortDesc: 'جریان نامی، راه‌اندازی و حفاظت',
      desc: 'توان، ولتاژ و مشخصات موتور را وارد کنید تا جریان نامی، محدوده جریان راه‌اندازی، رله اضافه‌بار حرارتی، محدوده کلید حفاظت موتور و سایز کابل پیشنهادی را ببینید.',
      keywords: 'موتور motor جریان current آمپر ampere راه‌اندازی استارت رله بی‌متال اضافه‌بار ستاره مثلث soft starter direct star delta',
      fields: [
        numField('powerKw', 'توان موتور', 'kW', '15', { placeholder: '15', help: 'توان مکانیکی نامی روی پلاک موتور' }),
        numField('voltage', 'ولتاژ', 'V', '400', { placeholder: '400', help: 'ولتاژ خط در سه‌فاز یا ولتاژ فاز در تک‌فاز' }),
        phaseField('3'),
        numField('powerFactor', 'ضریب توان (cosφ)', '', '0.85', { placeholder: '0.85', help: 'معمولاً بین 0.8 تا 0.9' }),
        numField('efficiency', 'بازده موتور (η)', '', '0.88', { placeholder: '0.88', help: 'معمولاً بین 0.85 تا 0.95' }),
        selectField('startMethod', 'روش راه‌اندازی', 'direct', [
          { value: 'direct', label: 'راه‌اندازی مستقیم (DOL)' },
          { value: 'starDelta', label: 'ستاره–مثلث' },
          { value: 'soft', label: 'راه‌انداز نرم (Soft Starter)' }
        ], 'روش راه‌اندازی فقط روی نمایش جریان راه‌اندازی اثر دارد.')
      ]
    },
    {
      id: 'cable',
      fn: 'cableSize',
      title: 'سایز کابل',
      icon: 'cable',
      shortDesc: 'مقطع کابل طبق افت ولتاژ و آمپاسیتی',
      desc: 'جریان بار و طول مسیر را وارد کنید؛ سطح مقطع لازم از روی افت ولتاژ مجاز و ظرفیت حرارتی (آمپاسیتی) پیشنهاد می‌شود.',
      keywords: 'کابل cable سیم مقطع سطح مقطع افت ولتاژ آمپاسیتی مس آلومینیوم طول مسیر',
      extra: 'ampacityTable',
      fields: [
        numField('current', 'جریان بار', 'A', '50', { placeholder: '50', help: 'جریان پیوسته مدار' }),
        numField('length', 'طول مسیر یک‌طرفه', 'm', '30', { placeholder: '30', help: 'فاصله تابلو تا مصرف‌کننده' }),
        selectField('conductor', 'جنس هادی', 'copper', [
          { value: 'copper', label: 'مس' },
          { value: 'aluminum', label: 'آلومینیوم' }
        ]),
        phaseField('3'),
        numField('voltage', 'ولتاژ سیستم', 'V', '400', { placeholder: '400', help: 'ولتاژ خط در سه‌فاز یا ولتاژ فاز در تک‌فاز' }),
        numField('maxDropPercent', 'حداکثر افت ولتاژ مجاز', '%', '3', { placeholder: '3', help: 'مثلاً 3 برای روشنایی و 5 برای سایر مصارف' }),
        selectField('installMethod', 'روش نصب', 'air', [
          { value: 'air', label: 'در هوا / روی سینی و پایه' },
          { value: 'conduit', label: 'داخل لوله یا داکت' },
          { value: 'buried', label: 'زیر زمین' }
        ], 'روش نصب در محاسبه به صورت یادداشت اصلاح دما و ظرفیت لحاظ می‌شود.')
      ]
    },
    {
      id: 'convert',
      fn: 'powerCurrentConvert',
      title: 'تبدیل توان و جریان',
      icon: 'convert',
      shortDesc: 'تبدیل kW، kVA و آمپر به یکدیگر',
      desc: 'یکی از توان مؤثر، توان ظاهری یا جریان را وارد کنید تا مقادیر معادل توان و جریان سه‌فاز و تک‌فاز را یک‌جا ببینید.',
      keywords: 'تبدیل توان جریان power current kw kva kvar آمپر کیلووات کیلوولت آمپر ضریب توان',
      fields: [
        segmentField('mode', 'نوع ورودی', 'kw', [
          { value: 'kw', label: 'توان مؤثر (kW)' },
          { value: 'kva', label: 'توان ظاهری (kVA)' },
          { value: 'amps', label: 'جریان (A)' }
        ]),
        numField('value', 'توان مؤثر', 'kW', '30', {
          placeholder: '30',
          help: 'توان اکتیو مصرفی',
          modeSource: 'mode',
          dynamic: {
            kw: { label: 'توان مؤثر', unit: 'kW', help: 'توان اکتیو مصرفی', placeholder: '30' },
            kva: { label: 'توان ظاهری', unit: 'kVA', help: 'توان ظاهری قراردادی', placeholder: '30' },
            amps: { label: 'جریان', unit: 'A', help: 'جریان بار در تعداد فاز انتخاب‌شده', placeholder: '50' }
          }
        }),
        numField('voltage', 'ولتاژ', 'V', '400', { placeholder: '400', help: 'ولتاژ خط در سه‌فاز یا ولتاژ فاز در تک‌فاز' }),
        numField('powerFactor', 'ضریب توان (cosφ)', '', '0.85', { placeholder: '0.85', help: 'برای بارهای معمول صنعتی حدود 0.85' }),
        phaseField('3')
      ]
    },
    {
      id: 'transformer',
      fn: 'transformer',
      title: 'ترانسفورماتور',
      icon: 'transformer',
      shortDesc: 'جریان‌های نامی و کلید و شینه خروجی',
      desc: 'توان نامی و ولتاژهای اولیه و ثانویه ترانسفورماتور را وارد کنید تا جریان‌های نامی، کلید اصلی سمت ثانویه و پیشنهاد تقریبی شینه خروجی را ببینید.',
      keywords: 'ترانس ترانسفورماتور transformer kva جریان اولیه ثانویه شینه کلید اصلی',
      fields: [
        numField('ratingKva', 'توان نامی ترانسفورماتور', 'kVA', '630', { placeholder: '630', help: 'توان ظاهری نامی روی پلاک ترانس' }),
        numField('primaryVoltage', 'ولتاژ اولیه (سمت فشار قوی)', 'V', '20000', { placeholder: '20000', help: 'ولتاژ خط سمت اولیه' }),
        numField('secondaryVoltage', 'ولتاژ ثانویه (سمت فشار ضعیف)', 'V', '400', { placeholder: '400', help: 'ولتاژ خط سمت ثانویه' })
      ]
    },
    {
      id: 'power-factor',
      fn: 'powerFactorCorrection',
      title: 'اصلاح ضریب توان',
      icon: 'capacitor',
      shortDesc: 'محاسبه خازن و پله‌های بانک خازنی',
      desc: 'توان اکتیو، ضریب توان فعلی و ضریب توان هدف را وارد کنید تا توان راکتیو لازم، خازن مورد نیاز، ترکیب پله‌های پیشنهادی و جریان کل خازن را ببینید.',
      keywords: 'ضریب توان اصلاح خازن capacitor power factor بانک خازنی kvar راکتیو',
      fields: [
        numField('activePowerKw', 'توان اکتیو بار', 'kW', '100', { placeholder: '100', help: 'توان مؤثر مصرفی بار' }),
        numField('currentPf', 'ضریب توان فعلی', '', '0.8', { placeholder: '0.8', help: 'ضریب توان فعلی بار (کمتر از 1)' }),
        numField('targetPf', 'ضریب توان هدف', '', '0.95', { placeholder: '0.95', help: 'معمولاً 0.95 تا 0.98' }),
        numField('voltage', 'ولتاژ سیستم', 'V', '400', { placeholder: '400', help: 'ولتاژ خط شبکه برای محاسبه جریان خازن' })
      ]
    },
    {
      id: 'busbar',
      fn: 'busbarSize',
      title: 'سایز شینه',
      icon: 'busbar',
      shortDesc: 'ابعاد شینه تخت مسی یا آلومینیومی',
      desc: 'جریان عبوری و جنس شینه را انتخاب کنید تا سطح مقطع لازم، ابعاد شینه تخت از فهرست استاندارد و تعداد شینه موازی پیشنهاد شود.',
      keywords: 'شینه باسبار busbar مس آلومینیوم مسی آلومینیومی تخت ابعاد ضخامت عرض',
      fields: [
        numField('current', 'جریان عبوری', 'A', '400', { placeholder: '400', help: 'جریان پیوسته شینه' }),
        segmentField('material', 'جنس شینه', 'copper', [
          { value: 'copper', label: 'مس' },
          { value: 'aluminum', label: 'آلومینیوم' }
        ])
      ]
    },
    {
      id: 'ventilation',
      fn: 'panelVentilation',
      title: 'تهویه تابلو',
      icon: 'fan',
      shortDesc: 'دبی هوا، فن و کولر تابلویی',
      desc: 'تلفات حرارتی داخل تابلو، دمای محیط و ابعاد تابلو را وارد کنید تا دمای تخمینی بدون فن، دبی هوای مورد نیاز و محدوده فن یا کولر تابلویی پیشنهاد شود.',
      keywords: 'تهویه تابلو فن fan کولر هوا دما تلفات حرارتی ventilation cooling',
      fields: [
        numField('lossesW', 'تلفات داخلی تخمینی', 'W', '600', {
          placeholder: '600',
          help: 'راهنما: هر MCCB حدود 20 وات، هر کنتاکتور حدود 10 وات و هر درایو حدود 3٪ توان عبوری تلفات دارد.'
        }),
        numField('ambientC', 'دمای محیط', '°C', '35', { placeholder: '35', help: 'بیشترین دمای هوای اطراف تابلو' }),
        numField('maxInternalC', 'حداکثر دمای مجاز داخل', '°C', '50', { placeholder: '50', help: 'باید بیشتر از دمای محیط باشد' }),
        numField('heightCm', 'ارتفاع تابلو', 'cm', '200', { placeholder: '200' }),
        numField('widthCm', 'عرض تابلو', 'cm', '80', { placeholder: '80' }),
        numField('depthCm', 'عمق تابلو', 'cm', '60', { placeholder: '60' })
      ]
    },
    {
      id: 'main-breaker',
      fn: 'mainBreaker',
      title: 'انتخاب کلید اصلی',
      icon: 'breaker',
      shortDesc: 'MCCB، فیوز یا MCB و کابل ورودی',
      desc: 'جریان کل تابلو یا توان کل بار را وارد کنید تا رده پیشنهادی کلید اصلی (MCCB)، فیوز NH یا کلید مینیاتوری جایگزین و سایز کابل ورودی پیشنهاد شود.',
      keywords: 'کلید اصلی breaker mccb mcb فیوز nh فیوز main breaker کابل ورودی',
      fields: [
        segmentField('inputMode', 'مبنای ورودی', 'current', [
          { value: 'current', label: 'جریان کل (A)' },
          { value: 'kw', label: 'توان کل (kW)' }
        ]),
        numField('value', 'جریان کل تابلو', 'A', '100', {
          placeholder: '100',
          help: 'جمع جریان بارهای تابلو',
          modeSource: 'inputMode',
          dynamic: {
            current: { label: 'جریان کل تابلو', unit: 'A', help: 'جمع جریان بارهای تابلو', placeholder: '100' },
            kw: { label: 'توان کل تابلو', unit: 'kW', help: 'توان اکتیو کل بارهای تابلو', placeholder: '50' }
          }
        }),
        numField('voltage', 'ولتاژ سیستم', 'V', '400', { placeholder: '400', help: 'ولتاژ خط در سه‌فاز یا ولتاژ فاز در تک‌فاز' }),
        phaseField('3'),
        numField('powerFactor', 'ضریب توان (cosφ)', '', '0.85', {
          placeholder: '0.85',
          help: 'برای تبدیل توان به جریان استفاده می‌شود.',
          visibleWhen: { field: 'inputMode', equals: 'kw' }
        }),
        numField('shortCircuitKa', 'سطح اتصال کوتاه شبکه', 'kA', '', {
          placeholder: 'مثلاً 10',
          optional: true,
          help: 'اختیاری؛ فقط به صورت اطلاعاتی نمایش داده می‌شود'
        })
      ]
    }
  ];

  var CALCULATORS = {};
  CALCULATOR_LIST.forEach(function (def) {
    CALCULATORS[def.id] = def;
  });

  var PRO_PLANS = [
    {
      id: 'monthly',
      title: 'اشتراک ماهانه',
      periodLabel: '1 ماه',
      stars: 49,
      priceLabel: '49',
      per: 'ماهانه',
      featured: false,
      badge: '',
      saving: '',
      buttonLabel: 'فعال‌سازی ماهانه با 49 ستاره'
    },
    {
      id: 'quarterly',
      title: 'اشتراک سه ماهه',
      periodLabel: '3 ماه',
      stars: 119,
      priceLabel: '119',
      per: 'هر 3 ماه',
      featured: true,
      badge: 'پرفروش',
      saving: '19٪ صرفه‌جویی',
      buttonLabel: 'فعال‌سازی سه ماهه با 119 ستاره'
    },
    {
      id: 'yearly',
      title: 'اشتراک سالانه',
      periodLabel: '12 ماه',
      stars: 399,
      priceLabel: '399',
      per: 'سالانه',
      featured: false,
      badge: '',
      saving: '32٪ صرفه‌جویی',
      buttonLabel: 'فعال‌سازی سالانه با 399 ستاره'
    }
  ];

  /* ---------------------------------------------------------------------
   * Routing
   * ------------------------------------------------------------------- */

  function parseRoute() {
    var raw = String(location.hash || '').replace(/^#\/?/, '');
    var parts = raw.split('?')[0].split('/').filter(Boolean);

    if (parts.length === 0) return { name: 'home', key: 'home' };

    switch (parts[0]) {
      case 'home':
        return { name: 'home', key: 'home' };
      case 'history':
        return { name: 'history', key: 'history' };
      case 'quiz':
        return { name: 'quiz', key: 'quiz' };
      case 'pro':
        return { name: 'pro', key: 'pro' };
      case 'more':
        return { name: 'more', key: 'more' };
      case 'terms':
        return { name: 'terms', key: 'terms' };
      case 'edz':
        return { name: 'edz', key: 'edz' };
      case 'calc': {
        var calcId = safeDecode(parts[1] || '');
        if (!CALCULATORS[calcId]) return { name: 'home', key: 'home', redirect: 'home' };
        var savedId = parts[2] ? safeDecode(parts[2]) : null;
        return {
          name: 'calc',
          calcId: calcId,
          savedId: savedId,
          key: savedId ? ('calc/' + calcId + '/' + savedId) : ('calc/' + calcId)
        };
      }
      default:
        return { name: 'home', key: 'home', redirect: 'home' };
    }
  }

  function pathFromKey(key) {
    return '#/' + String(key || 'home');
  }

  function navigate(key, options) {
    var opts = options || {};
    var newHash = pathFromKey(key);
    if (location.hash === newHash) {
      handleRoute();
      return;
    }
    if (opts.replace) {
      state.suppressStackPush = true;
      try { history.replaceState(null, '', newHash); } catch (e) { location.replace(newHash); }
      handleRoute();
    } else {
      location.hash = newHash;
    }
  }

  function goBack() {
    if (!state.route) return;
    if (state.route.name !== 'calc' && state.route.name !== 'terms' && state.route.name !== 'edz') return;

    var target = null;
    while (state.routeStack.length > 0) {
      var candidate = state.routeStack.pop();
      if (candidate !== state.route.key) {
        target = candidate;
        break;
      }
    }

    if (!target) {
      if (state.route.name === 'calc') {
        target = state.route.savedId ? 'history' : 'home';
      } else if (state.route.name === 'edz') {
        target = 'home';
      } else {
        target = 'more';
      }
    }

    state.suppressStackPush = true;
    var newHash = pathFromKey(target);
    if (location.hash === newHash) {
      state.suppressStackPush = false;
      handleRoute();
    } else {
      location.hash = newHash;
    }
  }

  function handleRoute() {
    var route = parseRoute();
    if (route.redirect) {
      state.suppressStackPush = true;
      navigate(route.redirect, { replace: true });
      return;
    }

    if (state.route && state.route.key !== route.key && !state.suppressStackPush) {
      state.routeStack.push(state.route.key);
      if (state.routeStack.length > 30) state.routeStack.shift();
    }
    state.suppressStackPush = false;
    state.route = route;
    renderRoute(route);
  }

  function updateNav(route) {
    var activeTab = route.name;
    if (route.name === 'terms') activeTab = 'more';
    if (route.name === 'calc') activeTab = 'home';
    if (route.name === 'edz') activeTab = 'home';

    $all('#bottom-nav .nav-item').forEach(function (item) {
      if (item.getAttribute('data-tab') === activeTab) {
        item.setAttribute('aria-current', 'page');
      } else {
        item.removeAttribute('aria-current');
      }
    });
  }

  function renderRoute(route) {
    var view = $('#view');
    var nav = $('#bottom-nav');
    var shell = $('#app-shell');
    if (!view || !nav || !shell) return;

    closeModal();

    var isInner = route.name === 'calc' || route.name === 'terms' || route.name === 'edz';
    nav.hidden = isInner;
    shell.setAttribute('data-nav', isInner ? 'hidden' : 'visible');
    shell.setAttribute('data-page', route.name);
    updateNav(route);
    syncTelegramChrome(route);

    var pageTitle = 'تابلویار';

    switch (route.name) {
      case 'home':
        renderHomePage(view);
        pageTitle = 'خانه';
        break;
      case 'history':
        renderHistoryPage(view);
        pageTitle = 'تاریخچه';
        break;
      case 'quiz':
        renderQuizPage(view, { initial: true });
        pageTitle = 'آزمون روزانه';
        break;
      case 'pro':
        renderProPage(view);
        pageTitle = 'اشتراک ویژه';
        break;
      case 'more':
        renderMorePage(view);
        pageTitle = 'بیشتر';
        break;
      case 'terms':
        renderTermsPage(view);
        pageTitle = 'شرایط استفاده';
        break;
      case 'edz':
        renderEdzPage(view);
        pageTitle = 'سفارش فایل EDZ';
        break;
      case 'calc': {
        var rendered = renderCalculatorPage(view, route);
        if (!rendered) return;
        pageTitle = CALCULATORS[route.calcId].title;
        break;
      }
      default:
        renderHomePage(view);
        pageTitle = 'خانه';
    }

    document.title = pageTitle + ' | تابلویار';
    window.scrollTo(0, 0);

    var heading = view.querySelector('h1');
    if (heading) {
      heading.setAttribute('tabindex', '-1');
      try { heading.focus({ preventScroll: true }); } catch (e) { /* ignore */ }
    }
  }

  /* ---------------------------------------------------------------------
   * Home page
   * ------------------------------------------------------------------- */

  function calcCardTemplate(def) {
    return '<a class="calc-card" href="#/calc/' + def.id + '" data-calc-card="' + def.id + '">' +
      '<div class="calc-card-top">' +
        '<span class="calc-icon">' + icon(def.icon) + '</span>' +
        '<span class="calc-arrow">' + icon('chevron-left') + '</span>' +
      '</div>' +
      '<h3>' + escapeHtml(def.title) + '</h3>' +
      '<p>' + escapeHtml(def.shortDesc) + '</p>' +
    '</a>';
  }

  function renderHomePage(view) {
    var todayKey = getTodayKey();
    var quizStore = loadQuizStore();
    var done = todayKeyRecord(quizStore, todayKey);
    var streak = effectiveStreak(quizStore, todayKey);
    var history = loadHistory();
    var recent = history.slice(0, HOME_RECENT_LIMIT);

    var recentHtml;
    if (recent.length > 0) {
      recentHtml = '<div class="recent-list">' + recent.map(function (item) {
        return entryTemplate(item, false);
      }).join('') + '</div>';
    } else {
      recentHtml = '<div class="empty-mini">' + icon('history') + '<span>هنوز محاسبه‌ای ذخیره نکرده‌اید. بعد از هر محاسبه نتیجه را ذخیره کنید تا اینجا ببینید.</span></div>';
    }

    var quizText;
    var quizTitle;
    if (done) {
      quizTitle = 'آزمون امروز را انجام داده‌اید';
      quizText = 'امتیاز امروز: ' + faDigits(done.score) + ' از ' + faDigits(done.total) +
        (streak > 0 ? ' • ' + faDigits(streak) + ' روز پیوسته' : '') + ' • برای دیدن نتیجه بزنید';
    } else {
      quizTitle = 'آزمون کوتاه امروز';
      quizText = 'پنج سؤال چهارگزینه‌ای درباره تابلو، حفاظت، کابل و ارتینگ' +
        (streak > 0 ? ' • ' + faDigits(streak) + ' روز پیوسته' : '');
    }

    view.innerHTML =
      '<div class="home-page">' +
        '<section class="hero" aria-labelledby="home-title">' +
          '<div class="hero-top">' +
            '<div class="brand-mark">' + icon('logo') + '</div>' +
            '<div class="hero-title-wrap">' +
              '<p class="eyebrow">دستیار محاسبات تابلو برق</p>' +
              '<h1 id="home-title">تابلویار</h1>' +
            '</div>' +
          '</div>' +
          '<p class="hero-sub">محاسبات پرکاربرد تابلو برق، سریع و ساده در جیب شما؛ همه محاسبات روی همین دستگاه انجام می‌شود.</p>' +
          '<div class="hero-pills">' +
            '<span class="hero-pill">' + icon('check') + '۸ محاسبه‌گر تخصصی</span>' +
            '<span class="hero-pill">' + icon('check') + 'محاسبات روی دستگاه شما</span>' +
          '</div>' +
        '</section>' +

        '<div class="search-box">' +
          icon('search') +
          '<input id="calc-search" class="search-input" type="search" inputmode="search" autocomplete="off" placeholder="جست‌وجوی محاسبه‌گر..." aria-label="جست‌وجوی محاسبه‌گر" aria-controls="calc-grid">' +
          '<button type="button" class="search-clear" id="search-clear" data-action="clear-search" aria-label="پاک کردن جست‌وجو" hidden>' + icon('close') + '</button>' +
        '</div>' +
        '<p class="search-meta" id="search-meta" aria-live="polite">' + faDigits(CALCULATOR_LIST.length) + ' محاسبه‌گر</p>' +

        '<section aria-labelledby="calculators-title">' +
          '<div class="section-head"><h2 class="section-title" id="calculators-title">محاسبه‌گرها</h2></div>' +
          '<div class="calc-grid" id="calc-grid">' + CALCULATOR_LIST.map(calcCardTemplate).join('') + '</div>' +
          '<div class="empty-state search-empty" id="search-empty" hidden>' +
            '<div class="empty-icon">' + icon('search') + '</div>' +
            '<h2>محاسبه‌ای پیدا نشد</h2>' +
            '<p>عبارت دیگری را امتحان کنید یا جست‌وجو را پاک کنید تا همه محاسبه‌گرها را ببینید.</p>' +
            '<button type="button" class="btn btn-outline" data-action="clear-search">نمایش همه محاسبه‌گرها</button>' +
          '</div>' +
        '</section>' +

        '<section aria-labelledby="recent-title">' +
          '<div class="section-head">' +
            '<h2 class="section-title" id="recent-title">آخرین محاسبات من</h2>' +
            (history.length > 0 ? '<a class="section-link" href="#/history">مشاهده همه' + icon('chevron-left') + '</a>' : '') +
          '</div>' +
          recentHtml +
        '</section>' +

        '<section aria-labelledby="quiz-teaser-title">' +
          '<div class="section-head"><h2 class="section-title" id="quiz-teaser-title">آزمون امروز</h2></div>' +
          '<a class="quiz-teaser" href="#/quiz">' +
            '<span class="quiz-teaser-icon">' + icon('quiz') + '</span>' +
            '<div class="quiz-teaser-body">' +
              '<h3>' + quizTitle + '</h3>' +
              '<p>' + quizText + '</p>' +
            '</div>' +
            '<span class="quiz-teaser-go">' + icon('chevron-left') + '</span>' +
          '</a>' +
        '</section>' +

        '<section aria-labelledby="edz-teaser-title">' +
          '<div class="section-head"><h2 class="section-title" id="edz-teaser-title">فایل EDZ ایپلن</h2></div>' +
          '<a class="quiz-teaser" href="#/edz">' +
            '<span class="quiz-teaser-icon">' + icon('doc') + '</span>' +
            '<div class="quiz-teaser-body">' +
              '<h3>سفارش فایل EDZ محصولات</h3>' +
              '<p>فایل طراحی محصول مورد نیازت را تکی یا گروهی سفارش بده؛ تحویل حدود ۵ ساعت پس از تایید.</p>' +
            '</div>' +
            '<span class="quiz-teaser-go">' + icon('chevron-left') + '</span>' +
          '</a>' +
        '</section>' +

        '<aside class="ad-banner" aria-label="جایگاه تبلیغات داخلی">' +
          '<div class="ad-banner-icon">' + icon('ad') + '</div>' +
          '<div class="ad-banner-body">' +
            '<p class="ad-banner-title"><span class="ad-tag">تبلیغات</span> جایگاه تبلیغات داخلی</p>' +
            '<p>این فضا برای معرفی محصولات و خدمات مرتبط با تابلو برق رزرو شده است.</p>' +
          '</div>' +
        '</aside>' +
      '</div>';
  }

  function normalizeSearchText(value) {
    return String(value || '')
      .toLowerCase()
      .replace(/[يى]/g, 'ی')
      .replace(/ك/g, 'ک')
      .replace(/[أإآ]/g, 'ا')
      .replace(/[\u200c\u200e\u200f]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function filterHomeCards(query) {
    var grid = $('#calc-grid');
    if (!grid) return;
    var meta = $('#search-meta');
    var empty = $('#search-empty');
    var clear = $('#search-clear');
    var normalized = normalizeSearchText(query);
    var tokens = normalized ? normalized.split(' ') : [];
    var matched = 0;

    CALCULATOR_LIST.forEach(function (def) {
      var card = grid.querySelector('[data-calc-card="' + def.id + '"]');
      if (!card) return;
      var haystack = normalizeSearchText(def.title + ' ' + def.shortDesc + ' ' + def.keywords);
      var visible = tokens.every(function (token) { return haystack.indexOf(token) !== -1; });
      card.hidden = !visible;
      if (visible) matched += 1;
    });

    if (meta) {
      meta.textContent = tokens.length > 0
        ? (matched > 0 ? faDigits(matched) + ' محاسبه‌گر پیدا شد' : 'نتیجه‌ای پیدا نشد')
        : faDigits(CALCULATOR_LIST.length) + ' محاسبه‌گر';
    }
    if (grid) grid.hidden = matched === 0;
    if (empty) empty.hidden = matched !== 0;
    if (clear) clear.hidden = String(query || '').length === 0;
  }

  function clearSearchAndFocus() {
    var input = $('#calc-search');
    if (!input) return;
    input.value = '';
    filterHomeCards('');
    try { input.focus({ preventScroll: true }); } catch (e) { input.focus(); }
  }

  function entryTemplate(item, deletable) {
    var def = CALCULATORS[item.calcId];
    if (!def) return '';
    var href = '#/calc/' + encodeURIComponent(item.calcId) + '/' + encodeURIComponent(item.id);
    var inner =
      '<span class="entry-icon">' + icon(def.icon) + '</span>' +
      '<div class="entry-main">' +
        '<div class="entry-top">' +
          '<span class="entry-title">' + escapeHtml(def.title) + '</span>' +
          '<span class="entry-time">' + escapeHtml(formatDate(item.createdAt, 'short')) + '</span>' +
        '</div>' +
        '<div class="entry-summary">' + escapeHtml(item.summary || '') + '</div>' +
      '</div>' +
      '<span class="entry-chevron">' + icon('chevron-left') + '</span>';

    var link = '<a class="entry-link" href="' + escapeHtml(href) + '" aria-label="بازکردن ' + escapeHtml(def.title) + '">' + inner + '</a>';

    if (deletable) {
      return '<article class="history-item">' + link +
        '<button type="button" class="history-delete" data-action="delete-history" data-id="' + escapeHtml(item.id) + '" aria-label="حذف ' + escapeHtml(def.title) + ' از تاریخچه">' + icon('trash') + '</button>' +
      '</article>';
    }
    return '<div class="recent-item">' + link + '</div>';
  }

  /* ---------------------------------------------------------------------
   * Calculator page
   * ------------------------------------------------------------------- */

  function defaultValuesFor(def) {
    var values = {};
    def.fields.forEach(function (field) {
      values[field.name] = String(field.default === undefined ? '' : field.default);
    });
    return values;
  }

  function pickSchemaValues(def, rawInputs) {
    var picked = {};
    if (!rawInputs || typeof rawInputs !== 'object') return picked;
    def.fields.forEach(function (field) {
      if (Object.prototype.hasOwnProperty.call(rawInputs, field.name)) {
        var value = rawInputs[field.name];
        if (value !== undefined && value !== null) picked[field.name] = String(value);
      }
    });
    return picked;
  }

  function collectFormValues(form) {
    var values = {};
    Array.prototype.forEach.call(form.elements, function (el) {
      if (!el.name) return;
      if (el.type === 'radio') {
        if (el.checked) values[el.name] = el.value;
      } else if (el.type === 'checkbox') {
        if (el.checked) values[el.name] = el.value;
      } else {
        values[el.name] = el.value;
      }
    });
    return values;
  }

  function renderField(field, value) {
    var name = field.name;
    var inputId = 'f-' + name;
    var helpId = 'help-' + name;
    var errId = 'err-' + name;
    var describedBy = (field.help ? helpId + ' ' : '') + errId;
    var visibleAttr = field.visibleWhen
      ? ' data-visible-when="' + escapeHtml(field.visibleWhen.field) + '" data-visible-equals="' + escapeHtml(field.visibleWhen.equals) + '"'
      : '';
    var errorHtml = '<p class="field-error" id="' + errId + '" hidden></p>';
    var helpHtml = field.help ? '<p class="field-help" id="' + helpId + '">' + escapeHtml(field.help) + '</p>' : '';

    if (field.type === 'number') {
      var textValue = value === undefined || value === null ? '' : String(value);
      return '<div class="field" data-field="' + name + '"' + visibleAttr + '>' +
        '<label class="field-label" for="' + inputId + '"><span class="field-label-text">' + escapeHtml(field.label) + '</span></label>' +
        '<div class="input-wrap">' +
          '<input class="num-input" id="' + inputId + '" name="' + name + '" type="text" inputmode="decimal" autocomplete="off" spellcheck="false" maxlength="18" dir="ltr" value="' + escapeHtml(textValue) + '" placeholder="' + escapeHtml(field.placeholder || '') + '" aria-describedby="' + describedBy + '"' + (field.optional ? '' : ' aria-required="true"') + '>' +
          (field.unit ? '<span class="unit" aria-hidden="true">' + escapeHtml(field.unit) + '</span>' : '') +
        '</div>' +
        helpHtml + errorHtml +
      '</div>';
    }

    if (field.type === 'select') {
      var optionsHtml = field.options.map(function (option) {
        var selected = String(value) === String(option.value) ? ' selected' : '';
        return '<option value="' + escapeHtml(option.value) + '"' + selected + '>' + escapeHtml(option.label) + '</option>';
      }).join('');
      return '<div class="field" data-field="' + name + '"' + visibleAttr + '>' +
        '<label class="field-label" for="' + inputId + '"><span class="field-label-text">' + escapeHtml(field.label) + '</span></label>' +
        '<div class="select-wrap">' +
          '<select class="select-input" id="' + inputId + '" name="' + name + '" aria-describedby="' + describedBy + '">' + optionsHtml + '</select>' +
          icon('chevron-down') +
        '</div>' +
        helpHtml + errorHtml +
      '</div>';
    }

    if (field.type === 'segment') {
      var segmentHtml = field.options.map(function (option) {
        var checked = String(value) === String(option.value) ? ' checked' : '';
        return '<label class="seg-option">' +
          '<input type="radio" name="' + name + '" value="' + escapeHtml(option.value) + '"' + checked + '>' +
          '<span class="seg-text">' + escapeHtml(option.label) + '</span>' +
        '</label>';
      }).join('');
      return '<div class="field" data-field="' + name + '"' + visibleAttr + ' role="radiogroup" aria-labelledby="lbl-' + name + '" aria-describedby="' + describedBy + '">' +
        '<span class="field-label" id="lbl-' + name + '"><span class="field-label-text">' + escapeHtml(field.label) + '</span></span>' +
        '<div class="segmented">' + segmentHtml + '</div>' +
        helpHtml + errorHtml +
      '</div>';
    }

    return '';
  }

  function renderAmpacityDetails() {
    var rows = calc.getAmpacityTable();
    var body = rows.map(function (row) {
      return '<tr><td>' + escapeHtml(row.size) + '</td><td>' + escapeHtml(row.two) + '</td><td>' + escapeHtml(row.three) + '</td></tr>';
    }).join('');

    return '<details class="info-details">' +
      '<summary><span>جدول تقریبی آمپاسیتی کابل مسی PVC (در هوا)</span>' + icon('chevron-down') + '</summary>' +
      '<div class="details-body">' +
        '<table class="ampacity-table">' +
          '<thead><tr><th scope="col">سطح مقطع (mm²)</th><th scope="col">۲ هادی باردار (A)</th><th scope="col">۳ هادی باردار (A)</th></tr></thead>' +
          '<tbody>' + body + '</tbody>' +
        '</table>' +
        '<p class="table-note">مقادیر تقریبی برای کابل مسی با عایق PVC و ۲–۳ هادی باردار در هوای آزاد است؛ برای انتخاب نهایی جدول سازنده و ضریب دمای محیط را بررسی کنید.</p>' +
      '</div>' +
    '</details>';
  }

  function renderCalculatorPage(view, route) {
    var def = CALCULATORS[route.calcId];
    if (!def) return false;

    var historyEntry = null;
    if (route.savedId) {
      var allHistory = loadHistory();
      for (var i = 0; i < allHistory.length; i += 1) {
        if (allHistory[i].id === route.savedId) { historyEntry = allHistory[i]; break; }
      }
      if (!historyEntry || historyEntry.calcId !== def.id) {
        showToast('مورد ذخیره‌شده پیدا نشد.');
        navigate('history', { replace: true });
        return false;
      }
    }

    var values = defaultValuesFor(def);
    if (historyEntry) values = Object.assign(values, pickSchemaValues(def, historyEntry.inputs));

    var fieldsHtml = def.fields.map(function (field) {
      return renderField(field, values[field.name]);
    }).join('');

    view.innerHTML =
      '<div class="calc-page">' +
        '<div class="inner-head">' +
          '<button type="button" class="icon-btn" data-action="go-back" aria-label="بازگشت">' + icon('back') + '</button>' +
          '<div class="inner-head-title">' +
            '<p class="eyebrow">محاسبه‌گر</p>' +
            '<h1>' + escapeHtml(def.title) + '</h1>' +
          '</div>' +
        '</div>' +
        '<p class="calc-intro">' + escapeHtml(def.desc) + '</p>' +
        '<form id="calc-form" class="card form-card" novalidate autocomplete="off">' +
          '<p class="form-summary-error" id="form-error" role="alert" hidden>' + icon('alert') + '<span>لطفاً خطاهای مشخص‌شده را اصلاح کنید.</span></p>' +
          fieldsHtml +
          '<div class="calc-submit-wrap"><button type="submit" class="btn btn-primary calc-submit" id="calc-submit-btn">محاسبه کن</button></div>' +
        '</form>' +
        (def.extra === 'ampacityTable' ? renderAmpacityDetails() : '') +
        '<div class="result-root" id="result-root" aria-live="polite"></div>' +
        '<p class="disclaimer">' + icon('info') + '<span>' + DISCLAIMER + '</span></p>' +
      '</div>';

    var form = $('#calc-form', view);
    state.currentCalc = {
      calcId: def.id,
      def: def,
      savedId: route.savedId || null,
      lastInputs: null,
      lastResult: null,
      saved: false
    };

    syncDynamicFields(form);

    if (historyEntry) {
      var ok = computeAndDisplay(form, { scroll: false, fromHistory: true });
      if (!ok) showToast('نتیجه ذخیره‌شده قابل بازسازی نبود.');
      else {
        window.setTimeout(function () {
          var resultRoot = $('#result-root');
          if (resultRoot && resultRoot.firstChild) scrollElementIntoView(resultRoot, false, 'start');
        }, 60);
      }
    }

    return true;
  }

  function syncDynamicFields(form) {
    if (!form || !state.currentCalc) return;
    var values = collectFormValues(form);
    var def = state.currentCalc.def;

    $all('.field[data-visible-when]', form).forEach(function (fieldEl) {
      var controller = fieldEl.getAttribute('data-visible-when');
      var expected = fieldEl.getAttribute('data-visible-equals');
      var show = String(values[controller]) === String(expected);
      fieldEl.hidden = !show;
      if (!show) clearFieldError(fieldEl);
    });

    def.fields.forEach(function (field) {
      if (!field.dynamic) return;
      var activeKey = values[field.modeSource || 'mode'];
      var spec = field.dynamic[activeKey];
      if (!spec) return;
      var fieldEl = form.querySelector('.field[data-field="' + field.name + '"]');
      if (!fieldEl) return;

      var labelEl = fieldEl.querySelector('.field-label-text');
      if (labelEl && spec.label) labelEl.textContent = spec.label;

      var unitEl = fieldEl.querySelector('.unit');
      if (unitEl) {
        if (spec.unit === undefined) {
          unitEl.hidden = false;
        } else if (spec.unit === '') {
          unitEl.hidden = true;
        } else {
          unitEl.hidden = false;
          unitEl.textContent = spec.unit;
        }
      }

      var helpEl = fieldEl.querySelector('.field-help');
      if (helpEl && spec.help !== undefined) helpEl.textContent = spec.help;

      var inputEl = fieldEl.querySelector('.num-input');
      if (inputEl && spec.placeholder !== undefined) inputEl.setAttribute('placeholder', spec.placeholder);
    });
  }

  function clearFieldError(fieldEl) {
    if (!fieldEl) return;
    fieldEl.classList.remove('has-error');
    var errorEl = fieldEl.querySelector('.field-error');
    if (errorEl) {
      errorEl.hidden = true;
      errorEl.textContent = '';
    }
    $all('[aria-invalid="true"]', fieldEl).forEach(function (el) {
      el.removeAttribute('aria-invalid');
    });
  }

  function showFormErrors(form, errors) {
    var errorMap = errors || {};
    var firstInvalid = null;
    var hasAny = false;

    $all('.field', form).forEach(function (fieldEl) {
      if (fieldEl.hidden) {
        clearFieldError(fieldEl);
        return;
      }
      var name = fieldEl.getAttribute('data-field');
      var message = errorMap[name];
      var errorEl = fieldEl.querySelector('.field-error');
      if (message) {
        hasAny = true;
        fieldEl.classList.add('has-error');
        if (errorEl) {
          errorEl.textContent = message;
          errorEl.hidden = false;
        }
        $all('.num-input, .select-input', fieldEl).forEach(function (el) {
          el.setAttribute('aria-invalid', 'true');
        });
        if (!firstInvalid) firstInvalid = fieldEl;
      } else {
        clearFieldError(fieldEl);
      }
    });

    var summary = $('#form-error', form);
    if (summary) summary.hidden = !hasAny;

    if (firstInvalid) {
      var focusTarget = firstInvalid.querySelector('.num-input, .select-input, input[type="radio"]:checked, input[type="radio"]');
      if (focusTarget) {
        try { focusTarget.focus({ preventScroll: false }); } catch (e) { focusTarget.focus(); }
      }
      var rect = firstInvalid.getBoundingClientRect();
      if (rect.top < 0 || rect.top > window.innerHeight - 80) {
        scrollElementIntoView(firstInvalid, true, 'center');
      }
    }
  }

  function invalidateResultOnEdit() {
    var resultRoot = $('#result-root');
    if (resultRoot) resultRoot.innerHTML = '';
    if (state.currentCalc) {
      state.currentCalc.lastInputs = null;
      state.currentCalc.lastResult = null;
      state.currentCalc.saved = false;
    }
    var summary = $('#form-error');
    if (summary) summary.hidden = true;
  }

  function autoAdjustVoltage(form, changedInput) {
    if (!changedInput || changedInput.name !== 'phases') return;
    var voltageInput = form.querySelector('[name="voltage"]');
    if (!voltageInput) return;
    var currentValue = String(voltageInput.value).trim();
    var newPhases = String(changedInput.value);
    if (newPhases === '1' && (currentValue === '400' || currentValue === '380')) {
      voltageInput.value = '230';
    } else if (newPhases === '3' && (currentValue === '230' || currentValue === '220')) {
      voltageInput.value = '400';
    }
  }

  function resultRowTemplate(row) {
    var unitHtml = row.unit ? ' <span class="unit-inline">' + escapeHtml(row.unit) + '</span>' : '';
    var toneClass = row.tone === 'warn' ? ' tone-warn' : (row.tone === 'good' ? ' tone-good' : '');
    return '<div class="result-row">' +
      '<div class="result-row-label">' + escapeHtml(row.label) + '</div>' +
      '<div class="result-row-value' + toneClass + '" dir="auto">' + escapeHtml(row.value) + unitHtml + '</div>' +
    '</div>';
  }

  function resultCardTemplate(def, result) {
    var rowsHtml = result.rows.map(resultRowTemplate).join('');
    var messageHtml = result.message
      ? '<div class="result-message" role="status">' + icon('check') + '<span>' + escapeHtml(result.message) + '</span></div>'
      : '';
    var warningsHtml = result.warnings.length > 0
      ? '<ul class="result-warnings" aria-label="هشدارها">' + result.warnings.map(function (warning) {
          return '<li class="result-warning">' + icon('alert') + '<span>' + escapeHtml(warning) + '</span></li>';
        }).join('') + '</ul>'
      : '';
    var notesHtml = result.notes.length > 0
      ? '<ul class="result-notes" aria-label="توضیحات">' + result.notes.map(function (note) {
          return '<li class="result-note"><span>' + escapeHtml(note) + '</span></li>';
        }).join('') + '</ul>'
      : '';

    return '<article class="result-card" aria-label="نتیجه محاسبه ' + escapeHtml(def.title) + '">' +
      '<div class="result-hero">' +
        '<p class="result-label">' + escapeHtml(result.primary.label) + '</p>' +
        '<div class="result-main">' +
          '<span class="result-value">' + escapeHtml(result.primary.value) + '</span>' +
          (result.primary.unit ? '<span class="result-unit">' + escapeHtml(result.primary.unit) + '</span>' : '') +
        '</div>' +
      '</div>' +
      messageHtml +
      (rowsHtml ? '<div class="result-body"><div class="result-rows">' + rowsHtml + '</div></div>' : '') +
      warningsHtml +
      notesHtml +
      '<div class="result-actions">' +
        '<button type="button" class="btn btn-primary" data-action="share-result">' + icon('share') + 'اشتراک‌گذاری نتیجه</button>' +
        '<div class="btn-row">' +
          '<button type="button" class="btn btn-outline" data-action="save-result" id="save-result-btn">' + icon('bookmark') + 'ذخیره در تاریخچه</button>' +
          '<button type="button" class="btn btn-outline" data-action="reset-calc">' + icon('refresh') + 'محاسبه دوباره</button>' +
        '</div>' +
      '</div>' +
    '</article>';
  }

  function markSaveButtonSaved() {
    var button = $('#save-result-btn');
    if (!button) return;
    button.disabled = true;
    button.innerHTML = icon('check') + 'ذخیره شده';
  }

  function computeAndDisplay(form, options) {
    var opts = options || {};
    if (!form || !state.currentCalc) return false;
    var def = state.currentCalc.def;
    var inputs = collectFormValues(form);
    var result = calc.calculate(def.fn, inputs);
    var resultRoot = $('#result-root');

    if (!result || !result.ok) {
      if (resultRoot) resultRoot.innerHTML = '';
      state.currentCalc.lastInputs = null;
      state.currentCalc.lastResult = null;
      state.currentCalc.saved = false;
      showFormErrors(form, (result && result.errors) || {});
      haptic('error');
      return false;
    }

    showFormErrors(form, {});
    state.currentCalc.lastInputs = inputs;
    state.currentCalc.lastResult = result;
    state.currentCalc.saved = Boolean(opts.fromHistory);

    if (resultRoot) resultRoot.innerHTML = resultCardTemplate(def, result);
    if (opts.fromHistory) markSaveButtonSaved();

    if (opts.fromHistory) haptic('light');
    else haptic('success');

    if (opts.scroll) {
      window.setTimeout(function () {
        var root = $('#result-root');
        if (root && root.firstChild) scrollElementIntoView(root, true, 'start');
      }, 50);
    }
    return true;
  }

  function runCurrentForm(options) {
    var form = $('#calc-form');
    if (!form) return;
    var optionsSafe = options || {};
    if (optionsSafe.fromButton) invalidateResultOnEdit();
    computeAndDisplay(form, { scroll: optionsSafe.scroll !== false });
  }

  function shareCurrentResult() {
    if (!state.currentCalc || !state.currentCalc.lastResult) return;
    shareContent(state.currentCalc.lastResult.shareText);
  }

  function saveCurrentResult() {
    if (!state.currentCalc || !state.currentCalc.lastResult || !state.currentCalc.lastInputs) return;
    if (state.currentCalc.saved) return;

    var def = state.currentCalc.def;
    var entry = {
      id: generateId('h_'),
      calcId: def.id,
      title: def.title,
      inputs: Object.assign({}, state.currentCalc.lastInputs),
      summary: state.currentCalc.lastResult.summary || '',
      createdAt: new Date().toISOString()
    };

    var list = addHistoryEntry(entry);
    if (!list) {
      showToast('ذخیره در حافظه ممکن نشد.');
      haptic('error');
      return;
    }

    state.currentCalc.saved = true;
    markSaveButtonSaved();
    showToast('در تاریخچه ذخیره شد.');
    haptic('success');
  }

  function resetCurrentCalculator() {
    if (!state.currentCalc) return;
    var def = state.currentCalc.def;
    var form = $('#calc-form');
    if (!form) return;
    var defaults = defaultValuesFor(def);

    def.fields.forEach(function (field) {
      var fieldEl = form.querySelector('.field[data-field="' + field.name + '"]');
      if (!fieldEl) return;
      if (field.type === 'number' || field.type === 'select') {
        var input = fieldEl.querySelector('[name="' + field.name + '"]');
        if (input) input.value = defaults[field.name];
      } else if (field.type === 'segment') {
        $all('input[name="' + field.name + '"]', fieldEl).forEach(function (radio) {
          radio.checked = String(radio.value) === String(defaults[field.name]);
        });
      }
      clearFieldError(fieldEl);
    });

    syncDynamicFields(form);
    invalidateResultOnEdit();
    showToast('فرم به مقادیر پیش‌فرض بازگشت.');
    haptic('light');
    scrollWindowTo(0, true);
  }

  /* ---------------------------------------------------------------------
   * History page
   * ------------------------------------------------------------------- */

  function renderHistoryPage(view) {
    var list = loadHistory();
    var header =
      '<div class="page-head">' +
        '<div class="page-head-main">' +
          '<p class="eyebrow">سوابق شما</p>' +
          '<h1 class="page-title">تاریخچه</h1>' +
          '<p class="page-sub">' + (list.length > 0
            ? faDigits(list.length) + ' محاسبه ذخیره‌شده روی همین دستگاه'
            : 'محاسبات ذخیره‌شده شما روی همین دستگاه نگه داشته می‌شود') + '</p>' +
        '</div>' +
      '</div>';

    if (list.length === 0) {
      view.innerHTML =
        '<section aria-label="تاریخچه">' + header +
          '<div class="empty-state">' +
            '<div class="empty-icon">' + icon('history') + '</div>' +
            '<h2>هنوز محاسبه‌ای ذخیره نکرده‌اید</h2>' +
            '<p>بعد از هر محاسبه روی «ذخیره در تاریخچه» بزنید تا نتیجه اینجا بماند و هر وقت خواستید دوباره بازش کنید.</p>' +
            '<a class="btn btn-primary" href="#/home">' + icon('home') + 'شروع محاسبه</a>' +
          '</div>' +
        '</section>';
      return;
    }

    view.innerHTML =
      '<section aria-label="تاریخچه">' + header +
        '<div class="history-toolbar">' +
          '<button type="button" class="text-btn danger" data-action="delete-all-history">' + icon('trash') + 'حذف همه</button>' +
        '</div>' +
        '<div class="history-list">' + list.map(function (item) {
          return entryTemplate(item, true);
        }).join('') + '</div>' +
      '</section>';
  }

  function refreshHistoryKeepingScroll() {
    var view = $('#view');
    if (!view) return;
    var y = window.scrollY;
    renderHistoryPage(view);
    window.scrollTo(0, y);
  }

  /* ---------------------------------------------------------------------
   * Daily quiz
   * ------------------------------------------------------------------- */

  function todayKeyRecord(store, todayKey) {
    if (store && store.today && store.today.date === todayKey) return store.today;
    return null;
  }

  function effectiveStreak(store, todayKey) {
    if (!store || !store.lastCompletedDate) return 0;
    if (store.lastCompletedDate === todayKey) return store.streak || 0;
    if (store.lastCompletedDate === addDaysToKey(todayKey, -1)) return store.streak || 0;
    return 0;
  }

  function ensureQuizSession() {
    var today = getTodayKey();
    if (state.quizSession && state.quizSession.dateKey === today) return state.quizSession;

    var store = loadQuizStore();
    var done = todayKeyRecord(store, today);

    if (done) {
      state.quizSession = {
        dateKey: today,
        mode: 'done',
        questions: quizBank.getDailyQuiz(today),
        index: 0,
        answers: [],
        score: done.score,
        total: done.total || quizBank.DAILY_COUNT,
        completedAt: done.completedAt || null
      };
    } else {
      var questions = quizBank.getDailyQuiz(today);
      state.quizSession = {
        dateKey: today,
        mode: 'playing',
        questions: questions,
        index: 0,
        answers: questions.map(function () { return null; }),
        score: null,
        total: questions.length,
        completedAt: null
      };
    }
    return state.quizSession;
  }

  function finishQuiz(session) {
    var total = session.questions.length;
    var score = 0;
    session.questions.forEach(function (question, index) {
      if (session.answers[index] === question.correctIndex) score += 1;
    });

    var today = session.dateKey;
    var store = loadQuizStore();
    var alreadyDoneToday = Boolean(todayKeyRecord(store, today));

    if (!alreadyDoneToday) {
      if (store.lastCompletedDate === addDaysToKey(today, -1)) {
        store.streak = (store.streak || 0) + 1;
      } else {
        store.streak = 1;
      }
      store.lastCompletedDate = today;
    } else if (!store.lastCompletedDate) {
      store.lastCompletedDate = today;
      store.streak = Math.max(1, store.streak || 0);
    }

    store.bestScore = Math.max(Number(store.bestScore) || 0, score);
    store.today = {
      date: today,
      score: score,
      total: total,
      completedAt: new Date().toISOString()
    };
    saveQuizStore(store);

    session.mode = 'done';
    session.score = score;
    session.total = total;
    session.completedAt = store.today.completedAt;
  }

  function quizPageHtml() {
    var session = ensureQuizSession();
    if (session.mode === 'done') return quizDoneHtml(session);

    var questions = session.questions;
    var total = questions.length;
    var question = questions[session.index];
    var selected = session.answers[session.index];
    var answered = selected !== null && selected !== undefined;

    var progressValue = session.index + (answered ? 1 : 0);
    var progressPercent = total > 0 ? Math.round((progressValue / total) * 100) : 0;

    var optionsHtml = question.options.map(function (optionText, optionIndex) {
      var classes = 'quiz-option';
      var optIcon = '';
      if (answered) {
        if (optionIndex === question.correctIndex) {
          classes += ' is-correct';
          optIcon = '<svg class="ico opt-icon" aria-hidden="true" focusable="false"><use href="#i-check"></use></svg>';
        } else if (optionIndex === selected) {
          classes += ' is-wrong';
          optIcon = '<svg class="ico opt-icon" aria-hidden="true" focusable="false"><use href="#i-close"></use></svg>';
        }
      }
      return '<button type="button" class="' + classes + '" data-action="quiz-answer" data-option="' + optionIndex + '"' + (answered ? ' disabled' : '') + '>' +
        '<span class="opt-mark">' + faDigits(optionIndex + 1) + '</span>' +
        '<span class="opt-text">' + escapeHtml(optionText) + '</span>' +
        optIcon +
      '</button>';
    }).join('');

    var feedbackHtml = '';
    if (answered) {
      var isCorrect = selected === question.correctIndex;
      var feedbackBody = isCorrect
        ? escapeHtml(question.explanation)
        : '<strong>پاسخ درست: ' + escapeHtml(question.options[question.correctIndex]) + '</strong><br>' + escapeHtml(question.explanation);
      feedbackHtml =
        '<div class="quiz-feedback ' + (isCorrect ? 'is-correct' : 'is-wrong') + '" role="status">' +
          '<div class="quiz-feedback-head">' + icon(isCorrect ? 'check' : 'close') + '<span>' + (isCorrect ? 'پاسخ درست است' : 'پاسخ نادرست است') + '</span></div>' +
          '<p>' + feedbackBody + '</p>' +
        '</div>' +
        '<div class="quiz-next-wrap">' +
          '<button type="button" class="btn btn-primary quiz-next" data-action="quiz-next">' +
            (session.index === total - 1 ? 'مشاهده نتیجه' : 'سؤال بعدی') + icon('chevron-left') +
          '</button>' +
        '</div>';
    }

    return '<section class="quiz-page" aria-label="آزمون روزانه">' +
      '<div class="page-head">' +
        '<div class="page-head-main">' +
          '<p class="eyebrow">آزمون روزانه</p>' +
          '<h1 class="page-title">آزمون امروز</h1>' +
          '<p class="page-sub">پنج سؤال کوتاه درباره تابلو برق، حفاظت، کابل، ارتینگ و استانداردها.</p>' +
        '</div>' +
      '</div>' +
      '<div class="quiz-top">' +
        '<span class="quiz-progress-text">سؤال ' + faDigits(session.index + 1) + ' از ' + faDigits(total) + '</span>' +
        '<span class="quiz-category">' + escapeHtml(question.category) + '</span>' +
      '</div>' +
      '<div class="progress-track" role="progressbar" aria-label="پیشرفت آزمون" aria-valuemin="0" aria-valuemax="' + total + '" aria-valuenow="' + progressValue + '">' +
        '<div class="progress-fill" style="width:' + progressPercent + '%"></div>' +
      '</div>' +
      '<div class="quiz-card-main">' +
        '<h2 class="quiz-question">' + escapeHtml(question.question) + '</h2>' +
        '<div class="quiz-options">' + optionsHtml + '</div>' +
        feedbackHtml +
      '</div>' +
    '</section>';
  }

  function quizDoneHtml(session) {
    var score = Math.max(0, Math.min(session.total, Number(session.score) || 0));
    var total = session.total || quizBank.DAILY_COUNT;
    var percent = total > 0 ? Math.round((score / total) * 100) : 0;

    var store = loadQuizStore();
    var best = Math.max(Number(store.bestScore) || 0, score);
    var streak = effectiveStreak(store, session.dateKey);

    var title;
    var desc;
    if (score === total) {
      title = 'عالی بود!';
      desc = 'همه پاسخ‌ها درست بودند. دانش شما از تابلو برق محکم است.';
    } else if (score >= Math.ceil(total * 0.6)) {
      title = 'خوب بود!';
      desc = 'با یک مرور کوتاه می‌توانید به امتیاز کامل برسید. فردا آزمون تازه‌ای در انتظار شماست.';
    } else {
      title = 'اشکالی ندارد!';
      desc = 'توضیح هر سؤال را مرور کنید؛ فردا آزمون تازه‌ای در انتظار شماست.';
    }

    return '<section class="quiz-page" aria-label="نتیجه آزمون">' +
      '<div class="page-head">' +
        '<div class="page-head-main">' +
          '<p class="eyebrow">آزمون روزانه</p>' +
          '<h1 class="page-title">آزمون امروز</h1>' +
        '</div>' +
      '</div>' +
      '<div class="quiz-result">' +
        '<div class="score-ring" style="--pct:' + percent + '%" role="img" aria-label="امتیاز ' + faDigits(score) + ' از ' + faDigits(total) + '">' +
          '<div class="score-ring-inner">' +
            '<span class="score-big">' + faDigits(score) + ' / ' + faDigits(total) + '</span>' +
            '<span class="score-of">امتیاز امروز</span>' +
          '</div>' +
        '</div>' +
        '<h2>' + title + '</h2>' +
        '<p class="quiz-result-desc">' + desc + '</p>' +
        '<div class="quiz-stats">' +
          '<div class="quiz-stat">' + icon('star') + '<span class="quiz-stat-value">' + faDigits(best) + ' / ' + faDigits(total) + '</span><span class="quiz-stat-label">بهترین امتیاز</span></div>' +
          '<div class="quiz-stat">' + icon('flame') + '<span class="quiz-stat-value">' + faDigits(streak) + ' روز</span><span class="quiz-stat-label">روزهای پیوسته</span></div>' +
        '</div>' +
        '<div class="quiz-result-actions">' +
          '<button type="button" class="btn btn-primary" data-action="share-quiz">' + icon('share') + 'اشتراک‌گذاری نتیجه</button>' +
          '<button type="button" class="btn btn-outline" data-action="quiz-retry">' + icon('refresh') + 'تلاش دوباره' + '</button>' +
        '</div>' +
      '</div>' +
    '</section>';
  }

  function renderQuizPage(view, options) {
    var opts = options || {};
    var y = window.scrollY;
    view.innerHTML = quizPageHtml();
    if (opts.scrollTop) {
      window.scrollTo(0, 0);
    } else if (opts.preserveScroll) {
      window.scrollTo(0, y);
    }
  }

  function selectQuizAnswer(optionIndex) {
    var session = state.quizSession;
    if (!session || session.mode !== 'playing') return;
    var question = session.questions[session.index];
    if (!question) return;
    if (!Number.isInteger(optionIndex) || optionIndex < 0 || optionIndex >= question.options.length) return;
    if (session.answers[session.index] !== null && session.answers[session.index] !== undefined) return;

    session.answers[session.index] = optionIndex;
    haptic(optionIndex === question.correctIndex ? 'success' : 'error');

    var view = $('#view');
    if (!view) return;
    renderQuizPage(view, { preserveScroll: true });

    var nextButton = view.querySelector('.quiz-next');
    if (nextButton) scrollElementIntoView(nextButton, true, 'center');
  }

  function advanceQuiz() {
    var session = state.quizSession;
    if (!session || session.mode !== 'playing') return;
    var selected = session.answers[session.index];
    if (selected === null || selected === undefined) return;

    var view = $('#view');
    if (!view) return;

    if (session.index < session.questions.length - 1) {
      session.index += 1;
      haptic('light');
      renderQuizPage(view, { scrollTop: true });
    } else {
      finishQuiz(session);
      haptic('success');
      renderQuizPage(view, { scrollTop: true });
    }
  }

  function retryQuiz() {
    var session = state.quizSession;
    if (!session) return;
    session.mode = 'playing';
    session.index = 0;
    session.answers = session.questions.map(function () { return null; });
    session.score = null;
    session.total = session.questions.length;
    session.completedAt = null;
    haptic('light');
    var view = $('#view');
    if (view) renderQuizPage(view, { scrollTop: true });
  }

  function shareQuizResult() {
    var session = state.quizSession;
    if (!session || session.mode !== 'done') return;
    var store = loadQuizStore();
    var best = Math.max(Number(store.bestScore) || 0, Number(session.score) || 0);
    var streak = effectiveStreak(store, session.dateKey);
    var text = 'تابلویار | آزمون امروز\n' +
      'امتیاز من: ' + session.score + ' از ' + session.total + '\n' +
      'بهترین امتیاز: ' + best + ' از ' + session.total + '\n' +
      'روزهای پیوسته: ' + streak + '\n' +
      'تو هم آزمون امروز تابلویار را امتحان کن:';
    shareContent(text);
  }

  /* ---------------------------------------------------------------------
   * Pro / subscription page
   * ------------------------------------------------------------------- */

  var COMPARISON_ROWS = [
    {
      feature: '۸ ماشین‌حساب تخصصی',
      free: { type: 'yes', label: 'دارد' },
      pro: { type: 'yes', label: 'دارد' }
    },
    {
      feature: 'تاریخچه محاسبات',
      free: { type: 'text', label: 'روی همین دستگاه' },
      pro: { type: 'soon', label: 'نامحدود و همگام‌سازی' }
    },
    {
      feature: 'آزمون روزانه و روزهای پیوسته',
      free: { type: 'yes', label: 'دارد' },
      pro: { type: 'yes', label: 'دارد' }
    },
    {
      feature: 'اشتراک‌گذاری نتیجه',
      free: { type: 'yes', label: 'دارد' },
      pro: { type: 'yes', label: 'دارد' }
    },
    {
      feature: 'حذف تبلیغات داخلی',
      free: { type: 'no', label: 'ندارد' },
      pro: { type: 'yes', label: 'دارد' }
    },
    {
      feature: 'گزارش خروجی PDF تابلو',
      free: { type: 'no', label: 'ندارد' },
      pro: { type: 'soon', label: 'به‌زودی' }
    },
    {
      feature: 'پشتیبانی مستقیم',
      free: { type: 'text', label: 'از طریق کانال' },
      pro: { type: 'soon', label: 'به‌زودی' }
    }
  ];

  function comparisonCell(cell) {
    if (cell.type === 'yes') {
      return '<span class="compare-mark yes">' + icon('check') + '<span>' + escapeHtml(cell.label) + '</span></span>';
    }
    if (cell.type === 'no') {
      return '<span class="compare-mark no">' + icon('minus') + '<span>' + escapeHtml(cell.label) + '</span></span>';
    }
    if (cell.type === 'soon') {
      return '<span class="compare-mark soon">' + icon('clock') + '<span>' + escapeHtml(cell.label) + '</span></span>';
    }
    return '<span>' + escapeHtml(cell.label || '') + '</span>';
  }

  function planCardTemplate(plan) {
    return '<article class="plan-card' + (plan.featured ? ' is-featured' : '') + '">' +
      (plan.badge ? '<span class="plan-badge">' + escapeHtml(plan.badge) + '</span>' : '') +
      '<div class="plan-top">' +
        '<div class="plan-info">' +
          '<h3 class="plan-title">' + escapeHtml(plan.title) + (plan.saving ? '<span class="plan-save">' + escapeHtml(plan.saving) + '</span>' : '') + '</h3>' +
          '<p class="plan-sub">' + escapeHtml(plan.periodLabel) + ' دسترسی کامل به امکانات پرو</p>' +
        '</div>' +
        '<div class="plan-price">' +
          '<span class="plan-price-main">' + icon('star') + '<span>' + escapeHtml(plan.priceLabel) + '</span></span>' +
          '<span class="plan-price-label">' + escapeHtml(plan.per) + ' • Telegram Stars</span>' +
        '</div>' +
      '</div>' +
      '<button type="button" class="btn ' + (plan.featured ? 'btn-gold' : 'btn-primary') + ' plan-btn" data-action="buy-plan" data-plan="' + escapeHtml(plan.id) + '">' +
        escapeHtml(plan.buttonLabel) +
      '</button>' +
    '</article>';
  }

  function renderProPage(view) {
    var proStore = readStore(STORAGE_KEYS.pro, null);
    var isPro = Boolean(proStore && proStore.status === 'paid');

    var rowsHtml = COMPARISON_ROWS.map(function (row) {
      return '<tr>' +
        '<td>' + escapeHtml(row.feature) + '</td>' +
        '<td>' + comparisonCell(row.free) + '</td>' +
        '<td>' + comparisonCell(row.pro) + '</td>' +
      '</tr>';
    }).join('');

    view.innerHTML =
      '<section aria-label="اشتراک ویژه">' +
        '<div class="page-head">' +
          '<div class="page-head-main">' +
            '<p class="eyebrow">اشتراک ویژه</p>' +
            '<h1 class="page-title">تابلویار پرو</h1>' +
            '<p class="page-sub">ابزارهای حرفه‌ای بیشتر برای طراحی و ساخت سریع‌تر تابلو</p>' +
          '</div>' +
        '</div>' +

        '<div class="pro-hero">' +
          '<div class="pro-hero-top">' +
            '<span class="pro-badge">' + icon('star') + '</span>' +
            '<h2>نسخه حرفه‌ای، بدون محدودیت</h2>' +
          '</div>' +
          '<p>با ارتقا به تابلویار پرو، به گزارش‌های حرفه‌ای، تاریخچه نامحدود و امکانات پیشرفته طراحی تابلو دسترسی پیدا می‌کنید؛ در حالی که همه ابزارهای اصلی برای همیشه رایگان می‌مانند.</p>' +
          '<span class="pro-tag">' + icon(isPro ? 'check' : 'star') + (isPro ? 'اشتراک پرو فعال است' : 'پرداخت امن با Telegram Stars') + '</span>' +
        '</div>' +

        '<div class="section-head"><h2 class="section-title">مقایسه رایگان و پرو</h2></div>' +
        '<div class="compare-card">' +
          '<table class="compare-table">' +
            '<thead><tr><th scope="col">ویژگی</th><th scope="col">رایگان</th><th scope="col" class="col-pro">پرو</th></tr></thead>' +
            '<tbody>' + rowsHtml + '</tbody>' +
          '</table>' +
        '</div>' +
        '<p class="compare-plan-note">موارد «به‌زودی» در نسخه‌های بعدی و پس از فعال شدن پرداخت در دسترس قرار می‌گیرند.</p>' +

        '<div class="section-head"><h2 class="section-title">طرح‌های اشتراک</h2></div>' +
        '<div class="plans">' + PRO_PLANS.map(planCardTemplate).join('') + '</div>' +

        '<p class="payment-note">' + icon('info') + '<span>پرداخت‌ها از طریق Telegram Stars انجام می‌شود و در حال حاضر دکمه‌های خرید پیام «به‌زودی فعال می‌شود» را نشان می‌دهند؛ مبلغی از شما کسر نمی‌شود.</span></p>' +
      '</section>';
  }

  function handlePlanPurchase(planId) {
    var plan = null;
    PRO_PLANS.forEach(function (item) { if (item.id === planId) plan = item; });
    if (!plan) return;

    var payments = CONFIG.payments || {};
    var link = payments.invoiceLinks ? payments.invoiceLinks[planId] : '';

    if (payments.enabled && link && state.isTelegram && tg && typeof tg.openInvoice === 'function') {
      try {
        tg.openInvoice(link, function (status) {
          if (status === 'paid') {
            writeStore(STORAGE_KEYS.pro, { planId: planId, stars: plan.stars, status: 'paid', activatedAt: new Date().toISOString() });
            showToast('اشتراک پرو فعال شد.');
            haptic('success');
            if (state.route && state.route.name === 'pro') renderProPage($('#view'));
          } else if (status === 'failed') {
            showToast('پرداخت انجام نشد. دوباره تلاش کنید.');
            haptic('error');
          }
        });
        return;
      } catch (e) { /* fall back to the coming-soon toast */ }
    }

    showToast('به‌زودی فعال می‌شود');
    haptic('light');
  }

  /* ---------------------------------------------------------------------
   * More and terms pages
   * ------------------------------------------------------------------- */

  function renderMorePage(view) {
    var version = escapeHtml(CONFIG.version || '1.0.0');
    var hasChannel = Boolean(String(CONFIG.channelUrl || '').trim());
    var hasBot = Boolean(String(CONFIG.botUsername || '').replace(/^@/, '').trim());
    view.innerHTML =
      '<section aria-label="بیشتر">' +
        '<div class="page-head">' +
          '<div class="page-head-main">' +
            '<p class="eyebrow">درباره و ارتباط</p>' +
            '<h1 class="page-title">بیشتر</h1>' +
          '</div>' +
        '</div>' +

        '<div class="about-card">' +
          '<div class="about-brand">' +
            '<div class="brand-mark">' + icon('logo') + '</div>' +
            '<div>' +
              '<h2>درباره تابلویار</h2>' +
              '<p>دستیار محاسبات تابلو برق</p>' +
            '</div>' +
          '</div>' +
          '<p class="about-text">تابلویار برای مهندسان برق، طراحان و تابلوسازان ساخته شده است تا محاسبات پرتکرار تابلو برق را سریع، ساده و در دسترس انجام دهند. همه محاسبات روی همین دستگاه اجرا می‌شوند و در این نسخه هیچ اطلاعاتی به سرور ارسال نمی‌شود.</p>' +
        '</div>' +

        '<div class="menu-card">' +
          '<a class="menu-item" href="#/edz">' +
            '<span class="menu-ico">' + icon('doc') + '</span>' +
            '<span class="menu-main"><span class="menu-title">سفارش فایل EDZ ایپلن</span><span class="menu-sub">فروش تکی و گروهی؛ تحویل حدود ۵ ساعته</span></span>' +
            icon('chevron-left', 'chev') +
          '</a>' +
          '<button type="button" class="menu-item" data-action="invite-friends">' +
            '<span class="menu-ico">' + icon('share') + '</span>' +
            '<span class="menu-main"><span class="menu-title">دعوت از دوستان و همکاران</span><span class="menu-sub">ارسال تابلویار به همکاران و گروه‌ها</span></span>' +
            icon('chevron-left', 'chev') +
          '</button>' +
          '<button type="button" class="menu-item" data-action="open-channel">' +
            '<span class="menu-ico">' + icon('send') + '</span>' +
            '<span class="menu-main"><span class="menu-title">کانال تابلویار</span><span class="menu-sub">' + (hasChannel ? 'اطلاعیه‌ها، نکات فنی و نسخه‌های جدید' : 'به‌زودی راه‌اندازی می‌شود') + '</span></span>' +
            icon('chevron-left', 'chev') +
          '</button>' +
          '<button type="button" class="menu-item" data-action="open-feedback">' +
            '<span class="menu-ico">' + icon('chat') + '</span>' +
            '<span class="menu-main"><span class="menu-title">ارسال بازخورد و پیشنهاد</span><span class="menu-sub">' + (hasBot ? 'پیام شما مستقیم برای پشتیبانی تابلویار ارسال می‌شود' : 'پس از ساخت ربات پشتیبانی فعال می‌شود') + '</span></span>' +
            icon('chevron-left', 'chev') +
          '</button>' +
          '<a class="menu-item" href="#/terms">' +
            '<span class="menu-ico">' + icon('doc') + '</span>' +
            '<span class="menu-main"><span class="menu-title">شرایط استفاده و سلب مسئولیت</span><span class="menu-sub">محدوده دقت محاسبات و مسئولیت‌ها</span></span>' +
            icon('chevron-left', 'chev') +
          '</a>' +
        '</div>' +

        '<div class="app-foot">' +
          '<span>تابلویار؛ محاسبات تابلو برق روی دستگاه شما</span>' +
          '<span class="version-chip">نسخه ' + version + '</span>' +
        '</div>' +
      '</section>';
  }

  function termsSection(title, text) {
    return '<section class="terms-section"><h2>' + escapeHtml(title) + '</h2><p>' + escapeHtml(text) + '</p></section>';
  }

  function renderEdzPage(view) {
    view.innerHTML =
      '<div class="calc-page">' +
        '<div class="inner-head">' +
          '<button type="button" class="icon-btn" data-action="go-back" aria-label="بازگشت">' + icon('back') + '</button>' +
          '<div class="inner-head-title">' +
            '<p class="eyebrow">فایل طراحی EPLAN</p>' +
            '<h1>سفارش فایل EDZ</h1>' +
          '</div>' +
        '</div>' +
        '<article class="card terms-card">' +
          termsSection('فایل EDZ محصولات', 'فایل EDZ محصول مورد نیازت را برای استفاده در طراحی EPLAN سفارش بده. تیم تابلویار فایل را از دیتاپرتال EPLAN آماده می‌کند و در ربات برایت می‌فرستد.') +
          termsSection('فروش تکی و گروهی', 'سفارش تکی برای یک محصول است و سفارش گروهی برای چند محصول. در سفارش گروهی هر محصول جدا حساب می‌شود و برای تعداد بیشتر تخفیف در نظر گرفته می‌شود.') +
          termsSection('زمان آماده‌سازی', 'فایل EDZ حدود ۵ ساعت پس از تایید سفارش آماده می‌شود.') +
          termsSection('پرداخت و تحویل', 'پرداخت با ستاره تلگرام یا هماهنگی کارت به کارت با پشتیبانی انجام می‌شود. فایل نهایی توسط ربات برایت ارسال می‌شود.') +
        '</article>' +
        '<div class="section-head"><h2 class="section-title">ثبت سفارش</h2></div>' +
        '<div class="menu-card">' +
          '<button type="button" class="menu-item" data-action="order-edz" data-kind="single">' +
            '<span class="menu-ico">' + icon('doc') + '</span>' +
            '<span class="menu-main"><span class="menu-title">سفارش تکی</span><span class="menu-sub">یک محصول؛ ارسال مشخصات در ربات</span></span>' +
            icon('chevron-left', 'chev') +
          '</button>' +
          '<button type="button" class="menu-item" data-action="order-edz" data-kind="bulk">' +
            '<span class="menu-ico">' + icon('busbar') + '</span>' +
            '<span class="menu-main"><span class="menu-title">سفارش گروهی</span><span class="menu-sub">چند محصول؛ هر محصول جدا حساب می‌شود</span></span>' +
            icon('chevron-left', 'chev') +
          '</button>' +
        '</div>' +
        '<article class="card terms-card" style="margin-top:12px">' +
          termsSection('مراحل سفارش', '۱. نوع سفارش را انتخاب کن و در ربات مشخصات محصول یا فهرست محصولات را بفرست. ۲. قیمت و روش پرداخت را با پشتیبانی هماهنگ کن یا با ستاره تلگرام پرداخت کن. ۳. فایل EDZ تا حدود ۵ ساعت پس از تایید آماده می‌شود. ۴. فایل در ربات برایت ارسال می‌شود.') +
        '</article>' +
        '<p class="terms-foot">اگر محصول یا مدل دقیق را نمی‌دانی، لینک صفحه محصول در دیتاپرتال EPLAN یا کاتالوگ را در ربات بفرست.</p>' +
      '</div>';
  }

  function renderTermsPage(view) {
    var version = escapeHtml(CONFIG.version || '1.0.0');
    view.innerHTML =
      '<div class="calc-page">' +
        '<div class="inner-head">' +
          '<button type="button" class="icon-btn" data-action="go-back" aria-label="بازگشت">' + icon('back') + '</button>' +
          '<div class="inner-head-title">' +
            '<p class="eyebrow">تابلویار</p>' +
            '<h1>شرایط استفاده و سلب مسئولیت</h1>' +
          '</div>' +
        '</div>' +
        '<article class="card terms-card">' +
          termsSection('ماهیت محاسبات', 'محاسبات تابلویار بر پایه روابط مهندسی رایج و مقادیر تقریبی جداول داخلی انجام می‌شوند و برای برآورد سریع و بررسی اولیه طراحی هستند. این نتایج جایگزین طراحی مهندسی، محاسبات رسمی و تأییدیه استاندارد نیستند.') +
          termsSection('مسئولیت کاربر', 'پیش از انتخاب نهایی تجهیزات، کابل، شینه، کلید و سیستم خنک‌کاری، نتایج را با استانداردهای مربوطه (از جمله IEC 61439 و IEC 60364)، جدول‌های سازنده و شرایط واقعی پروژه بررسی کنید. مسئولیت تصمیم‌گیری نهایی بر عهده کاربر است.') +
          termsSection('داده‌ها و حریم خصوصی', 'همه محاسبات روی دستگاه شما اجرا می‌شوند. تاریخچه محاسبات و امتیاز آزمون فقط در حافظه محلی مرورگر یا تلگرام شما ذخیره می‌شود و در این نسخه به سرور ارسال نمی‌شود.') +
          termsSection('آزمون روزانه', 'پرسش‌ها و توضیحات آزمون برای مرور مفاهیم پایه تهیه شده‌اند و ممکن است جایگزین منابع درسی و استانداردهای رسمی نباشند.') +
          termsSection('اشتراک ویژه و پرداخت', 'اشتراک پرو در آینده از طریق Telegram Stars ارائه می‌شود. تا زمان فعال شدن پرداخت، دکمه‌های خرید فقط پیام «به‌زودی فعال می‌شود» را نمایش می‌دهند و هیچ مبلغی از شما کسر نمی‌شود.') +
          termsSection('تغییرات', 'ممکن است قابلیت‌ها، محتوای آزمون و این شرایط در نسخه‌های بعدی به‌روزرسانی شوند.') +
        '</article>' +
        '<p class="terms-foot">آخرین به‌روزرسانی: نسخه ' + version + '</p>' +
      '</div>';
  }

  /* ---------------------------------------------------------------------
   * Event handlers
   * ------------------------------------------------------------------- */

  function handleViewSubmit(event) {
    var form = event.target;
    if (!form || form.id !== 'calc-form') return;
    event.preventDefault();
    runCurrentForm({ scroll: true, fromButton: true });
  }

  function handleViewInput(event) {
    var target = event.target;
    if (!target) return;

    if (target.id === 'calc-search') {
      filterHomeCards(target.value);
      return;
    }

    var form = closestEl(target, '#calc-form');
    if (!form) return;
    var fieldEl = closestEl(target, '.field');
    if (fieldEl) clearFieldError(fieldEl);
    invalidateResultOnEdit();
  }

  function handleViewChange(event) {
    var target = event.target;
    if (!target) return;

    if (target.id === 'calc-search') {
      filterHomeCards(target.value);
      return;
    }

    var form = closestEl(target, '#calc-form');
    if (!form) return;
    autoAdjustVoltage(form, target);
    var fieldEl = closestEl(target, '.field');
    if (fieldEl) clearFieldError(fieldEl);
    invalidateResultOnEdit();
    syncDynamicFields(form);
  }

  function handleViewClick(event) {
    var actionEl = closestEl(event.target, '[data-action]');
    if (!actionEl) return;
    var action = actionEl.getAttribute('data-action');

    switch (action) {
      case 'go-back':
        goBack();
        break;
      case 'clear-search':
        clearSearchAndFocus();
        break;
      case 'share-result':
        shareCurrentResult();
        break;
      case 'save-result':
        saveCurrentResult();
        break;
      case 'reset-calc':
        resetCurrentCalculator();
        break;
      case 'delete-history': {
        var id = actionEl.getAttribute('data-id');
        if (!id) break;
        deleteHistoryEntry(id);
        showToast('از تاریخچه حذف شد.');
        haptic('light');
        refreshHistoryKeepingScroll();
        break;
      }
      case 'delete-all-history': {
        var count = loadHistory().length;
        if (count === 0) break;
        openConfirmModal({
          title: 'حذف همه محاسبات؟',
          message: 'همه ' + faDigits(count) + ' مورد ذخیره‌شده از تاریخچه این دستگاه حذف می‌شود و قابل بازگشت نیست.',
          confirmLabel: 'حذف همه',
          onConfirm: function () {
            clearHistoryList();
            showToast('تاریخچه پاک شد.');
            haptic('success');
            var view = $('#view');
            if (view) renderHistoryPage(view);
            scrollWindowTo(0, false);
          }
        });
        break;
      }
      case 'quiz-answer':
        selectQuizAnswer(Number(actionEl.getAttribute('data-option')));
        break;
      case 'quiz-next':
        advanceQuiz();
        break;
      case 'quiz-retry':
        retryQuiz();
        break;
      case 'share-quiz':
        shareQuizResult();
        break;
      case 'buy-plan':
        handlePlanPurchase(actionEl.getAttribute('data-plan'));
        break;
      case 'open-channel':
        openChannel();
        break;
      case 'open-feedback':
        openFeedback();
        break;
      case 'invite-friends':
        inviteFriends();
        break;
      case 'order-edz':
        startEdzOrder(actionEl.getAttribute('data-kind') || 'single');
        break;
      default:
        break;
    }
  }

  function bindEvents() {
    var view = $('#view');
    if (view) {
      view.addEventListener('submit', handleViewSubmit);
      view.addEventListener('input', handleViewInput);
      view.addEventListener('change', handleViewChange);
      view.addEventListener('click', handleViewClick);
    }

    var nav = $('#bottom-nav');
    if (nav) {
      nav.addEventListener('click', function (event) {
        var link = closestEl(event.target, 'a.nav-item');
        if (!link) return;
        var targetHash = link.getAttribute('href');
        if (targetHash === location.hash) {
          event.preventDefault();
          scrollWindowTo(0, true);
        }
      });
    }

    var modalRoot = $('#modal-root');
    if (modalRoot) modalRoot.addEventListener('click', handleModalClick);

    document.addEventListener('keydown', function (event) {
      if (event.key === 'Escape' || event.key === 'Esc') {
        var root = $('#modal-root');
        if (root && root.firstElementChild) closeModal();
      }
    });

    window.addEventListener('hashchange', handleRoute);

    if (window.matchMedia) {
      try {
        var media = window.matchMedia('(prefers-color-scheme: dark)');
        var onSchemeChange = function () { if (!state.isTelegram) applyTheme(); };
        if (media.addEventListener) media.addEventListener('change', onSchemeChange);
        else if (media.addListener) media.addListener(onSchemeChange);

        var reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
        var onReducedChange = function (ev) { REDUCED_MOTION = Boolean(ev.matches); };
        if (reduced.addEventListener) reduced.addEventListener('change', onReducedChange);
        else if (reduced.addListener) reduced.addListener(onReducedChange);
      } catch (e) { /* ignore */ }
    }
  }

  /* ---------------------------------------------------------------------
   * Boot
   * ------------------------------------------------------------------- */

  function init() {
    initTelegram();
    applyTheme();
    bindEvents();

    if (!location.hash || location.hash === '#' || location.hash === '#/') {
      try { history.replaceState(null, '', '#/home'); } catch (e) { location.hash = '#/home'; }
    }
    handleRoute();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();



