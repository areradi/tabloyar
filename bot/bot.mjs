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
  await api('sendMessage', {
    chat_id: chatId,
    text: welcomeText(),
    reply_markup: OPEN_APP_KEYBOARD
  });
}

async function askForFeedback(chatId, isDeepLink = false) {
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
      } else {
        await sendStart(chatId);
      }
      break;
    case '/feedback':
      await askForFeedback(chatId);
      break;
    case '/cancel':
      awaitingFeedback.delete(String(chatId));
      await api('sendMessage', {
        chat_id: chatId,
        text: 'ارسال بازخورد لغو شد. هر وقت خواستید دوباره /feedback را بفرستید.',
        reply_markup: OPEN_APP_KEYBOARD
      });
      break;
    case '/help':
      await api('sendMessage', {
        chat_id: chatId,
        text: [
          'راهنمای تابلویار:',
          '/start — شروع و باز کردن مینی‌اپ',
          '/feedback — ارسال بازخورد به پشتیبانی',
          '/cancel — لغو ارسال بازخورد',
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
    const note = [
      'پرداخت جدید تابلویار',
      `از: ${displayName(message.from)} (${chatId})`,
      `مبلغ: ${payment.total_amount} ${payment.currency}`,
      `شناسه فاکتور: ${payment.invoice_payload || '-'}`,
      `شناسه تراکنش: ${payment.telegram_payment_charge_id || '-'}`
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

  const text = typeof message.text === 'string' ? message.text.trim() : '';

  if (text.startsWith('/')) {
    const command = text.split(/\s+/)[0].split('@')[0].toLowerCase();
    const payload = text.split(/\s+/).slice(1).join(' ').trim();
    try {
      await handleCommand(message, command, payload);
    } catch (error) {
      console.error(`Command ${command} failed:`, error.message);
      await api('sendMessage', { chat_id: chatId, text: 'خطایی رخ داد. لطفاً کمی بعد دوباره تلاش کنید.' }).catch(() => {});
    }
    return;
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
        allowed_updates: ['message', 'pre_checkout_query']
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
