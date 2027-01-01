# تابلویار — Tabloyar

A Persian (RTL) Telegram Mini App for electrical panel designers and panel builders. It bundles eight quick engineering calculators, a daily five-question quiz, a local calculation history, and a Pro subscription page. Everything runs client-side; no backend, login, or AI service is needed for the Mini App itself.

This folder is fully self-contained and lives next to the existing Shadowing Lab project, so it can be deployed on its own as a static site.

## Live deployment

- Mini App (GitHub Pages, HTTPS): https://areradi.github.io/tabloyar/
- Telegram Mini App link: https://t.me/Tabloyavarbot/Tabloyavar
- Source repository (public, so free GitHub Pages can serve it): https://github.com/areradi/tabloyar
- appUrl in index.html is set to the Telegram Mini App link, so shared results point at the bot's Mini App. The bot's Web App button and BotFather still need the direct HTTPS GitHub Pages URL.
- botUsername is set to Tabloyavarbot (the owner's bot) and channelUrl is set to the owner's channel (https://t.me/TabloyarApp). Feedback opens the bot chat and needs the bot process below to be running for forwarding to work.

## Folder layout

```text
tabloyar/
  index.html        Single-page shell, Telegram Web App script, icon sprite, config block
  style.css         RTL mobile-first design, Telegram theme variables with fallbacks
  calculators.js    Pure calculation engine (no DOM, no storage) + ampacity table
  quiz-data.js      Question bank (37 questions, 7 categories) and seeded daily quiz builder
  app.js            UI controller: routing, forms, history, quiz, Pro, Telegram integration
  bot/
    bot.mjs         Zero-dependency Node.js 18+ Telegram bot (/start, /feedback, /invoices)
    package.json    Start script (`npm start`)
    .env.example    Required environment variables
  .github/
    workflows/
      bot.yml       Optional free GitHub Actions runner for the bot
  README.md
```

## Run locally

No build step is required. Open `index.html` directly, or serve the folder:

```bash
cd tabloyar
python3 -m http.server 8080
# http://localhost:8080
```

Outside Telegram the app still works: sharing falls back to the Web Share API or clipboard, and the inline «محاسبه کن» button is shown. Inside Telegram, the native MainButton is used for «محاسبه کن» and the native BackButton returns from inner pages (calculator and terms).

## App configuration

Edit `window.TABLOYAR_CONFIG` near the bottom of `index.html`:

```js
window.TABLOYAR_CONFIG = {
  appUrl: "https://t.me/Tabloyavarbot/Tabloyavar",
  botUsername: "Tabloyavarbot",       // your bot's username, without @
  channelUrl: "https://t.me/TabloyarApp", // the owner's channel
  version: "1.0.0",
  payments: {
    enabled: false,                   // set true after adding Stars invoice links
    invoiceLinks: { monthly: "", quarterly: "", yearly: "" }
  }
};
```

channelUrl is set to the owner's channel, so the More tab opens it; leave it empty until you have your own channel to avoid opening an unrelated Telegram account. botUsername holds your bot's username without @, and the feedback button opens that bot's chat. appUrl is the link included in shared results; it is set to the Telegram Mini App link (https://t.me/Tabloyavarbot/Tabloyavar), while the bot's Web App button and BotFather registration use the direct HTTPS GitHub Pages address.

## Pages

- **خانه**: title, live calculator search (Persian text normalisation and English keywords), eight calculator cards, «آخرین محاسبات من» (last five saved results), «آزمون امروز» card, and an internal ad banner placeholder.
- **Calculator template**: description, labelled inputs with units and defaults, validation errors, big «محاسبه کن» button, result card with a large primary value, label/value rows, warnings and notes, then «اشتراک‌گذاری نتیجه», «ذخیره در تاریخچه» and «محاسبه دوباره». The disclaimer «نتیجه تقریبی است؛ طراحی نهایی را با استاندارد و جدول سازنده بررسی کنید.» is always shown.
- **تاریخچه**: saved calculations with type, date and summary; tap to reopen the result; delete one or delete all with a confirmation dialog.
- **آزمون**: five multiple-choice questions selected deterministically for the local day from five different categories; instant correct/incorrect feedback with the correct answer and a one-line explanation; end screen with score, best score, day streak and share.
- **اشتراک**: Free vs Pro comparison table and three Telegram Stars plans: monthly 49 Stars, 3-month 119 Stars («پرفروش»), yearly 399 Stars. Payment buttons currently show the toast «به‌زودی فعال می‌شود»; the Stars flow is wired and can be switched on (see below).
- **بیشتر**: about, invite friends, channel link, EDZ file orders, feedback button opening the bot chat, terms/disclaimer page, version.
- **سفارش فایل EDZ**: explains the single/bulk EPLAN EDZ file service (5-hour preparation, per-product pricing with quantity discounts, Stars or support/card-to-card payment) and starts a Telegram bot order with the «سفارش تکی» or «سفارش گروهی» button.

Bottom navigation appears on the five main tabs: خانه، تاریخچه، آزمون، اشتراک، بیشتر. Inner pages hide it and show a back button as well as Telegram's BackButton.

## Calculators and formulas

All calculations live in `calculators.js` and are called through `TabloyarCalc.calculate(name, rawInputs)`; the UI never calculates engineering results. Inputs are validated in the engine: empty, zero, negative, non-numeric, out-of-range fractions and invalid options return short Persian field errors and no result.

| Calculator | Key inputs | Outputs and formulas |
| --- | --- | --- |
| جریان موتور (`motorCurrent`) | kW, voltage, 3/1 phases, cosφ, η, start method | `I = P×1000/(√3×V×cosφ×η)` for 3-phase and `I = P×1000/(V×cosφ×η)` for 1-phase. Starting current: direct 5–7×In, star-delta ≈1.7–2.3×In, soft starter 2–4×In. Thermal overload relay 1.0–1.25×In. Motor protection breaker range = next standard MPCB ratings at 1.25×In and 1.5×In. Cable size reuses the cable logic with fixed assumptions (copper, 20 m, 3% drop, in air). |
| سایز کابل (`cableSize`) | current, one-way length, Cu/Al, 3/1 phases, voltage, max drop %, installation method | Resistivity Cu `0.0175`, Al `0.028 Ω·mm²/m`. As specified: 3-phase `ΔV = √3×I×L×ρ/A` with `L = 2×one-way length`; 1-phase `ΔV = 2×I×L×ρ/A`. Required area by voltage drop → next standard size. Thermal check uses the built-in approximate PVC copper in-air ampacity table (2 and 3 loaded conductors; Al factor 0.78) and warns/upsizes if ampacity requires a bigger size. Cable sizes: 1.5, 2.5, 4, 6, 10, 16, 25, 35, 50, 70, 95, 120, 150, 185, 240 mm². Installation method adds a temperature/installation correction note. |
| تبدیل توان و جریان (`powerCurrentConvert`) | mode: kW / kVA / Amps, value, voltage, cosφ, phases | `S = P/cosφ`, `Q = √(S²−P²)`, `I3 = P×1000/(√3×V×cosφ)`, `I1 = P×1000/(V×cosφ)`. The card shows kW, kVA, kvar, 3-phase current and 1-phase current equivalents. |
| ترانسفورماتور (`transformer`) | kVA, primary V, secondary V | `I = S×1000/(√3×V)` for both sides; next standard main breaker above secondary current; approximate copper busbar hint using the 1.2 A/mm² busbar logic. |
| اصلاح ضریب توان (`powerFactorCorrection`) | active kW, current cosφ, target cosφ (default 0.95), voltage | `Q1 = P·tan(acos(cosφ1))`, `Q2 = P·tan(acos(cosφ2))`, `Qc = Q1−Q2`. If target ≤ current, shows «بار شما از قبل اصلاح شده است». Closest combination from standard steps 2.5, 5, 10, 15, 20, 25, 30 kvar; capacitor current `I = Qc×1000/(√3×V)` for a 3-phase bank. |
| سایز شینه (`busbarSize`) | current, Cu/Al | Current density Cu 1.2 A/mm², Al 0.8 A/mm²; required area; next flat bar from `(20,3) (25,3) (30,5) (40,5) (50,5) (50,10) (60,10) (80,10) (100,10)` mm; number of parallel bars when needed. Includes temperature and ventilation note. |
| تهویه تابلو (`panelVentilation`) | losses W, ambient °C, max internal °C, H×W×D cm | Effective surface `A = 1.8×H×(W+D) + 1.4×W×D` (metres); estimated internal temperature without fan using 5.5 W/m²K; required airflow `Q = P×3600/(1.2×1005×ΔT)` m³/h; suggested fan size range and a panel air conditioner recommendation for high losses/flow. |
| انتخاب کلید اصلی (`mainBreaker`) | panel current A or load kW, voltage, phases, optional cosφ for kW mode, optional short-circuit kA | kW → A conversion; next MCCB rating from 16, 20, 25, 32, 40, 50, 63, 80, 100, 125, 160, 200, 250, 320, 400, 500, 630; MCB for ≤63 A or NH fuse rating above that; incoming cable reuses the cable logic (copper, 20 m, 3% drop, in air); short-circuit level is informational only. |

Number formatting: currents and powers use one decimal; cable sizes are always the next standard size. All results are approximate engineering estimates and the relevant manufacturer tables and standards must be checked.

## Data storage

- `tabloyar.history.v1` — saved calculations (up to 100; the last five appear on Home).
- `tabloyar.quiz.v1` — best score, streak, last completed date and today's result.
- `tabloyar.pro.v1` — local Pro status after a successful Stars payment (when enabled).

Storage is browser/Telegram local only. Nothing is sent to a server by the Mini App.

## Design notes

- `lang="fa" dir="rtl"`, Vazirmatn from jsDelivr with Tahoma/system fallbacks, max width 480 px centred.
- Colours come from `Telegram.WebApp.themeParams` (`bg_color`, `secondary_bg_color`, `text_color`, `hint_color`, `button_color`, `button_text_color`, `destructive_text_color`) with light/dark fallbacks; `themeChanged` is handled live.
- All icons are inline SVG symbols; no emoji are used in the UI.
- Interactive controls are at least 48 px tall, the layout avoids horizontal scrolling, and focus states, labels, live regions and reduced-motion support are included.
- Telegram integration: `ready()`, `expand()`, `BackButton`, `MainButton` (the calculator's «محاسبه کن» in Telegram), `themeParams`, `openTelegramLink` for sharing and opening t.me links, `openInvoice` when Stars payments are enabled, `HapticFeedback` when available.
- Sharing uses `https://t.me/share/url?url=...&text=...` with the prefilled Persian result and the app URL. In a normal browser it falls back to `navigator.share` or copying the text.

## Deploy as a Telegram Mini App

### 1. Create the bot with BotFather

1. Open [@BotFather](https://t.me/BotFather) in Telegram and send `/newbot`.
2. Choose a display name (for example `تابلویار`) and a username ending in `bot` (for example `YOUR_BOT_USERNAME`). Save the token; do not commit it. Usernames already used by other people on Telegram are not yours to use.
3. Optional: `/setdescription` and `/setuserpic` to brand the bot.
4. Put the bot username (without `@`) in `TABLOYAR_CONFIG.botUsername` in `index.html`.

### 2. Deploy the static Mini App (HTTPS is required)

Pick one of these:

**Netlify (fastest, no CLI):**
1. Go to [app.netlify.com/drop](https://app.netlify.com/drop).
2. Drag the `tabloyar` folder onto the page (only the static files are needed; the `bot` subfolder is ignored).
3. Copy the HTTPS URL Netlify gives you. Later you can add a custom domain or rename the site.

**Vercel:**
1. Import the repository in Vercel and set **Root Directory** to `tabloyar`.
2. Framework preset: **Other**; leave build command empty and output directory as the root.
3. Deploy and copy the production HTTPS URL.

**GitHub Pages:**
1. Put the contents of `tabloyar/` (not the `bot/` folder) at the root of a `gh-pages` branch, or in a `docs/` folder if you prefer.
2. In repository **Settings → Pages**, choose the branch/folder and save.
3. Use the published `https://<user>.github.io/<repo>/` URL. Because the app uses hash routes, no SPA rewrite rules are needed.

After deployment, set `TABLOYAR_CONFIG.appUrl` to the public link you want included in shared results (for example the deployed HTTPS URL or the Telegram Mini App link) and redeploy/update the files. This makes «اشتراک‌گذاری نتیجه» always include the chosen link.

### 3. Register the Mini App with BotFather

1. Send `/newapp` to @BotFather (or `/myapps` → **Create new app**).
2. Select your bot.
3. Enter the title `تابلویار` and a short description.
4. Upload a 640×360 cover image if asked.
5. Send the full HTTPS URL of the deployed app (for example `https://areradi.github.io/tabloyar/`), not the t.me Mini App link.

### 4. Set the bot menu button

Either let the bundled bot set it on startup (`setChatMenuButton` with a `web_app` button named «تابلویار»), or do it manually:

1. Send `/setmenubutton` to @BotFather.
2. Select your bot, send the deployed HTTPS URL, and send the button title `تابلویار`.
   If /setmenubutton is not suggested by BotFather, either open /mybots → your bot → Bot Settings → Menu Button → Configure menu button, or skip it: the t.me/<bot>/<app> link opens the Mini App directly, and the bundled bot sets the menu button automatically when run with SET_MENU_BUTTON=true.
3. Optionally use `/setcommands`:
   ```text
   start - شروع و باز کردن تابلویار
   feedback - ارسال بازخورد و پیشنهاد
   help - راهنما
   ```

### 5. Run the bot (Node.js 18+, zero npm dependencies)

The bot is required for the «باز کردن تابلویار» button, the feedback forwarding, and generating Stars invoice links. It needs no database.

1. Create the admin chat id: send a message to [@userinfobot](https://t.me/userinfobot) and copy your numeric id (a group id also works if the bot is in that group).
2. Set the environment variables (copy `bot/.env.example`):

   ```bash
   cd tabloyar/bot
   export BOT_TOKEN="123456:your-botfather-token"
   export ADMIN_CHAT_ID="123456789"
   export WEBAPP_URL="https://your-deployed-tabloyar.example"
   export SET_MENU_BUTTON="true"
   node bot.mjs
   ```

   Or host the `bot/` folder on any Node 18+ host (Render, Railway, Fly.io, a small VPS): build command none, start command `npm start`, and add the same environment variables in the host dashboard.

   **Free GitHub Actions option:** the included `.github/workflows/bot.yml` runs the bot on GitHub Actions for about 5 hours 45 minutes every 6 hours, with no extra host account. In the repository open **Settings → Secrets and variables → Actions** and add two repository secrets: `BOT_TOKEN` and `ADMIN_CHAT_ID`. Then open **Actions → Tabloyar Bot → Run workflow**. On each start the bot sets its commands and the «تابلویار» menu button; messages sent during the short gap between runs are answered on the next run. For instant 24/7 operation, use a Node host as above.

3. What the bot does:
   - `/edz` or the Mini App's EDZ order buttons start a single or bulk EPLAN EDZ file order; the bot forwards the order to `ADMIN_CHAT_ID`. Replying to that admin message with a text (for example the card number) or with the finished `.edz` document sends it to the customer; the customer can reply to bot messages to reach the admin.
   - Optional EDZ pricing environment variables: `EDZ_PRICE_TOMAN`, `EDZ_PRICE_STARS`, `EDZ_TIERS` (default `1:0,5:5,10:10,20:15`), `EDZ_MAX_ITEMS` (default 50). With prices at 0 the order is quoted by support and paid by card-to-card; setting a Stars price adds the «پرداخت با ستاره تلگرام» button and a Telegram Stars invoice.
   - `/start` sends the Persian welcome message and an inline button «باز کردن تابلویار» with `web_app.url = WEBAPP_URL`.
   - `/feedback` (or the Mini App's «ارسال بازخورد», which opens `https://t.me/<bot>?start=feedback`) asks for a message and forwards it to `ADMIN_CHAT_ID` with the sender's name and numeric id. `/cancel` cancels.
   - `/invoices` (admin chat only) creates Telegram Stars invoice links for the three Pro plans.
   - It answers `pre_checkout_query` and reports successful payments to the admin chat.

### 6. Enable Telegram Stars payments (optional)

The three payment buttons currently show «به‌زودی فعال می‌شود». To enable real Stars payments without any backend:

1. Start the bot and send `/invoices` from the admin chat. The bot calls `createInvoiceLink` with `currency: "XTR"` and amounts 49, 119 and 399 Stars, then prints three invoice links.
2. Paste the links into `TABLOYAR_CONFIG.payments.invoiceLinks` (`monthly`, `quarterly`, `yearly`) in `index.html` and set `payments.enabled: true`.
3. Update the deployed static files. In Telegram the Mini App now calls `Telegram.WebApp.openInvoice(link, callback)`; when the callback status is `paid`, it stores Pro status locally in `tabloyar.pro.v1` and shows «اشتراک پرو فعال شد.».
4. Payments are confirmed to the bot as `successful_payment` updates (forwarded to the admin chat). Because this version has no backend, Pro entitlement is stored only on the user's device; server-side verification and cross-device sync can be added later.

### 7. Test on mobile Telegram

1. Open your bot in Telegram on a phone and verify `/start` shows the inline «باز کردن تابلویار» button.
2. Open the Mini App from the button and from the bot menu button; confirm it expands, follows the light/dark Telegram theme, and shows the BackButton on calculator and terms pages.
3. Run each calculator with defaults, then test empty/zero/negative inputs to confirm errors appear and no result is shown.
4. Save a calculation, check Home's last five and the History tab, reopen it, delete one item and delete all.
5. Run the daily quiz twice: verify feedback/explanation, score, best score, streak, and that the streak does not increase twice on the same day.
6. Press «اشتراک‌گذاری نتیجه» and confirm the Telegram share sheet opens with the Persian result and app link.
7. Open More → feedback; send a message and confirm it arrives in the admin chat.
8. Tap each Pro plan: the toast «به‌زودی فعال می‌شود» should appear (or complete a Stars payment after enabling invoices).
9. Share results to a chat and open the shared link to confirm it loads the configured appUrl (the Telegram Mini App link by default).

## Notes and limitations

- The built-in ampacity table is approximate (PVC copper, 2–3 loaded conductors, in air); aluminium ampacity is estimated with a 0.78 factor. Manufacturer tables, ambient temperature derating, grouping, short-circuit withstand, reactance and selectivity must be checked for the final design.
- Motor and main-breaker cable hints use fixed assumptions (copper, 20 m route, 3% voltage drop, in air) because their forms do not ask for a route length; the result notes state this explicitly.
- The 3-phase cable voltage drop follows the requested Tabloyar formula using `L = 2 × one-way length`; see `cableVoltageDrop` in `calculators.js` if your design standard uses the one-way length in that formula.
- No login, backend, AI, or analytics are included in this version.




