#!/usr/bin/env node
/*
 * Tabloyar Telegram bot — zero-dependency Node.js 18+ (uses built-in fetch).
 *
 * Commands:
 *   /start            Welcome message + inline «باز کردن تابلویار» Web App button
 *   /start feedback   Deep link used by the Mini App: asks the user for feedback
 *   /feedback         Asks for a feedback message and forwards it to ADMIN_CHAT_ID
 *   /cancel           Cancels a pending feedback message
 *   /help             Short help
 *   /invoices         Admin-only: creates Telegram Stars invoice links for the 3 Pro plans
 *
 * Required environment variables:
 *   BOT_TOKEN       token from @BotFather
 *   ADMIN_CHAT_ID   numeric chat id that receives forwarded feedback
 *   WEBAPP_URL      public HTTPS URL of the deployed Tabloyar Mini App
 */
import process from 'node:process';

const BOT_TOKEN = String(process.env.BOT_TOKEN || '').trim();
const ADMIN_CHAT_ID = String(process.env.ADMIN_CHAT_ID || '').trim();
const WEBAPP_URL = String(process.env.WEBAPP_URL || '').trim();
const SET_MENU_BUTTON = String(process.env.SET_MENU_BUTTON || 'true').toLowerCase() !== 'false';
const POLL_TIMEOUT_SECONDS = Number(process.env.POLL_TIMEOUT_SECONDS || 25);
const EDZ_PRICE_STARS = cleanNonNegativeNumber(process.env.EDZ_PRICE_STARS);
const EDZ_PRICE_TOMAN = cleanNonNegativeNumber(process.env.EDZ_PRICE_TOMAN);
const EDZ_TIERS = parseTiers(process.env.EDZ_TIERS || '1:0,5:5,10:10,20:15');
const EDZ_MAX_ITEMS = Math.max(1, Math.floor(cleanNonNegativeNumber(process.env.EDZ_MAX_ITEMS) || 50));
const EDZ_DELIVERY_HOURS = 5;
const API_BASE = `https://api.telegram.org/bot${BOT_TOKEN}`;

const PRO_PLANS = [
  {
    id: 'monthly',
    title: 'تابلویار پرو | اشتراک ماهانه',
    description: 'دسترسی کامل به امکانات حرفه‌ای تابلویار پرو به مدت ۱ ماه',
    label: 'ماهانه',
    stars: 49
  },
  {
    id: 'quarterly',
    title: 'تابلویار پرو | اشتراک سه ماهه',
    description: 'دسترسی کامل به امکانات حرفه‌ای تابلویار پرو به مدت ۳ ماه (پرفروش)',
    label: 'سه ماهه',
    stars: 119
  },
  {
    id: 'yearly',
    title: 'تابلویار پرو | اشتراک سالانه',
    description: 'دسترسی کامل به امکانات حرفه‌ای تابلویار پرو به مدت ۱۲ ماه',
    label: 'سالانه',
    stars: 399
  }
];

const OPEN_APP_KEYBOARD = {
  inline_keyboard: [[
    { text: 'باز کردن تابلویار', web_app: { url: WEBAPP_URL } }
  ]]
};

const awaitingFeedback = new Map(); // chatId -> timestamp
const FEEDBACK_TTL_MS = 30 * 60 * 1000;
const edzSessions = new Map(); // chatId -> { kind, startedAt }
const EDZ_SESSION_TTL_MS = 60 * 60 * 1000;

function validateConfig() {
  const problems = [];
  if (!BOT_TOKEN) problems.push('BOT_TOKEN is missing. Get it from @BotFather.');
  if (!ADMIN_CHAT_ID) problems.push('ADMIN_CHAT_ID is missing. Put your numeric Telegram chat id there.');
  if (!WEBAPP_URL) {
    problems.push('WEBAPP_URL is missing. Use the public HTTPS address of the deployed Mini App.');
  } else if (!/^https:\/\//i.test(WEBAPP_URL)) {
    problems.push('WEBAPP_URL must start with https:// (Telegram Web Apps require HTTPS).');
  }
  if (problems.length) {
    console.error('Tabloyar bot configuration error:\n- ' + problems.join('\n- '));
    process.exit(1);
  }
}

async function api(method, payload = {}) {
  const response = await fetch(`${API_BASE}/${method}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload)
  });
  let data;
  try {
    data = await response.json();
  } catch (error) {
    throw new Error(`${method} returned a non-JSON response (${response.status})`);
  }
  if (!data.ok) {
    throw new Error(`${method} failed: ${data.description || 'unknown Telegram API error'}`);
  }
  return data.result;
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function cleanNonNegativeNumber(value) {
  const n = Number(String(value === undefined || value === null ? '' : value).trim());
  return Number.isFinite(n) && n > 0 ? n : 0;
}

function parseTiers(raw) {
  const tiers = String(raw || '').split(',').map(function (part) {
    const bits = part.split(':').map(function (value) { return Number(String(value).trim()); });
    if (bits.length !== 2 || !Number.isFinite(bits[0]) || !Number.isFinite(bits[1])) return null;
    return {
      min: Math.max(1, Math.floor(bits[0])),
      discount: Math.min(90, Math.max(0, Math.round(bits[1])))
    };
  }).filter(Boolean);
  if (!tiers.length) return [{ min: 1, discount: 0 }];
  tiers.sort(function (a, b) { return a.min - b.min; });
  return tiers;
}

function edzDiscountPercent(count) {
  let percent = 0;
  for (const tier of EDZ_TIERS) {
    if (count >= tier.min) percent = tier.discount;
  }
  return percent;
}

function computeEdzQuote(count) {
  const discountPercent = edzDiscountPercent(count);
  const factor = 1 - (discountPercent / 100);
  return {
    count,
    discountPercent,
    toman: EDZ_PRICE_TOMAN > 0 ? Math.round(EDZ_PRICE_TOMAN * count * factor) : 0,
    stars: EDZ_PRICE_STARS > 0 ? Math.max(1, Math.round(EDZ_PRICE_STARS * count * factor)) : 0
  };
}

function edzQuoteText(quote) {
  const lines = [];
  if (quote.toman > 0) lines.push('مبلغ: ' + quote.toman + ' تومان');
  if (quote.stars > 0) lines.push('مبلغ با ستاره تلگرام: ' + quote.stars + ' ستاره');
  if (quote.discountPercent > 0) lines.push('تخفیف تعداد: ' + quote.discountPercent + '٪');
  if (!lines.length) lines.push('قیمت: پس از بررسی سفارش توسط پشتیبانی اعلام می‌شود.');
  return lines.join('\n');
}

function adminOrderMarker(chatId, orderId) {
  return '#EDZ_ORDER_' + chatId + '_' + orderId;
}

function parseAdminOrderMarker(text) {
  const match = String(text || '').match(/#EDZ_ORDER_(\d+)_([a-z0-9]+)/i);
  if (!match) return null;
  return { chatId: Number(match[1]), orderId: match[2].toLowerCase() };
}

function hasOrderCodeInText(text) {
  return /کد سفارش:\s*[a-z0-9]+/i.test(String(text || ''));
}

function generateOrderId() {
  return Date.now().toString(36).slice(-6) + Math.random().toString(36).slice(2, 4);
}

function truncateText(value, max) {
  const text = String(value === undefined || value === null ? '' : value);
  return text.length > max ? text.slice(0, max - 1) + '…' : text;
}

function displayName(user) {
  if (!user) return 'کاربر ناشناس';
  const full = [user.first_name, user.last_name].filter(Boolean).join(' ').trim();
  return full || (user.username ? '@' + user.username : 'کاربر ناشناس');
}

function userDescription(user, chatId) {
  const lines = [`نام: ${displayName(user)}`];
  if (user && user.username) lines.push(`نام کاربری: @${user.username}`);
  lines.push(`آیدی عددی: ${chatId}`);
  return lines.join('\n');
}

function welcomeText() {
  return [
    'سلام! به تابلویار خوش آمدید.',
    '',
    'تابلویار دستیار محاسبات تابلو برق برای مهندسان و تابلو‌سازان است:',
    '• جریان موتور، سایز کابل و انتخاب کلید اصلی',
    '• ترانسفورماتور، اصلاح ضریب توان، سایز شینه و تهویه تابلو',
    '• آزمون روزانه و تاریخچه محاسبات روی دستگاه شما',
    '• سفارش فایل EDZ ایپلن برای طراحی در EPLAN',
    '',
    'برای شروع روی دکمه «باز کردن تابلویار» بزنید.'
  ].join('\n');
}

function feedbackPromptText() {
  return [
    'لطفاً بازخورد، پیشنهاد یا مشکل خود را در یک پیام همین‌جا بنویسید.',
    'پیام شما مستقیم برای پشتیبانی تابلویار ارسال می‌شود.',
    '',
    'برای انصراف /cancel را ارسال کنید.'
  ].join('\n');
}

async function sendStart(chatId) {
  awaitingFeedback.delete(String(chatId));
  edzSessions.delete(String(chatId));
  await api('sendMessage', {
    chat_id: chatId,
    text: welcomeText(),
    reply_markup: OPEN_APP_KEYBOARD
  });
}

async function askForFeedback(chatId, isDeepLink = false) {
  edzSessions.delete(String(chatId));
  awaitingFeedback.set(String(chatId), Date.now());
  const intro = isDeepLink
    ? 'سلام! برای ارسال بازخورد به تابلویار در جای درستی هستید.\n\n'
    : '';
  await api('sendMessage', {
    chat_id: chatId,
    text: intro + feedbackPromptText(),
    reply_markup: {
      inline_keyboard: [[{ text: 'باز کردن تابلویار', web_app: { url: WEBAPP_URL } }]]
    }
  });
}

async function handleFeedbackMessage(message) {
  const chatId = message.chat.id;
  const key = String(chatId);
  const startedAt = awaitingFeedback.get(key);
  if (!startedAt) return false;
  if (Date.now() - startedAt > FEEDBACK_TTL_MS) {
    awaitingFeedback.delete(key);
    return false;
  }

  const from = message.from || {};
  awaitingFeedback.delete(key);

  await api('sendMessage', {
    chat_id: ADMIN_CHAT_ID,
    text: `بازخورد جدید تابلویار\n${userDescription(from, chatId)}`
  });
  // Forwarding preserves the original message, including photos, files or voice notes.
  await api('forwardMessage', {
    chat_id: ADMIN_CHAT_ID,
    from_chat_id: chatId,
    message_id: message.message_id
  });
  await api('sendMessage', {
    chat_id: chatId,
    text: 'پیام شما با موفقیت برای پشتیبانی تابلویار ارسال شد. ممنون از بازخوردتان!',
    reply_markup: OPEN_APP_KEYBOARD
  });
  return true;
}

async function startEdzOrder(chatId, kind, user) {
  const normalizedKind = kind === 'bulk' ? 'bulk' : 'single';
  awaitingFeedback.delete(String(chatId));
  edzSessions.set(String(chatId), {
    kind: normalizedKind,
    startedAt: Date.now()
  });
  const prompt = normalizedKind === 'bulk'
    ? [
        'سفارش گروهی فایل EDZ',
        '',
        'فهرست محصولات را در یک پیام بفرست؛ هر محصول در یک خط:',
        'برند | مدل | توضیح (اختیاری)',
        '',
        'مثال:',
        'Schneider | ATV320U15N4B | درایو',
        'Siemens | 3RV2011-1JA10 | کلید حرارتی',
        '',
        'حداکثر ' + EDZ_MAX_ITEMS + ' محصول. برای انصراف /cancel را بفرست.'
      ].join('\n')
    : [
        'سفارش تکی فایل EDZ',
        '',
        'مشخصات محصول را در یک پیام بفرست:',
        'برند | مدل دقیق | توضیح یا لینک محصول در دیتاپرتال EPLAN (اختیاری)',
        '',
        'مثال:',
        'Schneider | ATV320U15N4B | درایو',
        '',
        'برای انصراف /cancel را بفرست.'
      ].join('\n');
  await api('sendMessage', { chat_id: chatId, text: prompt });
}

async function handleEdzOrderMessage(message) {
  const chatId = message.chat.id;
  const key = String(chatId);
  const session = edzSessions.get(key);
  if (!session) return false;
  if (Date.now() - session.startedAt > EDZ_SESSION_TTL_MS) {
    edzSessions.delete(key);
    return false;
  }

  const text = String(message.text || '').trim();
  if (!text) {
    await api('sendMessage', { chat_id: chatId, text: 'لطفاً مشخصات محصول را به صورت متن بفرست.' });
    return true;
  }

  const lines = session.kind === 'bulk'
    ? text.split(/\r?\n/).map(function (line) { return line.trim(); }).filter(Boolean)
    : [text];

  if (session.kind === 'bulk' && lines.length < 2) {
    await api('sendMessage', {
      chat_id: chatId,
      text: 'برای سفارش گروهی لطفاً حداقل دو محصول را در دو خط جدا بفرست؛ هر خط یک محصول. برای یک محصول، سفارش تکی را انتخاب کن.'
    });
    return true;
  }

  if (lines.length > EDZ_MAX_ITEMS) {
    await api('sendMessage', {
      chat_id: chatId,
      text: 'تعداد محصولات بیشتر از ' + EDZ_MAX_ITEMS + ' است. لطفاً فهرست را کوتاه‌تر بفرست.'
    });
    return true;
  }

  edzSessions.delete(key);

  const itemsText = truncateText(lines.join('\n'), 2800);
  const count = lines.length;
  const quote = computeEdzQuote(count);
  const orderId = generateOrderId();
  const kindLabel = session.kind === 'bulk' ? 'گروهی' : 'تکی';
  const from = message.from || {};
  const customerName = displayName(from);
  const username = from.username ? '@' + from.username : 'ندارد';

  const adminText = [
    adminOrderMarker(chatId, orderId),
    'سفارش جدید فایل EDZ',
    'کد سفارش: ' + orderId,
    'نوع: ' + kindLabel + ' — تعداد محصولات: ' + count,
    'مشتری: ' + customerName,
    'نام کاربری: ' + username,
    'شناسه مشتری: ' + chatId,
    '',
    'مشخصات سفارش:',
    itemsText,
    '',
    edzQuoteText(quote),
    '',
    'برای پاسخ به مشتری یا ارسال فایل EDZ، روی همین پیام ریپلای کن و متن یا فایل را بفرست.',
    'برای ارسال فاکتور ستاره تلگرام، روی همین پیام ریپلای کن و بنویس: /stars 50 (مبلغ را با عدد خودت عوض کن)'
  ].join('\n');

  await api('sendMessage', {
    chat_id: ADMIN_CHAT_ID,
    text: truncateText(adminText, 4000)
  });

  const keyboard = [];
  if (quote.stars > 0) {
    keyboard.push([{
      text: 'پرداخت با ' + quote.stars + ' ستاره تلگرام',
      callback_data: 'edzpay:' + orderId + ':' + count
    }]);
  }
  keyboard.push([{
    text: 'کارت به کارت / هماهنگی با پشتیبانی',
    callback_data: 'edzcard:' + orderId
  }]);

  const customerText = [
    'سفارش فایل EDZ ثبت شد.',
    'کد سفارش: ' + orderId,
    'نوع: ' + kindLabel + ' — تعداد محصولات: ' + count,
    '',
    'مشخصات ارسال‌شده:',
    itemsText,
    '',
    edzQuoteText(quote),
    '',
    'زمان آماده‌سازی: حدود ' + EDZ_DELIVERY_HOURS + ' ساعت پس از تایید سفارش.',
    'روش پرداخت را انتخاب کن یا منتظر پیام پشتیبانی بمان.',
    'برای پیگیری یا ارسال فیش، روی همین پیام ریپلای کن.'
  ].join('\n');

  await api('sendMessage', {
    chat_id: chatId,
    text: truncateText(customerText, 4000),
    reply_markup: { inline_keyboard: keyboard }
  });
  return true;
}

async function handleCallbackQuery(query) {
  const data = String(query.data || '');
  const from = query.from || {};
  try {
    if (data === 'edznew:single' || data === 'edznew:bulk') {
      await api('answerCallbackQuery', { callback_query_id: query.id });
      await startEdzOrder(from.id, data.endsWith('bulk') ? 'bulk' : 'single', from);
      return;
    }

    if (data.startsWith('edzcard:')) {
      await api('answerCallbackQuery', { callback_query_id: query.id, text: 'درخواست هماهنگی پرداخت ثبت شد.' });
      const orderId = data.slice('edzcard:'.length).trim();
      const chatId = from.id;
      if (!chatId || !orderId) return;
      await api('sendMessage', {
        chat_id: chatId,
        text: 'درخواست پرداخت کارت به کارت ثبت شد. پشتیبانی شماره کارت را برایت می‌فرستد. برای پیگیری روی همین پیام ریپلای کن.\n\nکد سفارش: ' + orderId,
        reply_markup: OPEN_APP_KEYBOARD
      });
      await api('sendMessage', {
        chat_id: ADMIN_CHAT_ID,
        text: [
          adminOrderMarker(chatId, orderId),
          'درخواست پرداخت کارت به کارت',
          'کد سفارش: ' + orderId,
          'مشتری: ' + displayName(from),
          'شناسه مشتری: ' + chatId,
          '',
          'برای ارسال شماره کارت، متن یا فایل EDZ روی همین پیام ریپلای کن.'
        ].join('\n')
      });
      return;
    }

    if (data.startsWith('edzpay:')) {
      const parts = data.split(':');
      const orderId = parts[1] || '';
      const count = Math.max(1, Number(parts[2] || 1));
      const chatId = from.id;
      if (!chatId || !orderId) {
        await api('answerCallbackQuery', { callback_query_id: query.id });
        return;
      }
      const quote = computeEdzQuote(count);
      if (quote.stars <= 0) {
        await api('answerCallbackQuery', { callback_query_id: query.id, text: 'قیمت ستاره‌ای هنوز تعیین نشده است.' });
        return;
      }
      await api('answerCallbackQuery', { callback_query_id: query.id });
      await api('sendInvoice', {
        chat_id: chatId,
        title: 'فایل EDZ ایپلن — سفارش ' + (count > 1 ? 'گروهی' : 'تکی'),
        description: 'سفارش ' + count + ' محصول؛ آماده‌سازی حدود ' + EDZ_DELIVERY_HOURS + ' ساعت پس از پرداخت.',
        payload: 'edz:' + orderId + ':' + chatId + ':' + count,
        provider_token: '',
        currency: 'XTR',
        prices: [{ label: 'سفارش ' + count + ' محصول', amount: quote.stars }]
      });
      return;
    }

    await api('answerCallbackQuery', { callback_query_id: query.id });
  } catch (error) {
    console.error('Callback handling failed:', error.message);
    try { await api('answerCallbackQuery', { callback_query_id: query.id }); } catch (e) { /* ignore */ }
  }
}

async function handleAdminEdzReply(message) {
  if (!message.reply_to_message) return false;
  const repliedText = message.reply_to_message.text || message.reply_to_message.caption || '';
  const marker = parseAdminOrderMarker(repliedText);
  if (!marker) return false;

  const customerChatId = marker.chatId;
  const orderId = marker.orderId;
  const footer = '\n\nپشتیبانی تابلویار • کد سفارش: ' + orderId;
  let sent = false;

  if (typeof message.text === 'string' && /^\/(stars|invoice)\b/i.test(message.text.trim())) {
    const parts = message.text.trim().split(/\s+/);
    const stars = Math.floor(Number(parts[1] || 0));
    if (!Number.isFinite(stars) || stars < 1) {
      await api('sendMessage', { chat_id: ADMIN_CHAT_ID, text: 'مقدار ستاره را درست بنویس؛ مثال: /stars 50' });
      return true;
    }
    await api('sendInvoice', {
      chat_id: customerChatId,
      title: 'فایل EDZ ایپلن',
      description: 'سفارش فایل EDZ؛ کد سفارش: ' + orderId,
      payload: 'edz:' + orderId + ':' + customerChatId + ':1',
      provider_token: '',
      currency: 'XTR',
      prices: [{ label: 'سفارش فایل EDZ', amount: stars }]
    });
    await api('sendMessage', {
      chat_id: ADMIN_CHAT_ID,
      text: 'فاکتور ' + stars + ' ستاره‌ای برای مشتری ارسال شد. (کد سفارش: ' + orderId + ')'
    });
    return true;
  }

  if (message.document) {
    const caption = truncateText((message.caption || 'فایل EDZ سفارش شما آماده شد.') + footer, 1000);
    await api('sendDocument', { chat_id: customerChatId, document: message.document.file_id, caption });
    sent = true;
  } else if (message.photo && message.photo.length) {
    const largest = message.photo[message.photo.length - 1];
    const caption = truncateText((message.caption || 'پیام پشتیبانی تابلویار') + footer, 1000);
    await api('sendPhoto', { chat_id: customerChatId, photo: largest.file_id, caption });
    sent = true;
  } else if (message.video) {
    const caption = truncateText((message.caption || 'پیام پشتیبانی تابلویار') + footer, 1000);
    await api('sendVideo', { chat_id: customerChatId, video: message.video.file_id, caption });
    sent = true;
  } else if (typeof message.text === 'string' && message.text.trim()) {
    await api('sendMessage', { chat_id: customerChatId, text: message.text.trim() + footer });
    sent = true;
  } else {
    await api('copyMessage', { chat_id: customerChatId, from_chat_id: message.chat.id, message_id: message.message_id });
    await api('sendMessage', { chat_id: customerChatId, text: 'پیام پشتیبانی تابلویار' + footer });
    sent = true;
  }

  if (sent) {
    await api('sendMessage', {
      chat_id: ADMIN_CHAT_ID,
      text: 'برای مشتری ارسال شد. (کد سفارش: ' + orderId + ')'
    });
  }
  return sent;
}

async function handleCustomerEdzReply(message) {
  if (!message.reply_to_message) return false;
  const repliedText = message.reply_to_message.text || message.reply_to_message.caption || '';
  if (!hasOrderCodeInText(repliedText)) return false;
  const match = repliedText.match(/کد سفارش:\s*([a-z0-9]+)/i);
  if (!match) return false;

  const orderId = match[1].toLowerCase();
  const chatId = message.chat.id;
  const header = [
    adminOrderMarker(chatId, orderId),
    'پیام جدید مشتری برای سفارش EDZ',
    'کد سفارش: ' + orderId,
    'مشتری: ' + displayName(message.from),
    'شناسه مشتری: ' + chatId,
    'برای پاسخ یا ارسال فایل روی همین پیام ریپلای کن.'
  ].join('\n');

  if (message.document) {
    const caption = truncateText(header + '\n\n' + (message.caption || ''), 1000);
    await api('sendDocument', { chat_id: ADMIN_CHAT_ID, document: message.document.file_id, caption });
  } else if (message.photo && message.photo.length) {
    const largest = message.photo[message.photo.length - 1];
    const caption = truncateText(header + '\n\n' + (message.caption || ''), 1000);
    await api('sendPhoto', { chat_id: ADMIN_CHAT_ID, photo: largest.file_id, caption });
  } else if (message.video) {
    const caption = truncateText(header + '\n\n' + (message.caption || ''), 1000);
    await api('sendVideo', { chat_id: ADMIN_CHAT_ID, video: message.video.file_id, caption });
  } else if (typeof message.text === 'string' && message.text.trim()) {
    await api('sendMessage', {
      chat_id: ADMIN_CHAT_ID,
      text: truncateText(header + '\n\n' + message.text.trim(), 4000)
    });
  } else {
    await api('sendMessage', { chat_id: ADMIN_CHAT_ID, text: header });
    await api('copyMessage', { chat_id: ADMIN_CHAT_ID, from_chat_id: chatId, message_id: message.message_id });
  }

  await api('sendMessage', {
    chat_id: chatId,
    text: 'پیام شما برای پشتیبانی ارسال شد. پاسخ یا فایل EDZ همین‌جا برایت فرستاده می‌شود.'
  });
  return true;
}

async function createInvoiceLinks() {
  const links = [];
  for (const plan of PRO_PLANS) {
    const url = await api('createInvoiceLink', {
      title: plan.title,
      description: plan.description,
      payload: `tabloyar_pro_${plan.id}`,
      currency: 'XTR',
      prices: [{ label: plan.label, amount: plan.stars }]
    });
    links.push({ id: plan.id, stars: plan.stars, url });
  }
  return links;
}

async function handleInvoicesCommand(chatId) {
  if (String(chatId) !== ADMIN_CHAT_ID) {
    await api('sendMessage', { chat_id: chatId, text: 'این دستور فقط برای مدیر ربات است.' });
    return;
  }
  await api('sendMessage', { chat_id: chatId, text: 'در حال ساخت لینک‌های پرداخت Telegram Stars...' });
  const links = await createInvoiceLinks();
  const lines = [
    'لینک‌های فاکتور Telegram Stars ساخته شد:',
    '',
    ...links.map((link) => `${link.id} (${link.stars} Stars):\n${link.url}`),
    '',
    'این لینک‌ها را در index.html داخل TABLOYAR_CONFIG.payments.invoiceLinks قرار دهید و payments.enabled را true کنید.'
  ];
  await api('sendMessage', { chat_id: chatId, text: lines.join('\n') });
}

async function handleCommand(message, command, payload) {
  const chatId = message.chat.id;

  switch (command) {
    case '/start':
      if (payload === 'feedback') {
        await askForFeedback(chatId, true);
      } else if (payload === 'edz_single') {
        await startEdzOrder(chatId, 'single', message.from);
      } else if (payload === 'edz_bulk') {
        await startEdzOrder(chatId, 'bulk', message.from);
      } else {
        await sendStart(chatId);
      }
      break;
    case '/edz':
      await api('sendMessage', {
        chat_id: chatId,
        text: 'سفارش فایل EDZ ایپلن:\nنوع سفارش را انتخاب کن:',
        reply_markup: {
          inline_keyboard: [
            [{ text: 'سفارش تکی', callback_data: 'edznew:single' }],
            [{ text: 'سفارش گروهی', callback_data: 'edznew:bulk' }]
          ]
        }
      });
      break;
    case '/feedback':
      await askForFeedback(chatId);
      break;
    case '/cancel':
      awaitingFeedback.delete(String(chatId));
      edzSessions.delete(String(chatId));
      await api('sendMessage', {
        chat_id: chatId,
        text: 'درخواست جاری لغو شد. هر وقت خواستی دوباره /start یا /feedback را بفرست.',
        reply_markup: OPEN_APP_KEYBOARD
      });
      break;
    case '/help':
      await api('sendMessage', {
        chat_id: chatId,
        text: [
          'راهنمای تابلویار:',
          '/start — شروع و باز کردن مینی‌اپ',
          '/edz — سفارش فایل EDZ ایپلن',
          '/feedback — ارسال بازخورد به پشتیبانی',
          '/cancel — لغو درخواست جاری',
          '',
          'همه محاسبات مینی‌اپ روی دستگاه شما انجام می‌شود.'
        ].join('\n'),
        reply_markup: OPEN_APP_KEYBOARD
      });
      break;
    case '/invoices':
      await handleInvoicesCommand(chatId);
      break;
    default:
      // Unknown commands are answered briefly instead of being treated as feedback.
      await api('sendMessage', {
        chat_id: chatId,
        text: 'دستور شناخته نشد. برای شروع /start و برای ارسال بازخورد /feedback را بفرستید.'
      });
  }
}

async function handleMessage(message) {
  if (!message || !message.chat) return;
  const chatId = message.chat.id;
  const chatType = message.chat.type;

  if (message.successful_payment) {
    const payment = message.successful_payment;
    const invoicePayload = String(payment.invoice_payload || '');
    if (invoicePayload.startsWith('edz:')) {
      const parts = invoicePayload.split(':');
      const orderId = parts[1] || '-';
      const count = Math.max(1, Number(parts[3] || 1));
      const adminNote = [
        adminOrderMarker(chatId, orderId),
        'پرداخت ستاره‌ای سفارش EDZ انجام شد',
        'کد سفارش: ' + orderId,
        'مشتری: ' + displayName(message.from),
        'شناسه مشتری: ' + chatId,
        'تعداد محصولات: ' + count,
        'مبلغ: ' + payment.total_amount + ' ' + payment.currency,
        'شناسه تراکنش: ' + (payment.telegram_payment_charge_id || '-'),
        '',
        'برای ارسال فایل EDZ، روی همین پیام ریپلای کن و فایل را بفرست.'
      ].join('\n');
      try { await api('sendMessage', { chat_id: ADMIN_CHAT_ID, text: adminNote }); } catch (error) { console.error(error.message); }
      try {
        await api('sendMessage', {
          chat_id: chatId,
          text: 'پرداخت شما تایید شد. فایل EDZ تا حدود ' + EDZ_DELIVERY_HOURS + ' ساعت دیگر آماده و همین‌جا ارسال می‌شود.\n\nکد سفارش: ' + orderId,
          reply_markup: OPEN_APP_KEYBOARD
        });
      } catch (error) { console.error(error.message); }
      return;
    }

    const note = [
      'پرداخت جدید تابلویار',
      'از: ' + displayName(message.from) + ' (' + chatId + ')',
      'مبلغ: ' + payment.total_amount + ' ' + payment.currency,
      'شناسه فاکتور: ' + (payment.invoice_payload || '-'),
      'شناسه تراکنش: ' + (payment.telegram_payment_charge_id || '-')
    ].join('\n');
    try { await api('sendMessage', { chat_id: ADMIN_CHAT_ID, text: note }); } catch (error) { console.error(error.message); }
    try {
      await api('sendMessage', {
        chat_id: chatId,
        text: 'پرداخت شما دریافت شد. از خرید تابلویار پرو سپاسگزاریم!',
        reply_markup: OPEN_APP_KEYBOARD
      });
    } catch (error) { console.error(error.message); }
    return;
  }

  if (chatType !== 'private') return;

  const key = String(chatId);
  const text = typeof message.text === 'string' ? message.text.trim() : '';

  if (key === ADMIN_CHAT_ID) {
    try {
      if (await handleAdminEdzReply(message)) return;
    } catch (error) {
      console.error('Admin EDZ reply failed:', error.message);
      await api('sendMessage', { chat_id: ADMIN_CHAT_ID, text: 'ارسال پاسخ به مشتری ناموفق بود: ' + error.message }).catch(() => {});
      return;
    }
  }

  if (text.startsWith('/')) {
    const command = text.split(/\s+/)[0].split('@')[0].toLowerCase();
    const payload = text.split(/\s+/).slice(1).join(' ').trim();
    try {
      await handleCommand(message, command, payload);
    } catch (error) {
      console.error('Command ' + command + ' failed:', error.message);
      await api('sendMessage', { chat_id: chatId, text: 'خطایی رخ داد. لطفاً کمی بعد دوباره تلاش کنید.' }).catch(() => {});
    }
    return;
  }

  if (edzSessions.has(key)) {
    try {
      if (await handleEdzOrderMessage(message)) return;
    } catch (error) {
      console.error('EDZ order handling failed:', error.message);
      edzSessions.delete(key);
      await api('sendMessage', { chat_id: chatId, text: 'ثبت سفارش ناموفق بود. لطفاً دوباره تلاش کن یا با /start شروع کن.' }).catch(() => {});
      return;
    }
  }

  if (key !== ADMIN_CHAT_ID) {
    try {
      if (await handleCustomerEdzReply(message)) return;
    } catch (error) {
      console.error('Customer EDZ reply failed:', error.message);
      await api('sendMessage', { chat_id: chatId, text: 'ارسال پیام به پشتیبانی ناموفق بود. لطفاً دوباره تلاش کن.' }).catch(() => {});
      return;
    }
  }

  try {
    const forwarded = await handleFeedbackMessage(message);
    if (!forwarded) {
      // A normal private message outside feedback mode gets a short guide.
      await api('sendMessage', {
        chat_id: chatId,
        text: 'برای شروع تابلویار را باز کنید یا با /feedback بازخورد خود را بفرستید.',
        reply_markup: OPEN_APP_KEYBOARD
      });
    }
  } catch (error) {
    console.error('Feedback handling failed:', error.message);
    awaitingFeedback.delete(String(chatId));
    await api('sendMessage', {
      chat_id: chatId,
      text: 'ارسال بازخورد ناموفق بود. لطفاً دوباره تلاش کنید یا کمی بعد پیام بفرستید.'
    }).catch(() => {});
  }
}

async function handlePreCheckoutQuery(query) {
  try {
    await api('answerPreCheckoutQuery', {
      pre_checkout_query_id: query.id,
      ok: true
    });
  } catch (error) {
    console.error('answerPreCheckoutQuery failed:', error.message);
  }
}

async function configureBot() {
  try {
    const me = await api('getMe');
    console.log(`Tabloyar bot running as @${me.username}`);
  } catch (error) {
    console.error('getMe failed:', error.message);
  }

  try {
    await api('setMyCommands', {
      commands: [
        { command: 'start', description: 'شروع و باز کردن تابلویار' },
        { command: 'edz', description: 'سفارش فایل EDZ ایپلن' },
        { command: 'feedback', description: 'ارسال بازخورد و پیشنهاد' },
        { command: 'help', description: 'راهنما' }
      ]
    });
  } catch (error) {
    console.error('setMyCommands failed:', error.message);
  }

  if (SET_MENU_BUTTON) {
    try {
      await api('setChatMenuButton', {
        menu_button: {
          type: 'web_app',
          text: 'تابلویار',
          web_app: { url: WEBAPP_URL }
        }
      });
      console.log('Chat menu button set to the Tabloyar Web App.');
    } catch (error) {
      console.error('setChatMenuButton failed (check WEBAPP_URL):', error.message);
    }
  }
}

let running = true;
process.on('SIGINT', () => { running = false; });
process.on('SIGTERM', () => { running = false; });

async function main() {
  validateConfig();
  await configureBot();

  let offset = 0;
  console.log('Polling for Telegram updates...');
  while (running) {
    let updates;
    try {
      updates = await api('getUpdates', {
        offset,
        timeout: POLL_TIMEOUT_SECONDS,
        allowed_updates: ['message', 'pre_checkout_query', 'callback_query']
      });
    } catch (error) {
      console.error('getUpdates failed:', error.message);
      await sleep(2500);
      continue;
    }

    for (const update of updates) {
      offset = update.update_id + 1;
      try {
        if (update.message) await handleMessage(update.message);
        else if (update.pre_checkout_query) await handlePreCheckoutQuery(update.pre_checkout_query);
        else if (update.callback_query) await handleCallbackQuery(update.callback_query);
      } catch (error) {
        console.error('Update handling failed:', error.message);
      }
    }
  }
  console.log('Tabloyar bot stopped.');
}

main().catch((error) => {
  console.error('Fatal bot error:', error.message);
  process.exit(1);
});
