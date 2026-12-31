/*
 * Tabloyar daily quiz question bank.
 * Pure data + deterministic daily selection. No DOM or storage access here.
 *
 * getDailyQuiz(dateKey) returns five questions from five different categories.
 * The selection and the option order are deterministic for a given YYYY-MM-DD,
 * so every device in the same day sees the same quiz.
 */
(function (root, factory) {
  var api = factory();
  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  }
  root.TabloyarQuiz = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  var DAILY_COUNT = 5;

  var QUESTION_BANK = [
    /* ---------------- تابلو و تجهیزات ---------------- */
    {
      id: 'panel-busbar',
      category: 'تابلو و تجهیزات',
      question: 'وظیفه اصلی شینه (باسبار) در تابلو برق چیست؟',
      options: [
        'توزیع جریان اصلی بین feeders و مدارهای خروجی',
        'افزایش ضریب توان تابلو',
        'قطع خودکار مدار در اتصال کوتاه',
        'تبدیل ولتاژ فشار قوی به فشار ضعیف'
      ],
      answer: 0,
      explanation: 'شینه نقطه اتصال مشترک ورودی و خروجی‌هاست و جریان اصلی را بین feeders پخش می‌کند؛ حفاظت و تبدیل ولتاژ کار تجهیزات دیگری است.'
    },
    {
      id: 'panel-tinning',
      category: 'تابلو و تجهیزات',
      question: 'چرا شینه‌های مسی در تابلو قلع‌اندود یا رنگ‌آمیزی می‌شوند؟',
      options: [
        'برای افزایش مقاومت الکتریکی شینه',
        'برای کاهش اکسیداسیون سطح و شناسایی فازها',
        'برای کاهش سطح مقطع مؤثر شینه',
        'برای جلوگیری از عبور جریان از شینه'
      ],
      answer: 1,
      explanation: 'قلع‌اندود کردن از اکسید شدن مس جلوگیری می‌کند و رنگ‌آمیزی یا پوشش رنگی به شناسایی فازها کمک می‌کند.'
    },
    {
      id: 'panel-mccb',
      category: 'تابلو و تجهیزات',
      question: 'کلید MCCB بیشتر برای چه کاربردی در تابلو استفاده می‌شود؟',
      options: [
        'فرمان قطع و وصل کنتاکتور',
        'اندازه‌گیری جریان مدار',
        'کلید اصلی یا تغذیه‌کننده‌های با جریان بالا و قابلیت تنظیم',
        'اصلاح ضریب توان بارهای القایی'
      ],
      answer: 2,
      explanation: 'MCCB کلید قدرت با قابلیت تنظیم حرارتی و مغناطیسی است و برای کلید اصلی یا feeders با جریان بالا به کار می‌رود.'
    },
    {
      id: 'panel-contactor',
      category: 'تابلو و تجهیزات',
      question: 'تفاوت اصلی کنتاکتور با رله فرمان چیست؟',
      options: [
        'کنتاکتور فقط در مدارهای جریان مستقیم استفاده می‌شود',
        'رله فرمان توان بیشتری از کنتاکتور قطع و وصل می‌کند',
        'کنتاکتور برای قطع و وصل بار قدرت و رله برای فرمان و سیگنال است',
        'کنتاکتور هیچ کنتاکت کمکی ندارد'
      ],
      answer: 2,
      explanation: 'کنتاکتور برای کلیدزنی بار قدرت طراحی شده و رله‌های فرمان فقط سیگنال‌های کنترل را می‌گیرند و می‌دهند.'
    },
    {
      id: 'panel-ct',
      category: 'تابلو و تجهیزات',
      question: 'ترانسفورماتور جریان (CT) در تابلو چه کاری انجام می‌دهد؟',
      options: [
        'تبدیل جریان بالا به جریان کوچک استاندارد برای اندازه‌گیری و حفاظت',
        'تبدیل ولتاژ فشار ضعیف به فشار قوی',
        'کاهش توان راکتیو تابلو',
        'ذخیره انرژی برای قطع اضطراری'
      ],
      answer: 0,
      explanation: 'CT جریان خط را متناسب با نسبت خود به جریان استاندارد (مثلاً 5 یا 1 آمپر) تبدیل می‌کند تا آمپرمتر و رله‌ها بتوانند از آن استفاده کنند.'
    },

    /* ---------------- حفاظت ---------------- */
    {
      id: 'prot-rcd',
      category: 'حفاظت',
      question: 'وظیفه اصلی کلید محافظ جان (RCD) چیست؟',
      options: [
        'حفاظت مدار در برابر اضافه‌بار طولانی‌مدت',
        'تشخیص اختلاف جریان رفت و برگشت و قطع مدار در نشتی جریان',
        'محدود کردن جریان راه‌اندازی موتور',
        'جبران توان راکتیو خازنی'
      ],
      answer: 1,
      explanation: 'RCD جریان رفت و برگشت را مقایسه می‌کند و اگر اختلافی (نشتی به زمین یا بدنه) ببیند مدار را قطع می‌کند؛ جای فیوز و کلید اضافه‌بار را نمی‌گیرد.'
    },
    {
      id: 'prot-overload-setting',
      category: 'حفاظت',
      question: 'رله اضافه‌بار حرارتی موتور معمولاً روی چه محدوده‌ای تنظیم می‌شود؟',
      options: [
        '0.5 تا 0.6 برابر جریان نامی',
        '2 تا 3 برابر جریان نامی',
        '5 تا 7 برابر جریان نامی',
        '1.0 تا 1.25 برابر جریان نامی'
      ],
      answer: 3,
      explanation: 'رله اضافه‌بار باید کمی بالاتر از جریان نامی تنظیم شود؛ محدوده رایج 1.0 تا 1.25 برابر جریان نامی موتور است.'
    },
    {
      id: 'prot-curve-c',
      category: 'حفاظت',
      question: 'منحنی C کلید مینیاتوری معمولاً برای چه بارهایی مناسب است؟',
      options: [
        'بارهای القایی با جریان راه‌اندازی متوسط مانند موتورهای کوچک',
        'مدارهای الکترونیکی بسیار حساس',
        'فقط مدارهای روشنایی با جریان راه‌اندازی صفر',
        'بارهای با جریان راه‌اندازی بیش از 20 برابر جریان نامی'
      ],
      answer: 0,
      explanation: 'در منحنی C آستانه قطع مغناطیسی حدود 5 تا 10 برابر جریان نامی است؛ بنابراین برای بارهای القایی با راه‌اندازی متوسط مناسب است.'
    },
    {
      id: 'prot-icu',
      category: 'حفاظت',
      question: 'قدرت قطع (Icu) کلید به چه معناست؟',
      options: [
        'بیشترین جریان نامی پیوسته کلید',
        'بیشترین جریان اتصال کوتاهی که کلید می‌تواند با ایمنی قطع کند',
        'حداکثر ولتاژ عایقی بین فازها',
        'زمان لازم برای قطع مدار در اضافه‌بار'
      ],
      answer: 1,
      explanation: 'Icu نشان می‌دهد کلید در بدترین حالت چقدر جریان اتصال کوتاه را می‌تواند قطع کند بدون آنکه آسیب ببیند؛ این مقدار باید از جریان اتصال کوتاه محل نصب بیشتر باشد.'
    },
    {
      id: 'prot-nh',
      category: 'حفاظت',
      question: 'فیوز NH بیشتر برای چه محدوده‌ای در تابلو استفاده می‌شود؟',
      options: [
        'مدارهای فرمان 24 ولت',
        'مدارهای روشنایی با جریان کمتر از 6 آمپر',
        'تغذیه اصلی و جریان‌های بالا',
        'اندازه‌گیری جریان شینه'
      ],
      answer: 2,
      explanation: 'فیوزهای NH برای جریان‌های بالا و قطع مطمئن اتصال کوتاه در ورودی یا feeders اصلی تابلو به کار می‌روند.'
    },

    /* ---------------- کابل و سیم‌کشی ---------------- */
    {
      id: 'cable-neutral-color',
      category: 'کابل و سیم‌کشی',
      question: 'رنگ سیم نول در سیستم تک‌فاز معمولاً چه رنگی است؟',
      options: [
        'سبز–زرد',
        'قهوه‌ای',
        'قرمز',
        'آبی'
      ],
      answer: 3,
      explanation: 'طبق کدگذاری رنگ‌ها، نول آبی و هادی حفاظتی (PE) سبز–زرد است؛ فازها معمولاً قهوه‌ای، مشکی یا خاکستری هستند.'
    },
    {
      id: 'cable-resistivity-copper',
      category: 'کابل و سیم‌کشی',
      question: 'مقاومت ویژه مس در دمای حدود 20 درجه تقریباً چقدر است؟',
      options: [
        '0.0175 اهم میلی‌متر مربع بر متر',
        '0.028 اهم میلی‌متر مربع بر متر',
        '0.175 اهم میلی‌متر مربع بر متر',
        '0.00175 اهم میلی‌متر مربع بر متر'
      ],
      answer: 0,
      explanation: 'مقاومت ویژه مس حدود 0.0175 و آلومینیوم حدود 0.028 اهم میلی‌متر مربع بر متر است؛ به همین دلیل کابل مسی برای مقطع یکسان افت ولتاژ کمتری دارد.'
    },
    {
      id: 'cable-area-resistance',
      category: 'کابل و سیم‌کشی',
      question: 'با افزایش سطح مقطع کابل، مقاومت الکتریکی آن چه تغییری می‌کند؟',
      options: [
        'افزایش می‌یابد',
        'کاهش می‌یابد',
        'ثابت می‌ماند',
        'به صفر می‌رسد'
      ],
      answer: 1,
      explanation: 'مقاومت با سطح مقطع نسبت عکس دارد: \u2066R = ρL/A\u2069؛ پس با بزرگ‌تر شدن مقطع، مقاومت و افت ولتاژ کمتر می‌شود.'
    },
    {
      id: 'cable-lighting-drop',
      category: 'کابل و سیم‌کشی',
      question: 'حداکثر افت ولتاژ مجاز مدارهای روشنایی در بسیاری از استانداردها چند درصد است؟',
      options: [
        'حدود 3 درصد',
        'حدود 10 درصد',
        'حدود 15 درصد',
        'حدود 25 درصد'
      ],
      answer: 0,
      explanation: 'در بسیاری از استانداردها افت ولتاژ مدارهای روشنایی حداکثر 3 درصد و برای سایر مصارف معمولاً تا 5 درصد در نظر گرفته می‌شود.'
    },
    {
      id: 'cable-ampacity-factors',
      category: 'کابل و سیم‌کشی',
      question: 'کدام مورد مستقیماً ظرفیت جریان مجاز کابل را تعیین نمی‌کند؟',
      options: [
        'دمای محیط',
        'روش نصب',
        'تعداد هادی‌های باردار',
        'رنگ عایق کابل'
      ],
      answer: 3,
      explanation: 'رنگ عایق بیشتر برای شناسایی است؛ ظرفیت جریان به جنس هادی، سطح مقطع، دما، روش نصب و تعداد هادی‌های باردار بستگی دارد.'
    },

    /* ---------------- ارتینگ ---------------- */
    {
      id: 'earth-pe-color',
      category: 'ارتینگ',
      question: 'هادی حفاظتی (PE) با چه رنگی مشخص می‌شود؟',
      options: [
        'آبی',
        'سبز–زرد',
        'مشکی',
        'قهوه‌ای'
      ],
      answer: 1,
      explanation: 'رنگ سبز–زرد مخصوص هادی حفاظتی است و نباید به عنوان فاز یا نول استفاده شود.'
    },
    {
      id: 'earth-tn-s',
      category: 'ارتینگ',
      question: 'ویژگی اصلی سیستم ارتینگ TN-S چیست؟',
      options: [
        'هادی حفاظتی (PE) و نول (N) در تمام طول تأسیسات از هم جدا هستند',
        'هادی حفاظتی و نول یکی هستند',
        'زمین هر مصرف‌کننده کاملاً مستقل از منبع است',
        'هیچ هادی حفاظتی وجود ندارد'
      ],
      answer: 0,
      explanation: 'در TN-S نول و هادی حفاظتی از ابتدا تا انتها جدا کشیده می‌شوند و همین جدایی، عملکرد مطمئن‌تری در برابر نشتی و نویز فراهم می‌کند.'
    },
    {
      id: 'earth-pen',
      category: 'ارتینگ',
      question: 'هادی PEN (ترکیب نول و حفاظتی) در کدام سیستم ارتینگ وجود دارد؟',
      options: [
        'TT',
        'IT',
        'TN-C',
        'TN-S'
      ],
      answer: 2,
      explanation: 'در سیستم TN-C نول و هادی حفاظتی یک هادی مشترک به نام PEN هستند؛ در TN-S این دو از هم جدا می‌شوند.'
    },
    {
      id: 'earth-ground-rod',
      category: 'ارتینگ',
      question: 'هدف اصلی از اجرای چاه ارت چیست؟',
      options: [
        'کاهش مصرف انرژی تابلو',
        'افزایش ضریب توان',
        'جلوگیری از اضافه‌بار مدارها',
        'ایجاد مسیر مطمئن برای جریان خطا و عملکرد صحیح حفاظت‌ها'
      ],
      answer: 3,
      explanation: 'چاه ارت مسیر کم‌امپدانس به زمین ایجاد می‌کند تا در خطای زمین، جریان خطا به اندازه کافی باشد و تجهیزات حفاظتی سریع عمل کنند.'
    },
    {
      id: 'earth-tn-fault',
      category: 'ارتینگ',
      question: 'در سیستم TN، خطای فاز به بدنه فلزی تابلو معمولاً چگونه سریع قطع می‌شود؟',
      options: [
        'از طریق کلید حفاظتی مدار روی مسیر کم‌امپدانس هادی PE',
        'فقط با خازن بانک اصلاحی',
        'با قطع نول توسط ترانس جریان',
        'بدون نیاز به هیچ تجهیز حفاظتی'
      ],
      answer: 0,
      explanation: 'در TN خطای بدنه تقریباً معادل اتصال کوتاه فاز به PE است؛ امپدانس کم سبب جریان زیاد شده و کلید اضافه‌جریان یا فیوز مدار را سریع قطع می‌کند.'
    },

    /* ---------------- استانداردها ---------------- */
    {
      id: 'std-61439',
      category: 'استانداردها',
      question: 'استاندارد IEC 61439 مربوط به چیست؟',
      options: [
        'تابلوهای توزیع و کنترل فشار ضعیف',
        'کابل‌های فشار قوی روغنی',
        'موتورهای القایی تک‌فاز',
        'ترانسفورماتورهای قدرت'
      ],
      answer: 0,
      explanation: 'IEC 61439 مجموعه استانداردهای ساخت و آزمون مجموعه‌تابلوهای فشار ضعیف (Low-voltage switchgear and controlgear assemblies) است.'
    },
    {
      id: 'std-60364',
      category: 'استانداردها',
      question: 'استاندارد IEC 60364 درباره چه موضوعی است؟',
      options: [
        'جوشکاری زیر آب',
        'تأسیسات الکتریکی ساختمان‌ها',
        'باتری‌های لیتیومی خودرو',
        'خطوط انتقال فشار قوی هوایی'
      ],
      answer: 1,
      explanation: 'IEC 60364 الزامات طراحی و اجرای تأسیسات الکتریکی فشار ضعیف ساختمان‌ها را پوشش می‌دهد؛ انتخاب مقطع کابل و حفاظت‌ها نیز بر همین پایه است.'
    },
    {
      id: 'std-ip65',
      category: 'استانداردها',
      question: 'درجه حفاظت IP65 به چه معناست؟',
      options: [
        'مقاوم در برابر غرق شدن کامل در آب',
        'فقط در برابر گردوغبار محافظت می‌کند',
        'کاملاً گردوغباربند و محافظ در برابر جت آب',
        'فقط در برابر قطرات عمودی آب محافظت می‌کند'
      ],
      answer: 2,
      explanation: 'رقم اول 6 یعنی کاملاً گردوغباربند و رقم دوم 5 یعنی محافظ در برابر جت آب از هر جهت؛ غرق شدن کامل زیر آب مربوط به رقم دوم 7 یا 8 است.'
    },
    {
      id: 'std-ik',
      category: 'استانداردها',
      question: 'درجه حفاظت IK چه چیزی را مشخص می‌کند؟',
      options: [
        'مقاومت در برابر ضربه مکانیکی',
        'میزان نفوذ آب',
        'کلاس عایقی سیم‌پیچ',
        'قدرت قطع کلید'
      ],
      answer: 0,
      explanation: 'IK میزان مقاومت محفظه یا تابلو را در برابر ضربه مکانیکی مشخص می‌کند؛ IP برای نفوذ گردوغبار و آب است.'
    },
    {
      id: 'std-voltage',
      category: 'استانداردها',
      question: 'ولتاژ نامی استاندارد شبکه توزیع سه‌فاز فشار ضعیف در ایران معمولاً چند ولت است؟',
      options: [
        '380/220 ولت',
        '400/230 ولت',
        '440/250 ولت',
        '230/110 ولت'
      ],
      answer: 1,
      explanation: 'مطابق IEC 60038 ولتاژ استاندارد فشار ضعیف 400 ولت بین فازها و 230 ولت بین فاز و نول است؛ 380/220 مقدار قدیمی‌تر محسوب می‌شود.'
    },

    /* ---------------- موتور و راه‌اندازی ---------------- */
    {
      id: 'motor-dol-start',
      category: 'موتور و راه‌اندازی',
      question: 'جریان راه‌اندازی مستقیم موتور القایی قفس‌سنجابی چند برابر جریان نامی است؟',
      options: [
        'حدود 5 تا 7 برابر',
        'حدود 1.5 تا 2 برابر',
        'حدود 10 تا 15 برابر',
        'دقیقاً برابر جریان نامی'
      ],
      answer: 0,
      explanation: 'در راه‌اندازی مستقیم، جریان راه‌اندازی موتور القایی معمولاً 5 تا 7 برابر جریان نامی است و به همین دلیل برای موتورهای بزرگ محدود می‌شود.'
    },
    {
      id: 'motor-star-delta',
      category: 'موتور و راه‌اندازی',
      question: 'راه‌اندازی ستاره–مثلث جریان راه‌اندازی را تقریباً به چه نسبتی کاهش می‌دهد؟',
      options: [
        'حدود دو برابر حالت مستقیم',
        'حدود نصف حالت مستقیم',
        'حدود یک‌سوم حالت مستقیم',
        'حدود یک‌دهم حالت مستقیم'
      ],
      answer: 2,
      explanation: 'در اتصال ستاره ولتاژ هر سیم‌پیچ حدود ۵۸٪ ولتاژ خط می‌شود؛ در نتیجه جریان خط راه‌اندازی حدود یک‌سوم حالت مستقیم و گشتاور نیز حدود یک‌سوم می‌شود.'
    },
    {
      id: 'motor-soft-starter',
      category: 'موتور و راه‌اندازی',
      question: 'راه‌انداز نرم (Soft Starter) معمولاً جریان راه‌اندازی را در چه محدوده‌ای محدود می‌کند؟',
      options: [
        'حدود 2 تا 4 برابر جریان نامی',
        'حدود 5 تا 7 برابر جریان نامی',
        'حدود 8 تا 10 برابر جریان نامی',
        'کمتر از 0.5 برابر جریان نامی'
      ],
      answer: 0,
      explanation: 'راه‌انداز نرم با کاهش تدریجی ولتاژ، جریان راه‌اندازی را معمولاً در محدوده 2 تا 4 برابر جریان نامی (قابل تنظیم) نگه می‌دارد.'
    },
    {
      id: 'motor-overload-device',
      category: 'موتور و راه‌اندازی',
      question: 'کدام تجهیز برای حفاظت موتور در برابر اضافه‌بار پیوسته مناسب‌تر است؟',
      options: [
        'کلید مینیاتوری منحنی B',
        'رله حرارتی بیمتال یا رله الکترونیکی اضافه‌بار',
        'فیوز NH با رده جریان بالا',
        'کلید محافظ جان (RCD)'
      ],
      answer: 1,
      explanation: 'رله اضافه‌بار حرارتی یا الکترونیکی برای تشخیص اضافه‌بار طولانی‌مدت و حفاظت سیم‌پیچ موتور طراحی شده است؛ کلیدها بیشتر برای اتصال کوتاه‌اند.'
    },
    {
      id: 'motor-reverse',
      category: 'موتور و راه‌اندازی',
      question: 'برای تغییر جهت چرخش موتور سه‌فاز چه اقدامی انجام می‌شود؟',
      options: [
        'جابجایی هادی نول',
        'کاهش ولتاژ تغذیه',
        'افزایش فرکانس شبکه',
        'جابجایی دو فاز از سه فاز'
      ],
      answer: 3,
      explanation: 'با جابجایی دو فاز، ترتیب میدان دوار مغناطیسی برعکس می‌شود و موتور در جهت مخالف می‌چرخد؛ نول در چرخش موتور سه‌فاز نقشی ندارد.'
    },
    {
      id: 'motor-vfd',
      category: 'موتور و راه‌اندازی',
      question: 'درایو دور متغیر (VFD) سرعت موتور القایی را اساساً چگونه کنترل می‌کند؟',
      options: [
        'با تغییر همزمان فرکانس و ولتاژ خروجی',
        'فقط با تغییر ولتاژ و بدون تغییر فرکانس',
        'با تغییر تعداد قطب‌ها در حین کار',
        'با افزایش مقاومت روتور'
      ],
      answer: 0,
      explanation: 'درایو با تغییر فرکانس، سرعت میدان دوار و در نتیجه سرعت موتور را عوض می‌کند و برای جلوگیری از اشباع مغناطیسی، ولتاژ را متناسب با فرکانس تنظیم می‌کند.'
    },

    /* ---------------- ضریب توان ---------------- */
    {
      id: 'pf-low-effects',
      category: 'ضریب توان',
      question: 'ضریب توان پایین چه اثری روی شبکه دارد؟',
      options: [
        'برای همان توان مفید، جریان کشیده‌شده و تلفات خط افزایش می‌یابد',
        'جریان خط کاهش می‌یابد',
        'توان اکتیو مصرفی دو برابر می‌شود',
        'گرمای کمتری در کابل‌ها تولید می‌شود'
      ],
      answer: 0,
      explanation: 'با ثابت بودن توان اکتیو، کاهش cosφ توان ظاهری و جریان را بالا می‌برد: \u2066I = P/(√3×V×cosφ)\u2069؛ در نتیجه تلفات و افت ولتاژ بیشتر می‌شود.'
    },
    {
      id: 'pf-capacitor-bank',
      category: 'ضریب توان',
      question: 'بانک خازنی در تابلو چه کاری انجام می‌دهد؟',
      options: [
        'توان راکتیو القایی را افزایش می‌دهد',
        'توان راکتیو مورد نیاز شبکه را تأمین و ضریب توان را به ۱ نزدیک می‌کند',
        'جریان نول را حذف می‌کند',
        'ولتاژ شبکه را کاهش می‌دهد'
      ],
      answer: 1,
      explanation: 'خازن توان راکتیو تولید می‌کند و بخشی از توان راکتیو مصرفی بارهای القایی را تأمین می‌کند؛ در نتیجه توان راکتیو دریافتی از شبکه و جریان خط کاهش می‌یابد.'
    },
    {
      id: 'pf-power-triangle',
      category: 'ضریب توان',
      question: 'کدام رابطه بین توان اکتیو (P)، توان راکتیو (Q) و توان ظاهری (S) درست است؟',
      options: [
        'S = P + Q',
        'P² = S² + Q²',
        'S = P × Q',
        'S² = P² + Q²'
      ],
      answer: 3,
      explanation: 'این روابط از مثلث توان به دست می‌آیند: \u2066S² = P² + Q²\u2069 و \u2066cosφ = P/S\u2069؛ به همین دلیل توان ظاهری از جمع جبری P و Q بزرگ‌تر است.'
    },
    {
      id: 'pf-current-reduction',
      category: 'ضریب توان',
      question: 'اگر ضریب توان بار از 0.8 به 0.95 برسد، جریان بار برای توان اکتیو ثابت چه تغییری می‌کند؟',
      options: [
        'کاهش می‌یابد',
        'افزایش می‌یابد',
        'ثابت می‌ماند',
        'دو برابر می‌شود'
      ],
      answer: 0,
      explanation: 'جریان با ضریب توان نسبت عکس دارد: \u2066I = P/(√3×V×cosφ)\u2069؛ پس بالا رفتن cosφ از 0.8 به 0.95 جریان را حدود 16 درصد کم می‌کند.'
    },
    {
      id: 'pf-kvar-unit',
      category: 'ضریب توان',
      question: 'واحد توان راکتیو کدام است؟',
      options: [
        'کیلووات (kW)',
        'کیلوولت‌آمپر (kVA)',
        'کیلووار (kvar)',
        'آمپر (A)'
      ],
      answer: 2,
      explanation: 'توان اکتیو با kW، توان ظاهری با kVA و توان راکتیو با kvar (کیلوولت‌آمپر راکتیو) بیان می‌شود.'
    },
    {
      id: 'pf-unity',
      category: 'ضریب توان',
      question: 'اگر توان اکتیو مصرفی 100 کیلووات و ضریب توان 1 باشد، توان ظاهری چقدر است؟',
      options: [
        '85 کیلوولت‌آمپر',
        '100 کیلوولت‌آمپر',
        '117.6 کیلوولت‌آمپر',
        '50 کیلوولت‌آمپر'
      ],
      answer: 1,
      explanation: '\u2066S = P/cosφ\u2069؛ با \u2066cosφ = 1\u2069 توان ظاهری برابر توان اکتیو یعنی 100 کیلوولت‌آمپر می‌شود و توان راکتیو صفر است.'
    }
  ];

  var CATEGORIES = [];
  QUESTION_BANK.forEach(function (item) {
    if (CATEGORIES.indexOf(item.category) === -1) CATEGORIES.push(item.category);
  });

  /* ---------------------------------------------------------------------
   * Deterministic pseudo-random helpers (FNV-1a hash + mulberry32)
   * ------------------------------------------------------------------- */

  function hashString(text) {
    var hash = 2166136261 >>> 0;
    var str = String(text);
    for (var i = 0; i < str.length; i += 1) {
      hash ^= str.charCodeAt(i);
      hash = Math.imul(hash, 16777619);
    }
    return hash >>> 0;
  }

  function mulberry32(seed) {
    var state = seed >>> 0;
    return function () {
      state = (state + 0x6D2B79F5) >>> 0;
      var t = state;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function shuffleInPlace(list, rng) {
    for (var i = list.length - 1; i > 0; i -= 1) {
      var j = Math.floor(rng() * (i + 1));
      var temp = list[i];
      list[i] = list[j];
      list[j] = temp;
    }
    return list;
  }

  function getDailyQuiz(dateKey) {
    var key = typeof dateKey === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(dateKey) ? dateKey : '1970-01-01';
    var rng = mulberry32(hashString('tabloyar-daily-quiz|' + key));

    var byCategory = {};
    QUESTION_BANK.forEach(function (item) {
      if (!byCategory[item.category]) byCategory[item.category] = [];
      byCategory[item.category].push(item);
    });

    var categoryPool = shuffleInPlace(CATEGORIES.slice(), rng);
    var chosen = categoryPool.slice(0, Math.min(DAILY_COUNT, categoryPool.length));

    var picked = chosen.map(function (category) {
      var pool = byCategory[category];
      var index = Math.floor(rng() * pool.length);
      return pool[index];
    });

    return picked.map(function (item, index) {
      var optionObjects = item.options.map(function (text, optionIndex) {
        return { text: text, correct: optionIndex === item.answer };
      });
      shuffleInPlace(optionObjects, rng);
      var correctIndex = 0;
      optionObjects.forEach(function (option, optionIndex) {
        if (option.correct) correctIndex = optionIndex;
      });
      return {
        id: key + '-' + item.id,
        bankId: item.id,
        category: item.category,
        question: item.question,
        options: optionObjects.map(function (option) { return option.text; }),
        correctIndex: correctIndex,
        explanation: item.explanation,
        position: index + 1
      };
    });
  }

  // Lightweight integrity check, useful for tests and future content edits.
  function validateBank() {
    var issues = [];
    var seen = {};
    QUESTION_BANK.forEach(function (item, index) {
      var where = 'question #' + (index + 1) + (item && item.id ? ' (' + item.id + ')' : '');
      if (!item || !item.id) { issues.push(where + ': missing id'); return; }
      if (seen[item.id]) issues.push(where + ': duplicate id');
      seen[item.id] = true;
      if (!item.category) issues.push(where + ': missing category');
      if (!item.question) issues.push(where + ': missing question');
      if (!Array.isArray(item.options) || item.options.length !== 4) issues.push(where + ': needs exactly 4 options');
      if (typeof item.answer !== 'number' || item.answer < 0 || item.answer > 3) issues.push(where + ': invalid answer index');
      if (!item.explanation) issues.push(where + ': missing explanation');
    });
    CATEGORIES.forEach(function (category) {
      var count = QUESTION_BANK.filter(function (item) { return item.category === category; }).length;
      if (count < DAILY_COUNT) issues.push('category ' + category + ' has only ' + count + ' questions');
    });
    if (CATEGORIES.length < DAILY_COUNT) issues.push('not enough categories for a daily quiz');
    return issues;
  }

  return {
    DAILY_COUNT: DAILY_COUNT,
    QUESTION_BANK: QUESTION_BANK,
    CATEGORIES: CATEGORIES,
    getDailyQuiz: getDailyQuiz,
    validateBank: validateBank,
    hashString: hashString
  };
});
