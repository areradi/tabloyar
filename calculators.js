/*
 * Tabloyar calculation engine.
 * Pure, dependency-free functions. No DOM access and no storage access here.
 * Every calculator accepts a raw inputs object (strings or numbers, Persian or
 * Latin digits) and returns either:
 *   { ok: true, title, primary, rows, notes, warnings, message, values, summary, shareText }
 * or:
 *   { ok: false, errors: { fieldName: 'پیام خطا' } }
 * All displayed values are approximate engineering estimates.
 */
(function (root, factory) {
  var api = factory();
  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  }
  root.TabloyarCalc = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  /* ---------------------------------------------------------------------
   * Constants
   * ------------------------------------------------------------------- */

  var STANDARD_CABLE_SIZES = Object.freeze([1.5, 2.5, 4, 6, 10, 16, 25, 35, 50, 70, 95, 120, 150, 185, 240]);

  // Main-panel MCCB ratings requested for the main breaker calculator.
  var STANDARD_BREAKER_RATINGS = Object.freeze([
    16, 20, 25, 32, 40, 50, 63, 80, 100, 125, 160, 200, 250, 320, 400, 500, 630
  ]);

  // Extended frame sizes used only for transformer secondary main breakers.
  var EXTENDED_BREAKER_RATINGS = Object.freeze(STANDARD_BREAKER_RATINGS.concat([
    800, 1000, 1250, 1600, 2000, 2500, 3200, 4000, 5000, 6300
  ]));

  var MCB_RATINGS = Object.freeze([6, 10, 16, 20, 25, 32, 40, 50, 63]);

  var NH_FUSE_RATINGS = Object.freeze([
    16, 20, 25, 32, 40, 50, 63, 80, 100, 125, 160, 200, 250, 315, 400, 500, 630, 800, 1000, 1250
  ]);

  // Motor protection breaker ranges (MPCB / small MCCB frames).
  var MOTOR_BREAKER_RATINGS = Object.freeze([
    1, 1.6, 2, 2.5, 3.2, 4, 5, 6.3, 8, 10, 12.5, 16, 20, 25, 32, 40, 50, 63, 80, 100, 125, 160,
    200, 250, 320, 400, 500, 630, 800, 1000, 1250
  ]);

  var RESISTIVITY = Object.freeze({ copper: 0.0175, aluminum: 0.028 }); // ohm.mm2/m

  // Approximate ampacity (A), PVC-insulated copper cables, 2-3 loaded conductors, in air.
  // Two loaded conductors are used for single-phase, three for three-phase.
  var AMPACITY_COPPER_PVC = Object.freeze({
    '1.5': Object.freeze({ two: 19.5, three: 17.5 }),
    '2.5': Object.freeze({ two: 27, three: 24 }),
    '4': Object.freeze({ two: 36, three: 32 }),
    '6': Object.freeze({ two: 46, three: 41 }),
    '10': Object.freeze({ two: 63, three: 57 }),
    '16': Object.freeze({ two: 85, three: 76 }),
    '25': Object.freeze({ two: 112, three: 101 }),
    '35': Object.freeze({ two: 138, three: 125 }),
    '50': Object.freeze({ two: 168, three: 151 }),
    '70': Object.freeze({ two: 213, three: 192 }),
    '95': Object.freeze({ two: 258, three: 232 }),
    '120': Object.freeze({ two: 299, three: 269 }),
    '150': Object.freeze({ two: 344, three: 309 }),
    '185': Object.freeze({ two: 392, three: 353 }),
    '240': Object.freeze({ two: 461, three: 415 })
  });
  var ALUMINUM_AMPACITY_FACTOR = 0.78;

  var STANDARD_BUSBAR_SIZES = Object.freeze([
    Object.freeze([20, 3]), Object.freeze([25, 3]), Object.freeze([30, 5]),
    Object.freeze([40, 5]), Object.freeze([50, 5]), Object.freeze([50, 10]),
    Object.freeze([60, 10]), Object.freeze([80, 10]), Object.freeze([100, 10])
  ]);
  var CURRENT_DENSITY = Object.freeze({ copper: 1.2, aluminum: 0.8 }); // A/mm2, flat bar in panel

  var STANDARD_CAPACITOR_STEPS = Object.freeze([2.5, 5, 10, 15, 20, 25, 30]); // kvar

  var FAN_AIRFLOWS = Object.freeze([10, 20, 33, 55, 100, 150, 230, 350, 550, 750, 900, 1200, 1800, 2500]);
  var AIR_DENSITY = 1.2; // kg/m3
  var AIR_CP = 1005; // J/kg.K
  var NATURAL_HEAT_TRANSFER = 5.5; // W/m2.K, painted sheet-steel enclosure, approximate

  var FEEDER_DEFAULTS = Object.freeze({
    length: 20,          // m, used when a calculator only has to hint a feeder size
    conductor: 'copper',
    maxDropPercent: 3,
    installMethod: 'air'
  });

  var FORMULA_NOTE = 'نتیجه تقریبی است؛ طراحی نهایی را با استاندارد و جدول سازنده بررسی کنید.';
  var LRI = '\u2066'; // left-to-right isolate, keeps formulas intact inside RTL sentences
  var PDI = '\u2069';
  function ltr(text) {
    return LRI + text + PDI;
  }

  /* ---------------------------------------------------------------------
   * Parsing, validation and formatting helpers
   * ------------------------------------------------------------------- */

  function isBlank(value) {
    return value === undefined || value === null || String(value).trim() === '';
  }

  function parseNumber(raw) {
    if (typeof raw === 'number') {
      return Number.isFinite(raw) ? raw : NaN;
    }
    if (raw === undefined || raw === null) return NaN;
    var text = String(raw).trim();
    if (!text) return NaN;
    // Persian and Arabic-Indic digits -> Latin digits.
    text = text
      .replace(/[۰-۹]/g, function (d) { return String(d.charCodeAt(0) - 0x06F0); })
      .replace(/[٠-٩]/g, function (d) { return String(d.charCodeAt(0) - 0x0660); });
    // Persian decimal separator and thousands separator.
    text = text.replace(/٫/g, '.').replace(/٬/g, '').replace(/\s+/g, '');
    // Accept a comma as decimal separator unless it is clearly a thousands separator.
    if (text.indexOf(',') !== -1) {
      if (text.indexOf('.') !== -1) {
        text = text.replace(/,/g, '');
      } else if ((text.match(/,/g) || []).length > 1) {
        text = text.replace(/,/g, '');
      } else {
        var commaParts = text.split(',');
        var looksLikeThousands = commaParts[1].length === 3 && commaParts[0] !== '0' && commaParts[0] !== '-0' && !/^0+$/.test(commaParts[0].replace(/^-/, ''));
        text = looksLikeThousands ? commaParts[0] + commaParts[1] : commaParts[0] + '.' + commaParts[1];
      }
    }
    text = text.replace(/^\+/, '');
    if (!/^-?(\d+(\.\d*)?|\.\d+)$/.test(text)) return NaN;
    return Number(text);
  }

  function readPositive(errors, key, raw) {
    if (isBlank(raw)) {
      errors[key] = 'این فیلد را وارد کنید.';
      return null;
    }
    var value = parseNumber(raw);
    if (!Number.isFinite(value)) {
      errors[key] = 'عدد معتبر وارد کنید.';
      return null;
    }
    if (value <= 0) {
      errors[key] = 'باید بزرگتر از صفر باشد.';
      return null;
    }
    return value;
  }

  function readFraction(errors, key, raw, message) {
    if (isBlank(raw)) {
      errors[key] = 'این فیلد را وارد کنید.';
      return null;
    }
    var value = parseNumber(raw);
    if (!Number.isFinite(value)) {
      errors[key] = 'عدد معتبر وارد کنید.';
      return null;
    }
    if (value <= 0 || value > 1) {
      errors[key] = message || 'مقدار باید بیشتر از ۰ و حداکثر ۱ باشد.';
      return null;
    }
    return value;
  }

  function readEnum(errors, key, raw, allowed, message) {
    var value = raw === undefined || raw === null ? '' : String(raw).trim();
    if (allowed.indexOf(value) === -1) {
      errors[key] = message || 'گزینه معتبر انتخاب کنید.';
      return null;
    }
    return value;
  }

  function readPhaseCount(errors, raw) {
    var value = readEnum(errors, 'phases', raw, ['3', '1'], 'تعداد فاز را انتخاب کنید.');
    return value === null ? null : Number(value);
  }

  function readOptionalPositive(errors, key, raw) {
    if (isBlank(raw)) return null;
    return readPositive(errors, key, raw);
  }

  function nextStandard(value, list) {
    for (var i = 0; i < list.length; i += 1) {
      if (list[i] + 1e-9 >= value) return list[i];
    }
    return null;
  }

  function formatNum(value, digits) {
    if (!Number.isFinite(value)) return '—';
    var places = digits === undefined ? 1 : digits;
    var negative = value < 0;
    var fixed = Math.abs(value).toFixed(places);
    var parts = fixed.split('.');
    var whole = parts[0].replace(/\B(?=(\d{3})+(?!\d))/g, ',');
    return (negative ? '-' : '') + whole + (parts.length > 1 ? '.' + parts[1] : '');
  }

  // Ratings and standard sizes have no forced decimals (6.3 stays 6.3, 10 stays 10).
  function formatPlain(value) {
    if (!Number.isFinite(value)) return '—';
    var rounded = Math.round(value * 1000) / 1000;
    return String(rounded);
  }

  function rangeText(min, max, formatter) {
    var fmt = formatter || formatPlain;
    return Math.abs(max - min) < 1e-9 ? fmt(min) : fmt(min) + '–' + fmt(max);
  }

  function makeResult(title, data) {
    var primary = {
      label: data.primary.label,
      value: data.primary.value,
      unit: data.primary.unit || ''
    };
    var rows = (data.rows || []).map(function (row) {
      return {
        label: row.label,
        value: row.value,
        unit: row.unit || '',
        tone: row.tone || ''
      };
    });
    var notes = (data.notes || []).filter(Boolean);
    var warnings = (data.warnings || []).filter(Boolean);
    var message = data.message || null;
    var summary = data.summary || (primary.label + ': ' + primary.value + (primary.unit ? ' ' + primary.unit : ''));

    var lines = ['تابلویار | ' + title];
    if (message) lines.push(message);
    lines.push(primary.label + ': ' + primary.value + (primary.unit ? ' ' + primary.unit : ''));
    rows.slice(0, 8).forEach(function (row) {
      lines.push(row.label + ': ' + row.value + (row.unit ? ' ' + row.unit : ''));
    });
    lines.push(FORMULA_NOTE);

    return {
      ok: true,
      title: title,
      primary: primary,
      rows: rows,
      notes: notes,
      warnings: warnings,
      message: message,
      values: data.values || {},
      summary: summary,
      shareText: lines.join('\n')
    };
  }

  function fail(errors) {
    return { ok: false, errors: errors };
  }

  /* ---------------------------------------------------------------------
   * Shared engineering helpers (pure)
   * ------------------------------------------------------------------- */

  function ampacityFor(size, conductor, phases) {
    var row = AMPACITY_COPPER_PVC[String(size)];
    if (!row) return null;
    var base = phases === 3 ? row.three : row.two;
    var factor = conductor === 'aluminum' ? ALUMINUM_AMPACITY_FACTOR : 1;
    return base * factor;
  }

  function getAmpacityTable() {
    return STANDARD_CABLE_SIZES.map(function (size) {
      var row = AMPACITY_COPPER_PVC[String(size)];
      return {
        size: formatPlain(size),
        two: formatNum(row.two, 1),
        three: formatNum(row.three, 1)
      };
    });
  }

  /*
   * Cable sizing core shared by the cable calculator, motor calculator and
   * main breaker calculator.
   *
   * Voltage drop (resistive, as specified for Tabloyar):
   *   3-phase: dV = sqrt(3) * I * L * rho / A, with L = 2 * one-way length
   *   1-phase: dV = 2 * I * L * rho / A, with L = one-way length
   */
  function cableVoltageDrop(current, length, conductor, phases, size) {
    var rho = RESISTIVITY[conductor];
    if (phases === 3) {
      return Math.sqrt(3) * current * (2 * length) * rho / size;
    }
    return 2 * current * length * rho / size;
  }

  function sizeCableCore(params) {
    var current = params.current;
    var length = params.length;
    var conductor = params.conductor;
    var phases = params.phases;
    var voltage = params.voltage;
    var maxDropPercent = params.maxDropPercent;
    var rho = RESISTIVITY[conductor];
    var maxDropVolts = voltage * maxDropPercent / 100;

    var dropFactor = phases === 3
      ? Math.sqrt(3) * (2 * length) * rho
      : 2 * length * rho;
    var requiredArea = (current * dropFactor) / maxDropVolts;
    var dropStandard = nextStandard(requiredArea, STANDARD_CABLE_SIZES);

    var ampacitySize = null;
    for (var i = 0; i < STANDARD_CABLE_SIZES.length; i += 1) {
      var size = STANDARD_CABLE_SIZES[i];
      if (ampacityFor(size, conductor, phases) + 1e-9 >= current) {
        ampacitySize = size;
        break;
      }
    }

    var finalSize = null;
    if (dropStandard !== null && ampacitySize !== null) {
      finalSize = Math.max(dropStandard, ampacitySize);
    }

    var voltageDropV = finalSize === null ? null : cableVoltageDrop(current, length, conductor, phases, finalSize);
    var voltageDropPercent = voltageDropV === null ? null : (voltageDropV / voltage) * 100;
    var ampacityFinal = finalSize === null ? null : ampacityFor(finalSize, conductor, phases);

    return {
      requiredArea: requiredArea,
      dropStandard: dropStandard,
      ampacitySize: ampacitySize,
      finalSize: finalSize,
      voltageDropV: voltageDropV,
      voltageDropPercent: voltageDropPercent,
      ampacityFinal: ampacityFinal
    };
  }

  function sizeBusbarCore(params) {
    var current = params.current;
    var material = params.material;
    var density = CURRENT_DENSITY[material];
    var requiredArea = current / density;
    var bars = STANDARD_BUSBAR_SIZES.map(function (dim) {
      return {
        width: dim[0],
        thickness: dim[1],
        area: dim[0] * dim[1],
        ampacity: dim[0] * dim[1] * density
      };
    });
    var largest = bars[bars.length - 1];
    var parallel = Math.max(1, Math.ceil((requiredArea - 1e-9) / largest.area));
    var perBarNeed = requiredArea / parallel;
    var selected = null;
    for (var i = 0; i < bars.length; i += 1) {
      if (bars[i].area + 1e-9 >= perBarNeed) {
        selected = bars[i];
        break;
      }
    }
    if (!selected) selected = largest;

    var totalArea = selected.area * parallel;
    var totalAmpacity = totalArea * density;
    var configuration = parallel === 1
      ? selected.width + '×' + selected.thickness
      : formatPlain(parallel) + ' × (' + selected.width + '×' + selected.thickness + ')';

    return {
      density: density,
      requiredArea: requiredArea,
      selected: selected,
      parallel: parallel,
      totalArea: totalArea,
      totalAmpacity: totalAmpacity,
      configuration: configuration
    };
  }

  function suggestCapacitorSteps(requiredKvar) {
    // Nearest achievable sum: multiples of the smallest step (2.5 kvar).
    // At least one step is proposed whenever compensation is required.
    var unit = 2.5;
    var totalUnits = Math.max(1, Math.round(requiredKvar / unit));
    var remaining = totalUnits;
    var groups = [];
    var stepsDescending = [12, 10, 8, 6, 4, 2, 1]; // 30, 25, 20, 15, 10, 5, 2.5 kvar
    stepsDescending.forEach(function (units) {
      var count = Math.floor(remaining / units);
      if (count > 0) {
        groups.push({ size: units * unit, count: count });
        remaining -= count * units;
      }
    });
    var total = groups.reduce(function (sum, group) {
      return sum + group.size * group.count;
    }, 0);
    var text = groups.map(function (group) {
      return formatPlain(group.count) + '×' + formatPlain(group.size);
    }).join(' + ');
    return { groups: groups, total: total, text: text };
  }

  /* ---------------------------------------------------------------------
   * 1) Motor current
   * ------------------------------------------------------------------- */

  function motorCurrent(raw) {
    var input = raw || {};
    var errors = {};

    var powerKw = readPositive(errors, 'powerKw', input.powerKw);
    var voltage = readPositive(errors, 'voltage', input.voltage);
    var phases = readPhaseCount(errors, input.phases);
    var powerFactor = readFraction(errors, 'powerFactor', input.powerFactor, 'ضریب توان باید بیشتر از ۰ و حداکثر ۱ باشد.');
    var efficiency = readFraction(errors, 'efficiency', input.efficiency, 'بازده موتور باید بیشتر از ۰ و حداکثر ۱ باشد.');
    var startMethod = readEnum(errors, 'startMethod', input.startMethod, ['direct', 'starDelta', 'soft'], 'روش راه‌اندازی را انتخاب کنید.');

    if (Object.keys(errors).length > 0) return fail(errors);

    var phaseFactor = phases === 3 ? Math.sqrt(3) : 1;
    var ratedCurrent = (powerKw * 1000) / (phaseFactor * voltage * powerFactor * efficiency);

    var startInfo;
    if (startMethod === 'direct') {
      startInfo = { min: 5, max: 7, label: 'جریان راه‌اندازی مستقیم (5 تا 7 برابر)' };
    } else if (startMethod === 'starDelta') {
      startInfo = { min: 5 / 3, max: 7 / 3, label: 'جریان راه‌اندازی ستاره–مثلث (حدود 1.7 تا 2.3 برابر)' };
    } else {
      startInfo = { min: 2, max: 4, label: 'جریان راه‌اندازی نرم (حدود 2 تا 4 برابر)' };
    }
    var startMin = ratedCurrent * startInfo.min;
    var startMax = ratedCurrent * startInfo.max;

    var relayMin = ratedCurrent * 1.0;
    var relayMax = ratedCurrent * 1.25;

    var breakerLow = nextStandard(ratedCurrent * 1.25, MOTOR_BREAKER_RATINGS);
    var breakerHigh = nextStandard(ratedCurrent * 1.5, MOTOR_BREAKER_RATINGS);
    var breakerText;
    if (breakerLow !== null && breakerHigh !== null) {
      breakerText = rangeText(breakerLow, breakerHigh, formatPlain);
    } else {
      breakerText = 'بیش از 1,250';
    }

    var cable = sizeCableCore({
      current: ratedCurrent,
      length: FEEDER_DEFAULTS.length,
      conductor: FEEDER_DEFAULTS.conductor,
      phases: phases,
      voltage: voltage,
      maxDropPercent: FEEDER_DEFAULTS.maxDropPercent,
      installMethod: FEEDER_DEFAULTS.installMethod
    });
    var cableText = cable.finalSize !== null ? formatPlain(cable.finalSize) : 'بیش از 240';

    var warnings = [];
    if (breakerLow === null || breakerHigh === null) {
      warnings.push('جریان موتور از محدوده جدول کلیدهای حفاظتی موتور بیشتر است؛ رده بالاتر را از کاتالوگ سازنده انتخاب کنید.');
    }
    if (cable.finalSize === null) {
      warnings.push('با فرض‌های سایز کابل (20 متر، افت 3٪)، کابل استاندارد تا 240 میلی‌متر مربع کافی نیست؛ مسیر یا مقطع را بررسی کنید.');
    }

    var methodNote;
    if (startMethod === 'direct') {
      methodNote = 'راه‌اندازی مستقیم: جریان راه‌اندازی 5 تا 7 برابر جریان نامی در نظر گرفته شده است.';
    } else if (startMethod === 'starDelta') {
      methodNote = 'راه‌اندازی ستاره–مثلث: جریان راه‌اندازی حدود یک‌سوم حالت مستقیم (1.7 تا 2.3 برابر نامی) است.';
    } else {
      methodNote = 'راه‌انداز نرم: جریان راه‌اندازی معمولاً به 2 تا 4 برابر جریان نامی محدود می‌شود.';
    }

    var notes = [
      'جریان نامی از توان مکانیکی نامی روی پلاک موتور و رابطه ' + ltr(phases === 3 ? 'I = P×1000/(√3×V×cosφ×η)' : 'I = P×1000/(V×cosφ×η)') + ' محاسبه شده است.',
      methodNote + ' روش راه‌اندازی فقط روی نمایش جریان راه‌اندازی اثر دارد.',
      'رله اضافه‌بار حرارتی روی محدوده 1.0 تا 1.25 برابر جریان نامی پیشنهاد شده است.',
      'محدوده کلید حفاظت موتور (1.25 تا 1.5 برابر نامی) تقریبی است؛ کلید باید تنظیم حرارتی روی جریان نامی و آستانه مغناطیسی متناسب با روش راه‌اندازی داشته باشد.',
      'سایز کابل با فرض مس، طول 20 متر، حداکثر افت ولتاژ 3٪ و نصب در هوا و با همان منطق محاسبه‌گر کابل پیشنهاد شده است.'
    ];

    return makeResult('جریان موتور', {
      primary: { label: 'جریان نامی موتور', value: formatNum(ratedCurrent, 1), unit: 'A' },
      rows: [
        { label: startInfo.label, value: rangeText(startMin, startMax, function (v) { return formatNum(v, 1); }), unit: 'A' },
        { label: 'محدوده رله اضافه‌بار حرارتی (1.0–1.25 × In)', value: rangeText(relayMin, relayMax, function (v) { return formatNum(v, 1); }), unit: 'A' },
        { label: 'محدوده کلید حفاظت موتور (MPCB/MCCB)', value: breakerText, unit: 'A' },
        { label: 'سایز پیشنهادی کابل (مس، 3٪ افت، 20 متر)', value: cableText, unit: 'mm²' }
      ],
      notes: notes,
      warnings: warnings,
      values: {
        ratedCurrent: ratedCurrent,
        startCurrentMin: startMin,
        startCurrentMax: startMax,
        overloadRelayMin: relayMin,
        overloadRelayMax: relayMax,
        breakerRangeLow: breakerLow,
        breakerRangeHigh: breakerHigh,
        cableSize: cable.finalSize,
        cableVoltageDropPercent: cable.voltageDropPercent
      },
      summary: 'جریان نامی ' + formatNum(ratedCurrent, 1) + ' A؛ کابل ' + cableText + ' mm²'
    });
  }

  /* ---------------------------------------------------------------------
   * 2) Cable sizing
   * ------------------------------------------------------------------- */

  function cableSize(raw) {
    var input = raw || {};
    var errors = {};

    var current = readPositive(errors, 'current', input.current);
    var length = readPositive(errors, 'length', input.length);
    var conductor = readEnum(errors, 'conductor', input.conductor, ['copper', 'aluminum'], 'جنس هادی را انتخاب کنید.');
    var phases = readPhaseCount(errors, input.phases);
    var voltage = readPositive(errors, 'voltage', input.voltage);
    var maxDropPercent = readPositive(errors, 'maxDropPercent', input.maxDropPercent);
    var installMethod = readEnum(errors, 'installMethod', input.installMethod, ['air', 'conduit', 'buried'], 'روش نصب را انتخاب کنید.');

    if (maxDropPercent !== null && maxDropPercent > 20) {
      errors.maxDropPercent = 'درصد افت ولتاژ باید حداکثر 20 باشد.';
    }

    if (Object.keys(errors).length > 0) return fail(errors);

    var core = sizeCableCore({
      current: current,
      length: length,
      conductor: conductor,
      phases: phases,
      voltage: voltage,
      maxDropPercent: maxDropPercent,
      installMethod: installMethod
    });

    var warnings = [];
    if (core.dropStandard === null) {
      warnings.push('افت ولتاژ مجاز حتی با کابل 240 میلی‌متر مربع تأمین نمی‌شود؛ مسیر را کوتاه‌تر کنید یا مقطع/ولتاژ بالاتر را بررسی کنید.');
    } else if (core.ampacitySize === null) {
      warnings.push('ظرفیت حرارتی کابل‌های جدول برای این جریان کافی نیست؛ کابل بزرگ‌تر یا چند رشته موازی را از جدول سازنده بررسی کنید.');
    } else if (core.ampacitySize > core.dropStandard) {
      warnings.push('ظرفیت حرارتی (آمپاسیتی) به سایز بزرگ‌تری نیاز دارد: ' + formatPlain(core.ampacitySize) + ' میلی‌متر مربع به‌جای ' + formatPlain(core.dropStandard) + ' میلی‌متر مربع.');
    }

    var installationNote;
    if (installMethod === 'air') {
      installationNote = 'روش نصب: در هوا / روی سینی و پایه — آمپاسیتی داخلی برای 2 یا 3 هادی باردار در هوای آزاد تقریبی است.';
    } else if (installMethod === 'conduit') {
      installationNote = 'روش نصب: داخل لوله یا داکت — به دلیل دفع حرارت کمتر، ظرفیت واقعی می‌تواند کمتر از جدول در هوا باشد؛ جدول سازنده را بررسی کنید.';
    } else {
      installationNote = 'روش نصب: زیر زمین — ظرفیت و ضریب اصلاح خاک و دما باید از جدول سازنده بررسی شود.';
    }

    var notes = [
      'افت ولتاژ مقاومتی محاسبه شده است؛ راکتانس کابل و ضریب توان در این تخمین لحاظ نشده‌اند.',
      'آمپاسیتی از جدول داخلی تقریبی (مس، عایق PVC، 2–3 هادی باردار، در هوا) گرفته شده است؛ جدول سازنده و ضریب دمای محیط را بررسی کنید.',
      installationNote
    ];
    if (conductor === 'aluminum') {
      notes.push('برای هادی آلومینیومی، ظرفیت جریان تقریباً 0.78 ظرفیت کابل مسی معادل فرض شده است.');
    }

    var finalText = core.finalSize !== null ? formatPlain(core.finalSize) : 'بیش از 240';

    return makeResult('سایز کابل', {
      primary: { label: 'سایز پیشنهادی نهایی کابل', value: finalText, unit: 'mm²' },
      rows: [
        { label: 'سطح مقطع مورد نیاز (افت ولتاژ)', value: formatNum(core.requiredArea, 2), unit: 'mm²' },
        { label: 'سایز استاندارد طبق افت ولتاژ', value: core.dropStandard !== null ? formatPlain(core.dropStandard) : 'بیش از 240', unit: 'mm²' },
        { label: 'سایز استاندارد طبق آمپاسیتی', value: core.ampacitySize !== null ? formatPlain(core.ampacitySize) : 'بیش از 240', unit: 'mm²' },
        { label: 'افت ولتاژ با سایز نهایی', value: core.voltageDropPercent !== null ? formatNum(core.voltageDropPercent, 2) : '—', unit: '%' },
        { label: 'افت ولتاژ بر حسب ولت', value: core.voltageDropV !== null ? formatNum(core.voltageDropV, 1) : '—', unit: 'V' },
        { label: 'ظرفیت جریان مجاز سایز نهایی', value: core.ampacityFinal !== null ? formatNum(core.ampacityFinal, 1) : '—', unit: 'A' }
      ],
      notes: notes,
      warnings: warnings,
      values: {
        requiredArea: core.requiredArea,
        voltageDropStandardSize: core.dropStandard,
        ampacityStandardSize: core.ampacitySize,
        finalSize: core.finalSize,
        voltageDropV: core.voltageDropV,
        voltageDropPercent: core.voltageDropPercent,
        ampacityFinal: core.ampacityFinal
      },
      summary: 'کابل ' + finalText + ' mm²' + (core.voltageDropPercent !== null ? ' — افت ' + formatNum(core.voltageDropPercent, 2) + '٪' : '')
    });
  }

  /* ---------------------------------------------------------------------
   * 3) Power <-> current conversion
   * ------------------------------------------------------------------- */

  function powerCurrentConvert(raw) {
    var input = raw || {};
    var errors = {};

    var mode = readEnum(errors, 'mode', input.mode, ['kw', 'kva', 'amps'], 'نوع ورودی را انتخاب کنید.');
    var value = readPositive(errors, 'value', input.value);
    var voltage = readPositive(errors, 'voltage', input.voltage);
    var powerFactor = readFraction(errors, 'powerFactor', input.powerFactor, 'ضریب توان باید بیشتر از ۰ و حداکثر ۱ باشد.');
    var phases = readPhaseCount(errors, input.phases);

    if (Object.keys(errors).length > 0) return fail(errors);

    var kw;
    var kva;
    if (mode === 'kw') {
      kw = value;
      kva = kw / powerFactor;
    } else if (mode === 'kva') {
      kva = value;
      kw = kva * powerFactor;
    } else {
      kva = phases === 3 ? (Math.sqrt(3) * voltage * value) / 1000 : (voltage * value) / 1000;
      kw = kva * powerFactor;
    }
    var kvar = kva * Math.sqrt(Math.max(0, 1 - powerFactor * powerFactor));
    var current3 = (kva * 1000) / (Math.sqrt(3) * voltage);
    var current1 = (kva * 1000) / voltage;

    var rows;
    var primary;
    if (mode === 'amps') {
      primary = { label: 'توان مؤثر معادل', value: formatNum(kw, 1), unit: 'kW' };
      rows = [
        { label: 'توان ظاهری (S)', value: formatNum(kva, 1), unit: 'kVA' },
        { label: 'توان راکتیو (Q)', value: formatNum(kvar, 1), unit: 'kvar' },
        { label: 'جریان سه‌فاز معادل', value: formatNum(current3, 1), unit: 'A' },
        { label: 'جریان تک‌فاز معادل', value: formatNum(current1, 1), unit: 'A' }
      ];
    } else {
      var primaryCurrent = phases === 3 ? current3 : current1;
      primary = {
        label: phases === 3 ? 'جریان سه‌فاز' : 'جریان تک‌فاز',
        value: formatNum(primaryCurrent, 1),
        unit: 'A'
      };
      rows = [
        { label: 'توان مؤثر (P)', value: formatNum(kw, 1), unit: 'kW' },
        { label: 'توان ظاهری (S)', value: formatNum(kva, 1), unit: 'kVA' },
        { label: 'توان راکتیو (Q)', value: formatNum(kvar, 1), unit: 'kvar' }
      ];
      if (phases === 3) {
        rows.push({ label: 'جریان تک‌فاز معادل', value: formatNum(current1, 1), unit: 'A' });
      } else {
        rows.push({ label: 'جریان سه‌فاز معادل', value: formatNum(current3, 1), unit: 'A' });
      }
    }

    var notes = [
      'روابط: ' + ltr('S = P / cosφ') + '، ' + ltr('Q = √(S² − P²)') + '، ' + ltr('I3 = P×1000/(√3×V×cosφ)') + ' و ' + ltr('I1 = P×1000/(V×cosφ)') + '.',
      mode === 'amps'
        ? 'جریان ورودی بر اساس تعداد فاز انتخاب‌شده به توان ظاهری و مؤثر تبدیل شده است؛ هر دو جریان سه‌فاز و تک‌فاز برای همان توان و ولتاژ نمایش داده می‌شوند.'
        : 'جریان سه‌فاز و تک‌فاز هر دو برای همان توان ظاهری و ولتاژ داده‌شده محاسبه شده‌اند.'
    ];

    return makeResult('تبدیل توان و جریان', {
      primary: primary,
      rows: rows,
      notes: notes,
      values: {
        kw: kw,
        kva: kva,
        kvar: kvar,
        current3Phase: current3,
        current1Phase: current1
      },
      summary: primary.label + ' ' + primary.value + ' ' + primary.unit
    });
  }

  /* ---------------------------------------------------------------------
   * 4) Transformer
   * ------------------------------------------------------------------- */

  function transformer(raw) {
    var input = raw || {};
    var errors = {};

    var ratingKva = readPositive(errors, 'ratingKva', input.ratingKva);
    var primaryVoltage = readPositive(errors, 'primaryVoltage', input.primaryVoltage);
    var secondaryVoltage = readPositive(errors, 'secondaryVoltage', input.secondaryVoltage);

    if (Object.keys(errors).length > 0) return fail(errors);

    var primaryCurrent = (ratingKva * 1000) / (Math.sqrt(3) * primaryVoltage);
    var secondaryCurrent = (ratingKva * 1000) / (Math.sqrt(3) * secondaryVoltage);

    var breaker = nextStandard(secondaryCurrent, EXTENDED_BREAKER_RATINGS);
    var breakerText = breaker !== null ? formatPlain(breaker) : 'بیش از 6,300';

    var busbar = sizeBusbarCore({ current: secondaryCurrent, material: 'copper' });

    var warnings = [];
    if (breaker === null) {
      warnings.push('جریان ثانویه از محدوده جدول کلیدهای داخلی (تا 6300 آمپر) بیشتر است؛ رده کلید را از کاتالوگ سازنده انتخاب کنید.');
    }

    var notes = [
      'جریان‌های نامی برای ترانسفورماتور سه‌فاز از رابطه ' + ltr('I = S×1000/(√3×V)') + ' محاسبه شده‌اند.',
      'کلید اصلی سمت ثانویه بر اساس اولین رده استاندارد بزرگ‌تر یا مساوی جریان ثانویه انتخاب شده است؛ جریان هجومی و امپدانس ترانس در این تخمین لحاظ نشده‌اند.',
      'شینه خروجی تقریبی و بر پایه شینه مسی تخت با چگالی جریان 1.2 آمپر بر میلی‌متر مربع پیشنهاد شده است؛ جدول سازنده را بررسی کنید.'
    ];
    if (busbar.parallel > 1) {
      notes.push('برای شینه خروجی ' + formatPlain(busbar.parallel) + ' شینه موازی پیشنهاد شده است؛ توزیع یکنواخت جریان و فاصله شینه‌ها را در طراحی لحاظ کنید.');
    }

    return makeResult('ترانسفورماتور', {
      primary: { label: 'جریان نامی ثانویه (سمت فشار ضعیف)', value: formatNum(secondaryCurrent, 1), unit: 'A' },
      rows: [
        { label: 'جریان نامی اولیه (سمت فشار قوی)', value: formatNum(primaryCurrent, 1), unit: 'A' },
        { label: 'کلید اصلی پیشنهادی سمت ثانویه', value: breakerText, unit: 'A' },
        { label: 'پیشنهاد شینه خروجی (تقریبی، مس)', value: busbar.configuration, unit: 'mm' },
        { label: 'ظرفیت تقریبی شینه پیشنهادی', value: formatNum(busbar.totalAmpacity, 1), unit: 'A' }
      ],
      notes: notes,
      warnings: warnings,
      values: {
        primaryCurrent: primaryCurrent,
        secondaryCurrent: secondaryCurrent,
        breakerRating: breaker,
        busbarParallel: busbar.parallel,
        busbarWidth: busbar.selected.width,
        busbarThickness: busbar.selected.thickness,
        busbarTotalAmpacity: busbar.totalAmpacity
      },
      summary: 'جریان ثانویه ' + formatNum(secondaryCurrent, 1) + ' A؛ کلید ' + breakerText + ' A'
    });
  }

  /* ---------------------------------------------------------------------
   * 5) Power factor correction
   * ------------------------------------------------------------------- */

  function powerFactorCorrection(raw) {
    var input = raw || {};
    var errors = {};

    var activePowerKw = readPositive(errors, 'activePowerKw', input.activePowerKw);
    var currentPf = readFraction(errors, 'currentPf', input.currentPf, 'ضریب توان فعلی باید بیشتر از ۰ و حداکثر ۱ باشد.');
    var targetPf = readFraction(errors, 'targetPf', input.targetPf, 'ضریب توان هدف باید بیشتر از ۰ و حداکثر ۱ باشد.');
    var voltage = readPositive(errors, 'voltage', input.voltage);

    if (Object.keys(errors).length > 0) return fail(errors);

    var q1 = activePowerKw * Math.tan(Math.acos(currentPf));
    var q2 = activePowerKw * Math.tan(Math.acos(targetPf));

    // Already compensated (equal or lower target).
    if (targetPf <= currentPf) {
      var alreadyMessage = 'بار شما از قبل اصلاح شده است';
      return makeResult('اصلاح ضریب توان', {
        message: alreadyMessage,
        primary: { label: 'خازن مورد نیاز', value: formatNum(0, 1), unit: 'kvar' },
        rows: [
          { label: 'توان راکتیو فعلی (Q1)', value: formatNum(q1, 1), unit: 'kvar' },
          { label: 'توان راکتیو هدف (Q2)', value: formatNum(q2, 1), unit: 'kvar' },
          { label: 'ترکیب پله‌های خازنی', value: 'نیازی به خازن نیست', unit: '' },
          { label: 'جریان کل خازن', value: formatNum(0, 1), unit: 'A' }
        ],
        notes: [
          'ضریب توان هدف باید بزرگ‌تر از ضریب توان فعلی باشد تا خازن جدیدی پیشنهاد شود.',
          'جریان خازن برای بانک سه‌فاز و ولتاژ واردشده محاسبه می‌شود.'
        ],
        values: {
          currentKvar: q1,
          targetKvar: q2,
          requiredKvar: 0,
          suggestedKvar: 0,
          steps: [],
          currentA: 0,
          suggestedBankCurrentA: 0,
          alreadyCorrected: true
        },
        summary: alreadyMessage
      });
    }

    var requiredKvar = q1 - q2;
    var suggestion = suggestCapacitorSteps(requiredKvar);
    var capacitorCurrent = (requiredKvar * 1000) / (Math.sqrt(3) * voltage);
    var suggestedBankCurrent = (suggestion.total * 1000) / (Math.sqrt(3) * voltage);

    var notes = [
      'رابطه: ' + ltr('Qc = P × (tan(acos(cosφ1)) − tan(acos(cosφ2)))') + '؛ توان راکتیو فعلی و هدف از همین رابطه به دست آمده‌اند.',
      'ترکیب پله‌ها نزدیک‌ترین مجموع قابل ساخت از پله‌های استاندارد 2.5، 5، 10، 15، 20، 25 و 30 کیلووار است؛ ممکن است ظرفیت نصب‌شده کمی با Qc مورد نیاز تفاوت داشته باشد.',
      'جریان کل خازن برای بانک سه‌فاز و ولتاژ واردشده محاسبه شده است؛ در شبکه‌های دارای هارمونیک، راکتور دیتیون و جدول سازنده را بررسی کنید.'
    ];
    if (Math.abs(suggestion.total - requiredKvar) > 0.05) {
      notes.push('ظرفیت پیشنهادی ' + formatNum(suggestion.total, 1) + ' کیلووار است و جریان تقریبی بانک با این ظرفیت ' + formatNum(suggestedBankCurrent, 1) + ' آمپر می‌شود.');
    }

    return makeResult('اصلاح ضریب توان', {
      primary: { label: 'خازن مورد نیاز', value: formatNum(requiredKvar, 1), unit: 'kvar' },
      rows: [
        { label: 'توان راکتیو فعلی (Q1)', value: formatNum(q1, 1), unit: 'kvar' },
        { label: 'توان راکتیو هدف (Q2)', value: formatNum(q2, 1), unit: 'kvar' },
        { label: 'ترکیب پله‌های پیشنهادی', value: suggestion.text, unit: 'kvar' },
        { label: 'ظرفیت کل پله‌ها', value: formatNum(suggestion.total, 1), unit: 'kvar' },
        { label: 'جریان کل خازن (بر پایه Qc مورد نیاز)', value: formatNum(capacitorCurrent, 1), unit: 'A' }
      ],
      notes: notes,
      values: {
        currentKvar: q1,
        targetKvar: q2,
        requiredKvar: requiredKvar,
        suggestedKvar: suggestion.total,
        steps: suggestion.groups,
        stepText: suggestion.text,
        currentA: capacitorCurrent,
        suggestedBankCurrentA: suggestedBankCurrent,
        alreadyCorrected: false
      },
      summary: 'خازن ' + formatNum(requiredKvar, 1) + ' kvar؛ ترکیب ' + suggestion.text
    });
  }

  /* ---------------------------------------------------------------------
   * 6) Busbar sizing
   * ------------------------------------------------------------------- */

  function busbarSize(raw) {
    var input = raw || {};
    var errors = {};

    var current = readPositive(errors, 'current', input.current);
    var material = readEnum(errors, 'material', input.material, ['copper', 'aluminum'], 'جنس شینه را انتخاب کنید.');

    if (Object.keys(errors).length > 0) return fail(errors);

    var core = sizeBusbarCore({ current: current, material: material });
    var warnings = [];
    if (core.parallel > 1) {
      warnings.push('برای این جریان به ' + formatPlain(core.parallel) + ' شینه موازی نیاز است؛ توزیع یکنواخت جریان بین شینه‌ها و فاصله و تکیه‌گاه آن‌ها را در طراحی لحاظ کنید.');
    }

    var notes = [
      'چگالی جریان پیشنهادی: مس 1.2 و آلومینیوم 0.8 آمپر بر میلی‌متر مربع؛ مقداری محافظه‌کارانه برای شینه تخت داخل تابلو.',
      'دمای محیط، افزایش دمای داخل تابلو، کیفیت تهویه و پوشش سطح شینه بر ظرفیت مؤثر اثر دارند؛ جدول سازنده را بررسی کنید.',
      'ابعاد پیشنهادی به صورت عرض×ضخامت (میلی‌متر) نوشته شده است.'
    ];

    return makeResult('سایز شینه', {
      primary: { label: 'شینه پیشنهادی (عرض×ضخامت)', value: core.configuration, unit: 'mm' },
      rows: [
        { label: 'سطح مقطع مورد نیاز', value: formatNum(core.requiredArea, 1), unit: 'mm²' },
        { label: 'ابعاد هر شینه (عرض×ضخامت)', value: core.selected.width + '×' + core.selected.thickness, unit: 'mm' },
        { label: 'تعداد شینه موازی', value: formatPlain(core.parallel), unit: 'عدد' },
        { label: 'سطح مقطع کل', value: formatNum(core.totalArea, 1), unit: 'mm²' },
        { label: 'ظرفیت تقریبی جریان', value: formatNum(core.totalAmpacity, 1), unit: 'A' }
      ],
      notes: notes,
      warnings: warnings,
      values: {
        requiredArea: core.requiredArea,
        parallel: core.parallel,
        width: core.selected.width,
        thickness: core.selected.thickness,
        barArea: core.selected.area,
        totalArea: core.totalArea,
        totalAmpacity: core.totalAmpacity,
        configuration: core.configuration,
        density: core.density
      },
      summary: 'شینه ' + core.configuration + ' mm — ظرفیت تقریبی ' + formatNum(core.totalAmpacity, 1) + ' A'
    });
  }

  /* ---------------------------------------------------------------------
   * 7) Panel ventilation
   * ------------------------------------------------------------------- */

  function panelVentilation(raw) {
    var input = raw || {};
    var errors = {};

    var lossesW = readPositive(errors, 'lossesW', input.lossesW);
    var ambientC = readPositive(errors, 'ambientC', input.ambientC);
    var maxInternalC = readPositive(errors, 'maxInternalC', input.maxInternalC);
    var heightCm = readPositive(errors, 'heightCm', input.heightCm);
    var widthCm = readPositive(errors, 'widthCm', input.widthCm);
    var depthCm = readPositive(errors, 'depthCm', input.depthCm);

    if (ambientC !== null && maxInternalC !== null && maxInternalC <= ambientC) {
      errors.maxInternalC = 'دمای مجاز داخل باید بیشتر از دمای محیط باشد.';
    }
    if (Object.keys(errors).length > 0) return fail(errors);

    var heightM = heightCm / 100;
    var widthM = widthCm / 100;
    var depthM = depthCm / 100;

    var surfaceArea = 1.8 * heightM * (widthM + depthM) + 1.4 * widthM * depthM; // m2
    var tempWithoutFan = ambientC + lossesW / (NATURAL_HEAT_TRANSFER * surfaceArea);
    var deltaT = maxInternalC - ambientC; // K (same magnitude as °C difference)
    var airflow = (lossesW * 3600) / (AIR_DENSITY * AIR_CP * deltaT); // m3/h

    var needsFan = tempWithoutFan > maxInternalC;
    var fanMin = null;
    var fanMax = null;
    for (var i = 0; i < FAN_AIRFLOWS.length; i += 1) {
      if (FAN_AIRFLOWS[i] + 1e-9 >= airflow) { fanMin = FAN_AIRFLOWS[i]; break; }
    }
    for (var j = 0; j < FAN_AIRFLOWS.length; j += 1) {
      if (FAN_AIRFLOWS[j] + 1e-9 >= airflow * 1.3) { fanMax = FAN_AIRFLOWS[j]; break; }
    }
    if (fanMin !== null && fanMax === null) fanMax = FAN_AIRFLOWS[FAN_AIRFLOWS.length - 1];
    if (fanMax !== null && fanMax < fanMin) fanMax = fanMin;

    var fanText;
    if (fanMin === null) {
      fanText = 'بیش از ' + formatNum(FAN_AIRFLOWS[FAN_AIRFLOWS.length - 1], 0);
    } else {
      fanText = rangeText(fanMin, fanMax, function (v) { return formatNum(v, 0); });
    }

    var acRecommended = needsFan && (
      lossesW >= 1000 ||
      airflow > 1000 ||
      (tempWithoutFan - maxInternalC) >= 15
    );

    var statusText;
    if (acRecommended) {
      statusText = 'کولر تابلویی توصیه می‌شود';
    } else if (needsFan) {
      statusText = 'فن فیلتردار';
    } else {
      statusText = 'تهویه طبیعی کافی است';
    }

    var warnings = [];
    if (acRecommended) {
      warnings.push('با این تلفات، استفاده از کولر تابلویی (Panel Air Conditioner) به‌جای فن فیلتردار پیشنهاد می‌شود.');
    }
    if (fanMin === null) {
      warnings.push('دبی مورد نیاز از محدوده فن‌های متداول جدول بیشتر است؛ از کولر تابلویی یا چند فن موازی استفاده کنید.');
    }

    var notes = [
      'نتیجه تقریبی است: مساحت مؤثر سطح تابلو ' + ltr('A = 1.8×H×(W+D) + 1.4×W×D') + ' (بر حسب متر) و ضریب انتقال حرارت طبیعی ' + ltr('5.5 W/m²K') + ' فرض شده است.',
      'دبی هوا با ' + ltr('Q = P×3600/(1.2×1005×ΔT)') + ' محاسبه شده و فرض می‌کند کل تلفات توسط هوا خارج شود؛ در عمل بخشی از گرما از بدنه تابلو دفع می‌شود.',
      'فن فیلتردار را با دبی اسمی و ضریب کاهش فیلتر انتخاب کنید و ورودی و خروجی هوا را با فاصله مناسب قرار دهید.',
      'تلفات را با جمع توان تلفاتی تجهیزات (کلیدها، کنتاکتورها، درایوها، شینه‌ها و ترانس‌ها) تخمین بزنید.'
    ];
    if (!needsFan) {
      notes.unshift('دمای تخمینی بدون فن از حد مجاز کمتر است؛ تهویه طبیعی کافی به نظر می‌رسد و دبی محاسبه‌شده محافظه‌کارانه است.');
    }

    return makeResult('تهویه تابلو', {
      primary: { label: 'دبی هوای تقریبی مورد نیاز', value: formatNum(airflow, 1), unit: 'm³/h' },
      rows: [
        { label: 'مساحت مؤثر سطح تابلو', value: formatNum(surfaceArea, 2), unit: 'm²' },
        { label: 'دمای تخمینی داخل بدون فن', value: formatNum(tempWithoutFan, 1), unit: '°C', tone: needsFan ? 'warn' : 'good' },
        { label: 'حد مجاز افزایش دما (ΔT)', value: formatNum(deltaT, 1), unit: 'K' },
        { label: 'محدوده فن پیشنهادی (دبی اسمی)', value: fanText, unit: 'm³/h' },
        { label: 'وضعیت خنک‌سازی', value: statusText, unit: '', tone: acRecommended ? 'warn' : '' }
      ],
      notes: notes,
      warnings: warnings,
      values: {
        surfaceArea: surfaceArea,
        tempWithoutFan: tempWithoutFan,
        deltaT: deltaT,
        airflow: airflow,
        fanMin: fanMin,
        fanMax: fanMax,
        needsFan: needsFan,
        acRecommended: acRecommended
      },
      summary: 'دبی تقریبی ' + formatNum(airflow, 1) + ' m³/h؛ ' + statusText
    });
  }

  /* ---------------------------------------------------------------------
   * 8) Main breaker selection
   * ------------------------------------------------------------------- */

  function mainBreaker(raw) {
    var input = raw || {};
    var errors = {};

    var inputMode = readEnum(errors, 'inputMode', input.inputMode, ['current', 'kw'], 'نوع ورودی را انتخاب کنید.');
    var value = readPositive(errors, 'value', input.value);
    var voltage = readPositive(errors, 'voltage', input.voltage);
    var phases = readPhaseCount(errors, input.phases);
    var powerFactor = null;
    if (inputMode === 'kw') {
      var pfRaw = input.powerFactor === undefined ? 0.85 : input.powerFactor;
      powerFactor = readFraction(errors, 'powerFactor', pfRaw, 'ضریب توان باید بیشتر از ۰ و حداکثر ۱ باشد.');
    }
    var shortCircuitKa = readOptionalPositive(errors, 'shortCircuitKa', input.shortCircuitKa);

    if (Object.keys(errors).length > 0) return fail(errors);

    var currentA;
    if (inputMode === 'current') {
      currentA = value;
    } else if (phases === 3) {
      currentA = (value * 1000) / (Math.sqrt(3) * voltage * powerFactor);
    } else {
      currentA = (value * 1000) / (voltage * powerFactor);
    }

    var breaker = nextStandard(currentA, STANDARD_BREAKER_RATINGS);
    var breakerText = breaker !== null ? formatPlain(breaker) : 'بیش از 630';

    var altLabel;
    var altRating;
    var altText;
    if (currentA <= 63) {
      altLabel = 'کلید مینیاتوری پیشنهادی (MCB)';
      altRating = nextStandard(currentA, MCB_RATINGS);
      altText = altRating !== null ? formatPlain(altRating) : 'بیش از 63';
    } else {
      altLabel = 'فیوز NH پیشنهادی';
      altRating = nextStandard(currentA, NH_FUSE_RATINGS);
      altText = altRating !== null ? formatPlain(altRating) : 'بیش از 1,250';
    }

    var cable = sizeCableCore({
      current: currentA,
      length: FEEDER_DEFAULTS.length,
      conductor: FEEDER_DEFAULTS.conductor,
      phases: phases,
      voltage: voltage,
      maxDropPercent: FEEDER_DEFAULTS.maxDropPercent,
      installMethod: FEEDER_DEFAULTS.installMethod
    });
    var cableText = cable.finalSize !== null ? formatPlain(cable.finalSize) : 'بیش از 240';

    var warnings = [];
    if (breaker === null) {
      warnings.push('جریان کل از محدوده جدول کلیدهای MCCB (تا 630 آمپر) بیشتر است؛ از کلید هوایی (ACB) یا تقسیم بار استفاده کنید.');
    }
    if (altRating === null) {
      warnings.push('جریان از محدوده جدول فیوز NH (تا 1250 آمپر) بیشتر است؛ رده بالاتر را از کاتالوگ سازنده انتخاب کنید.');
    }
    if (cable.finalSize === null) {
      warnings.push('با فرض‌های کابل ورودی (مس، 20 متر، افت 3٪)، کابل استاندارد تا 240 میلی‌متر مربع کافی نیست؛ مسیر یا مقطع را بررسی کنید.');
    }

    var rows = [
      { label: 'جریان کل تابلو', value: formatNum(currentA, 1), unit: 'A' },
      { label: altLabel, value: altText, unit: 'A' },
      { label: 'سایز کابل ورودی (مس، 20 متر، 3٪ افت)', value: cableText, unit: 'mm²' }
    ];
    if (shortCircuitKa !== null) {
      rows.push({ label: 'سطح اتصال کوتاه شبکه (اطلاعاتی)', value: formatNum(shortCircuitKa, 1), unit: 'kA' });
    }

    var notes = [
      'کلید اصلی بر اساس اولین رده استاندارد بزرگ‌تر یا مساوی جریان کل انتخاب شده است؛ برای بار پیوسته یا توسعه آینده حاشیه 20 تا 25 درصد را بررسی کنید.',
      'کلید مینیاتوری (تا 63 آمپر) یا فیوز NH (برای جریان‌های بالاتر) جایگزین تقریبی است و هماهنگی حفاظتی با feeders باید بررسی شود.',
      'سایز کابل ورودی با فرض مس، طول 20 متر، حداکثر افت ولتاژ 3٪ و نصب در هوا و با همان منطق محاسبه‌گر کابل پیشنهاد شده است.'
    ];
    if (inputMode === 'kw') {
      notes.unshift('برای تبدیل توان به جریان، ضریب توان واردشده در نظر گرفته شده است.');
    }
    if (shortCircuitKa !== null) {
      notes.push('سطح اتصال کوتاه فقط اطلاعاتی است؛ کلید انتخابی باید قدرت قطع (Icu) حداقل برابر آن را داشته باشد و در انتخاب رده کلید لحاظ نشده است.');
    }

    return makeResult('انتخاب کلید اصلی', {
      primary: { label: 'کلید اصلی پیشنهادی (MCCB)', value: breakerText, unit: 'A' },
      rows: rows,
      notes: notes,
      warnings: warnings,
      values: {
        currentA: currentA,
        breakerRating: breaker,
        alternativeRating: altRating,
        alternativeType: currentA <= 63 ? 'MCB' : 'NH',
        incomingCableSize: cable.finalSize,
        incomingCableVoltageDropPercent: cable.voltageDropPercent,
        shortCircuitKa: shortCircuitKa
      },
      summary: 'کلید ' + breakerText + ' A؛ ' + altLabel.replace(' پیشنهادی', '') + ' ' + altText + ' A؛ کابل ' + cableText + ' mm²'
    });
  }

  /* ---------------------------------------------------------------------
   * Dispatcher and exports
   * ------------------------------------------------------------------- */

  var FUNCTIONS = Object.freeze({
    motorCurrent: motorCurrent,
    cableSize: cableSize,
    powerCurrentConvert: powerCurrentConvert,
    transformer: transformer,
    powerFactorCorrection: powerFactorCorrection,
    busbarSize: busbarSize,
    panelVentilation: panelVentilation,
    mainBreaker: mainBreaker
  });

  function calculate(name, inputs) {
    var fn = FUNCTIONS[name];
    if (!fn) {
      return { ok: false, errors: {}, message: 'محاسبه‌گر مورد نظر پیدا نشد.' };
    }
    return fn(inputs || {});
  }

  return {
    calculate: calculate,
    functions: FUNCTIONS,
    motorCurrent: motorCurrent,
    cableSize: cableSize,
    powerCurrentConvert: powerCurrentConvert,
    transformer: transformer,
    powerFactorCorrection: powerFactorCorrection,
    busbarSize: busbarSize,
    panelVentilation: panelVentilation,
    mainBreaker: mainBreaker,

    getAmpacityTable: getAmpacityTable,
    ampacityFor: ampacityFor,
    suggestCapacitorSteps: suggestCapacitorSteps,

    parseNumber: parseNumber,
    formatNum: formatNum,
    formatPlain: formatPlain,
    nextStandard: nextStandard,

    STANDARD_CABLE_SIZES: STANDARD_CABLE_SIZES,
    STANDARD_BREAKER_RATINGS: STANDARD_BREAKER_RATINGS,
    EXTENDED_BREAKER_RATINGS: EXTENDED_BREAKER_RATINGS,
    MOTOR_BREAKER_RATINGS: MOTOR_BREAKER_RATINGS,
    STANDARD_BUSBAR_SIZES: STANDARD_BUSBAR_SIZES,
    STANDARD_CAPACITOR_STEPS: STANDARD_CAPACITOR_STEPS,
    FAN_AIRFLOWS: FAN_AIRFLOWS,
    RESISTIVITY: RESISTIVITY,
    CURRENT_DENSITY: CURRENT_DENSITY,
    AMPACITY_COPPER_PVC: AMPACITY_COPPER_PVC,
    DISCLAIMER: FORMULA_NOTE
  };
});
