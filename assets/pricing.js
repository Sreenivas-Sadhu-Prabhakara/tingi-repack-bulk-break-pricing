/* tingi-repack-bulk-break-pricing — the engine. Pure functions: no DOM, no storage, no network.
 *
 * What it computes, and nothing else:
 *   - the true cost of ONE repack unit when a bulk pack is broken, in exact integer minor units
 *     (paise / centavos) — never binary floats;
 *   - the quantity actually left to sell after the shop's OWN wastage figure, and how many whole
 *     units that yields, with the leftover reported rather than hidden;
 *   - the price the owner would have to charge to hit a target margin — as an exact fraction;
 *   - the prices that can actually be CHARGED, i.e. whole multiples of the smallest chargeable
 *     increment, immediately below and above that fraction, with the margin at each.
 *
 * Two rules this engine will not break:
 *   1. It never rounds a price to a chargeable coin and then reports the target margin as earned.
 *      The margin reported for a price is always the margin computed FROM that price.
 *   2. With no wastage figure entered it computes the IDEAL case and says so (`ideal: true`).
 *      An ideal figure is never presented as the real per-unit cost.
 *
 * Nothing here is seeded from recall: wastage, the smallest chargeable increment, the target
 * margin and every cost are the operator's own numbers.
 *
 * Loaded as a browser global (window.TingiPricing) and as a CommonJS module for node --test.
 */
(function (root) {
  "use strict";

  /* ---- limits -------------------------------------------------------------------
     Every multiplication below goes through imul(), which refuses to return a product
     JavaScript cannot hold exactly. A silently truncated product would produce a
     confident wrong price, which is the one failure mode this tool exists to prevent. */
  function imul(a, b) {
    var r = a * b;
    if (!Number.isSafeInteger(r)) {
      throw new RangeError("These numbers are too large for this tool to hold exactly. " +
        "Work in a bigger unit (kg instead of mg) or split the buy.");
    }
    return r;
  }
  function divFloor(a, b) { return Math.floor(a / b); }
  function divCeil(a, b) { return Math.floor((a + b - 1) / b); }

  var POW10 = [1, 10, 100, 1000, 10000, 100000, 1000000];

  /* ---- currencies ----------------------------------------------------------------
     Both markets use a 2-decimal minor unit. The smallest CHARGEABLE increment is NOT
     here: it differs between markets and changes over time, so it is the operator's
     parameter and this tool ships no value for it. */
  var CURRENCIES = {
    INR: { id: "INR", symbol: "₹", minorName: "paise", minorOne: "paisa", group: "indian",  market: "India" },
    PHP: { id: "PHP", symbol: "₱", minorName: "centavos", minorOne: "centavo", group: "western", market: "Philippines" }
  };
  function currency(id) { return Object.prototype.hasOwnProperty.call(CURRENCIES, id) ? CURRENCIES[id] : null; }

  /* ---- units ---------------------------------------------------------------------
     Base units are integers so quantity arithmetic is exact: mass in milligrams, volume
     in microlitres, count in pieces. `factor` converts one entered unit into base units.
     A bulk pack and its repack unit must be of the same `kind`; mixing them is an error,
     not a conversion this tool invents. */
  var UNITS = [
    { id: "g",  symbol: "g",   name: "gram",       kind: "mass",   factor: 1000,    dp: 3 },
    { id: "kg", symbol: "kg",  name: "kilogram",   kind: "mass",   factor: 1000000, dp: 3 },
    { id: "ml", symbol: "ml",  name: "millilitre", kind: "volume", factor: 1000,    dp: 3 },
    { id: "l",  symbol: "l",   name: "litre",      kind: "volume", factor: 1000000, dp: 3 },
    { id: "pc", symbol: "pcs", name: "pieces",     kind: "count",  factor: 1,       dp: 0 }
  ];
  var KIND_BASE = { mass: "mg", volume: "µl", count: "pieces" };
  var KIND_NAME = { mass: "weight", volume: "volume", count: "number" };
  function unit(id) { for (var i = 0; i < UNITS.length; i++) if (UNITS[i].id === id) return UNITS[i]; return null; }

  /* ---- the label layout — THIS TOOL'S OWN, in exactly one place --------------------
     Millimetres of printed output. This is a working shelf/counter label, NOT a
     prescribed declaration and NOT a net-quantity declaration under any enactment.
     It lives here so that when you check it against the rules that apply to you, you
     correct it once. See LAW below and the README. */
  var LABEL = {
    note: "This tool's own working label layout. Not a prescribed form and not a declaration.",
    widthMm: 50, heightMm: 30, paddingMm: 2.5, gapMm: 2,
    ruleBarMm: 50,          // printed calibration bar: measure it to confirm the print scale
    minMm: 20, maxMm: 120
  };

  /* ---- the enactments, by name, asserted about nothing -----------------------------
     Named here and nowhere else. This tool does NOT decide whether, or from what point,
     any of them applies to a shop that breaks bulk — that is a question for the rules
     themselves and for your Legal Metrology / DTI office. No rule number, sub-rule,
     schedule, character height, tolerance or penalty appears anywhere in this tool. */
  var LAW = {
    in: ["The Legal Metrology Act, 2009", "The Legal Metrology (Packaged Commodities) Rules, 2011"],
    ph: ["Republic Act No. 7394, the Consumer Act of the Philippines"],
    sibling: {
      slug: "lmpc-packaged-commodity-declaration",
      url: "https://sreenivas-sadhu-prabhakara.github.io/lmpc-packaged-commodity-declaration/",
      title: "LMPC packaged-commodity declaration & registration helper"
    }
  };

  /* ---- exact decimal parsing -------------------------------------------------------
     Text -> integer minor units at `dp` decimal places, by string surgery, so "1,200.07"
     is exactly 120007 at dp 2 and never 120006.99...
     Returns { minor, empty, error }; exactly one of the three is meaningful. */
  function parseMinor(text, dp) {
    var raw = String(text == null ? "" : text).trim();
    var s = raw.replace(/[,\s₹₱]/g, "");
    if (s === "") return { minor: null, empty: true, error: null };
    if (!/^\d+(\.\d+)?$/.test(s)) {
      return { minor: null, empty: false, error: "“" + raw + "” is not a number. Digits only, no minus sign." };
    }
    var parts = s.split(".");
    var frac = parts[1] || "";
    if (frac.length > dp) {
      return { minor: null, empty: false,
        error: "“" + raw + "” has more than " + dp + " decimal place" + (dp === 1 ? "" : "s") + "." };
    }
    var digits = (parts[0] + (frac + "0000000000").slice(0, dp)).replace(/^0+(?=\d)/, "");
    if (digits.length > 14) return { minor: null, empty: false, error: "“" + raw + "” is too large to hold exactly." };
    return { minor: parseInt(digits, 10), empty: false, error: null };
  }

  /* Whole count (packs, copies). Returns { n, empty, error }. */
  function parseCount(text) {
    var raw = String(text == null ? "" : text).trim();
    if (raw === "") return { n: null, empty: true, error: null };
    if (!/^\d+$/.test(raw)) return { n: null, empty: false, error: "“" + raw + "” is not a whole number." };
    var n = parseInt(raw, 10);
    if (n > 1000000) return { n: null, empty: false, error: "“" + raw + "” is more packs than this tool will work with." };
    return { n: n, empty: false, error: null };
  }

  /* Integer minor units -> decimal string at dp places, trailing zeros kept. */
  function formatMinor(minor, dp) {
    if (minor == null) return "";
    var neg = minor < 0, s = String(Math.abs(minor));
    if (dp === 0) return (neg ? "-" : "") + s;
    while (s.length <= dp) s = "0" + s;
    return (neg ? "-" : "") + s.slice(0, s.length - dp) + "." + s.slice(s.length - dp);
  }

  /* 1,23,456.78 — Indian digit grouping (INR); plain thousands for PHP. */
  function groupDigits(intPart, style) {
    var s = String(intPart);
    if (style !== "indian") return s.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
    if (s.length <= 3) return s;
    var head = s.slice(0, s.length - 3), tail = s.slice(s.length - 3), out = "";
    while (head.length > 2) { out = "," + head.slice(head.length - 2) + out; head = head.slice(0, head.length - 2); }
    return head + out + "," + tail;
  }

  /* Integer minor units -> "₹1,234.50". `extraDp` extra decimals for a sub-paisa figure. */
  function money(minor, cur, extraDp) {
    if (minor == null) return "";
    var dp = 2 + (extraDp || 0);
    var s = formatMinor(minor, dp), neg = s.charAt(0) === "-";
    if (neg) s = s.slice(1);
    var p = s.split(".");
    return (neg ? "-" : "") + cur.symbol + groupDigits(p[0], cur.group) + "." + p[1];
  }

  /* An exact fraction of minor units (numer/denom) as money with `extraDp` extra decimals.
     A trailing "…" means the decimal does not terminate there — the value shown is cut, not
     rounded, so it never reads as exact when it is not. */
  function moneyExact(numer, denom, cur, extraDp) {
    var neg = numer < 0, n = Math.abs(numer);
    var scaled = imul(n, POW10[extraDp || 0]);
    var q = divFloor(scaled, denom), rem = scaled - imul(q, denom);
    return (neg ? "-" : "") + money(q, cur, extraDp) + (rem ? "…" : "");
  }

  /* (numer/denom) as a percentage in hundredths of a percent, half away from zero.
     ROUNDING RULE for every percentage this tool shows: half away from zero, 2 decimals. */
  function pctMinor(numer, denom) {
    if (denom === 0) return null;
    var neg = numer < 0, n = imul(Math.abs(numer), 10000);
    var q = divFloor(n, denom), rem = n - imul(q, denom);
    if (rem * 2 >= denom) q += 1;
    return neg ? -q : q;
  }
  function fmtPct(pm) { return pm == null ? "—" : formatMinor(pm, 2) + "%"; }

  /* Quantity text + unit id -> exact integer base units. Returns { base, unit, empty, error }. */
  function parseQuantity(text, unitId) {
    var u = unit(unitId);
    if (!u) return { base: null, unit: null, empty: false, error: "Unknown unit “" + String(unitId) + "”. Pick one from the list." };
    var p = parseMinor(text, u.dp);
    if (p.error) return { base: null, unit: u, empty: false, error: p.error };
    if (p.empty) return { base: null, unit: u, empty: true, error: null };
    var scale = u.factor / POW10[u.dp];
    return { base: imul(p.minor, scale), unit: u, empty: false, error: null };
  }

  /* Base units -> a readable quantity in `u`, cut (never rounded up) at u.dp decimals,
     with "…" when the cut loses something. */
  function formatBase(base, u) {
    if (base == null) return "";
    var scale = u.factor / POW10[u.dp];
    var q = divFloor(base, scale), rem = base - imul(q, scale);
    return formatMinor(q, u.dp).replace(/(\.\d*?)0+$/, "$1").replace(/\.$/, "") +
      (rem ? "…" : "") + " " + u.symbol;
  }

  /* ---- the computation -------------------------------------------------------------
     One call, one result. Fatal problems land in `errors` and nothing downstream is
     reported as if it had been computed — a failure never looks like a success.

     Order matters, and it is the order a shop actually works in:
       quantity acquired -> wastage -> whole units -> cost of those units -> price.
     Wastage is applied to the QUANTITY acquired, not to the money, because that is where
     it happens: spillage, weighing loss and short fills reduce what there is to sell.
     Rounding rules, all of them stated in the UI too:
       - saleable quantity after wastage: cut down (you cannot sell the fraction);
       - whole units: cut down, with the leftover reported;
       - cost per unit: rounded UP to the next minor unit, because a cost rounded down
         is margin quietly given away. The exact fraction is always shown beside it;
       - percentages: half away from zero, 2 decimals. */
  function compute(input) {
    var cur = currency(input.currency);
    var out = {
      ok: false, errors: [], ideal: false, currency: cur,
      quantity: null, cost: null, target: null, ladder: [], ceiling: null, derivation: []
    };
    if (!cur) { out.errors.push("Unknown currency “" + String(input.currency) + "”."); return out; }
    try { return computeInner(input, cur, out); }
    catch (e) {
      if (e instanceof RangeError) { out.errors.push(e.message); return out; }
      throw e;
    }
  }

  function computeInner(input, cur, out) {
    var E = out.errors;

    /* --- what was bought --- */
    var pack = parseQuantity(input.packQty, input.packUnit);
    if (pack.error) E.push("Bulk pack size: " + pack.error);
    else if (pack.empty) E.push("Enter the size of one bulk pack.");
    else if (pack.base <= 0) E.push("A bulk pack of zero has nothing to break.");

    var paid = parseCount(input.paidPacks);
    if (paid.error) E.push("Packs paid for: " + paid.error);
    else if (paid.empty || paid.n < 1) E.push("Enter how many bulk packs you paid for (at least 1).");

    var free = parseCount(input.freePacks);
    if (free.error) E.push("Free packs: " + free.error);
    var freeN = (free.empty || free.error) ? 0 : free.n;

    var bulk = parseMinor(input.bulkCost, 2);
    if (bulk.error) E.push("Bulk cost: " + bulk.error);
    else if (bulk.empty) E.push("Enter what you actually paid for the bulk buy.");
    else if (bulk.minor <= 0) E.push("A bulk cost of zero gives no cost to recover — enter what you paid.");

    var oneOff = parseMinor(input.oneOff, 2);
    if (oneOff.error) E.push("One-off cost: " + oneOff.error);
    var oneOffMinor = (oneOff.empty || oneOff.error) ? 0 : oneOff.minor;

    var packaging = parseMinor(input.packaging, 2);
    if (packaging.error) E.push("Packaging per unit: " + packaging.error);
    var packagingEach = (packaging.empty || packaging.error) ? 0 : packaging.minor;

    /* --- what it is broken into --- */
    var rep = parseQuantity(input.repackQty, input.repackUnit);
    if (rep.error) E.push("Repack unit: " + rep.error);
    else if (rep.empty) E.push("Enter the size of one repack (tingi) unit.");
    else if (rep.base <= 0) E.push("A repack unit of zero cannot be priced.");
    if (pack.unit && rep.unit && pack.unit.kind !== rep.unit.kind) {
      E.push("A pack measured by " + KIND_NAME[pack.unit.kind] + " (" + pack.unit.symbol +
        ") cannot be broken into units measured by " + KIND_NAME[rep.unit.kind] + " (" + rep.unit.symbol +
        "). This tool will not convert between them — enter both in the same kind of unit.");
    }

    /* --- wastage: the shop's own figure, never seeded --- */
    var wastageText = String(input.wastage == null ? "" : input.wastage).trim();
    var wast = parseMinor(wastageText, 2);
    if (wast.error) E.push("Wastage: " + wast.error);
    else if (!wast.empty && wast.minor >= 10000) {
      E.push("A wastage of 100% or more leaves nothing to sell. Enter the share you actually lose.");
    }
    var ideal = wast.empty && !wast.error;
    var wPct = ideal ? 0 : (wast.error ? 0 : wast.minor);
    out.ideal = ideal;

    if (E.length) return out;

    /* --- quantity: acquired -> saleable -> whole units --- */
    var packs = paid.n + freeN;
    var acquired = imul(packs, pack.base);
    var saleable = wPct === 0 ? acquired : divFloor(imul(acquired, 10000 - wPct), 10000);
    var wasted = acquired - saleable;
    var units = divFloor(saleable, rep.base);
    var leftover = saleable - imul(units, rep.base);

    if (units < 1) {
      E.push("No whole repack unit comes out of this. After wastage you have " + formatBase(saleable, rep.unit) +
        ", which is less than one unit of " + formatBase(rep.base, rep.unit) +
        ". Nothing below is computed.");
      return out;
    }

    out.quantity = {
      packsPaid: paid.n, packsFree: freeN, packsTotal: packs,
      packBase: pack.base, packUnit: pack.unit,
      repackBase: rep.base, repackUnit: rep.unit,
      acquired: acquired, saleable: saleable, wasted: wasted,
      wastagePctMinor: ideal ? null : wPct,
      units: units, leftover: leftover,
      leftoverUnitFraction: pctMinor(leftover, rep.base)
    };

    /* --- cost of one unit --- */
    var packagingTotal = imul(packagingEach, units);
    var total = bulk.minor + oneOffMinor + packagingTotal;
    var perUnitCeil = divCeil(total, units);
    var residue = imul(perUnitCeil, units) - total;

    out.cost = {
      bulkMinor: bulk.minor,
      oneOffMinor: oneOffMinor,
      packagingEachMinor: packagingEach,
      packagingTotalMinor: packagingTotal,
      totalMinor: total,
      perPackEffectiveNum: bulk.minor, perPackEffectiveDen: packs,
      perUnitNum: total, perUnitDen: units,
      perUnitCeilMinor: perUnitCeil,
      residueMinor: residue,
      freeGoodsSavedNum: freeN === 0 ? 0 : imul(bulk.minor, freeN),
      freeGoodsSavedDen: paid.n
    };

    /* --- price points --- */
    var incP = parseMinor(input.increment, 2);
    if (incP.error) { E.push("Smallest chargeable increment: " + incP.error); return out; }
    if (incP.empty || incP.minor <= 0) {
      out.ok = true;
      out.priceBlocked = "Set the smallest amount you can actually charge before any price is suggested. " +
        "Without it there is no such thing as an achievable price point, and this tool will not pick one for you.";
      pushDerivation(out, cur, null);
      return out;
    }
    var inc = incP.minor;

    var basis = input.basis === "markup" ? "markup" : "margin";
    var tgt = parseMinor(input.target, 2);
    if (tgt.error) { E.push("Target margin: " + tgt.error); return out; }
    if (!tgt.empty && basis === "margin" && tgt.minor >= 10000) {
      E.push("A margin of 100% or more ON THE SELLING PRICE would mean the goods cost nothing. " +
        "Either lower it, or switch to mark-up on cost, where a figure above 100% is ordinary.");
      return out;
    }

    var ceilP = parseMinor(input.ceiling, 2);
    if (ceilP.error) { E.push("Most the customer will pay: " + ceilP.error); return out; }

    /* Break-even: the lowest chargeable multiple that does not sell at a loss. */
    var beK = divCeil(total, imul(units, inc));
    var breakEven = imul(beK, inc);

    /* The price the target asks for, as an exact fraction of minor units. */
    var reqNum = null, reqDen = null;
    if (!tgt.empty) {
      if (basis === "margin") { reqNum = imul(total, 10000); reqDen = imul(units, 10000 - tgt.minor); }
      else { reqNum = imul(total, 10000 + tgt.minor); reqDen = imul(units, 10000); }
    }

    var below = null, above = null, exact = false;
    if (reqNum != null) {
      var step = imul(reqDen, inc);
      var k = divFloor(reqNum, step);
      exact = (reqNum - imul(k, step)) === 0;
      below = imul(k, inc);
      above = exact ? below : below + inc;
    }

    out.target = {
      basis: basis, pctMinor: tgt.empty ? null : tgt.minor,
      incrementMinor: inc,
      requiredNum: reqNum, requiredDen: reqDen,
      belowMinor: (below != null && below > 0) ? below : null,
      aboveMinor: above,
      exactlyReachable: exact,
      breakEvenMinor: breakEven,
      breakEvenIsAtCost: imul(breakEven, units) === total
    };

    /* --- the ladder of chargeable prices --- */
    var anchors = {};
    function anchor(p) { if (p != null && p > 0) anchors[p] = true; }
    anchor(breakEven);
    anchor(below); anchor(above);
    var centre = above != null ? above : breakEven;
    for (var d = -2; d <= 3; d++) anchor(centre + imul(d, inc));
    var ceilBest = null;
    if (!ceilP.empty && ceilP.minor > 0) {
      ceilBest = imul(divFloor(ceilP.minor, inc), inc);
      anchor(ceilBest);
    }
    var prices = Object.keys(anchors).map(Number).sort(function (a, b) { return a - b; });
    if (prices.length > 10) {
      /* keep the rows that mean something, never silently drop the target bracket */
      var keep = {};
      [breakEven, below, above, ceilBest].forEach(function (p) { if (p) keep[p] = true; });
      prices = prices.filter(function (p, i) { return keep[p] || i % 2 === 0; }).slice(0, 10);
    }
    out.ladder = prices.map(function (p) { return priceRow(p, units, total, inc, cur, out, basis); });

    /* --- the ceiling: is the target reachable at all? --- */
    if (ceilBest != null) {
      var reachable = reqNum != null && ceilBest > 0 && imul(ceilBest, reqDen) >= reqNum;
      out.ceiling = {
        enteredMinor: ceilP.minor,
        bestChargeableMinor: ceilBest > 0 ? ceilBest : null,
        row: ceilBest > 0 ? priceRow(ceilBest, units, total, inc, cur, out, basis) : null,
        targetReachable: reqNum == null ? null : reachable,
        coversCost: ceilBest > 0 && imul(ceilBest, units) >= total
      };
    }

    pushDerivation(out, cur, inc);
    out.ok = true;
    return out;
  }

  /* One chargeable price, with the margin computed FROM that price — never carried over
     from the target it was rounded off. */
  function priceRow(priceMinor, units, total, inc, cur, out, basis) {
    var revenue = imul(priceMinor, units);
    var profit = revenue - total;              // exact, in minor units, over the whole break
    var t = out.target || {};
    return {
      priceMinor: priceMinor,
      isMultiple: priceMinor % inc === 0,
      profitBulkMinor: profit,
      profitPerUnitNum: profit, profitPerUnitDen: units,
      marginPctMinor: pctMinor(profit, revenue),
      markupPctMinor: pctMinor(profit, total),
      belowCost: profit < 0,
      atCost: profit === 0,
      isBelowTarget: t.belowMinor === priceMinor,
      isAboveTarget: t.aboveMinor === priceMinor,
      isBreakEven: t.breakEvenMinor === priceMinor,
      why: why(priceMinor, units, total, inc, cur, profit, revenue, basis)
    };
  }

  /* The derivation of one price, in the owner's own terms (trap 10: every price names
     where it came from, so it can be checked at the counter). */
  function why(priceMinor, units, total, inc, cur, profit, revenue, basis) {
    return "Total cost " + money(total, cur) + " ÷ " + units + " units = " +
      moneyExact(total, units, cur, 2) + " each. Charge " + money(priceMinor, cur) +
      " (a whole multiple of " + money(inc, cur) + "): " +
      (profit < 0 ? "a LOSS of " + money(-profit, cur) + " over the break"
        : money(profit, cur) + " over the break") + ", margin " +
      fmtPct(pctMinor(profit, revenue)) + " on the price, mark-up " + fmtPct(pctMinor(profit, total)) +
      " on cost" + (basis === "markup" ? " (your target is set on cost)" : " (your target is set on the price)") + ".";
  }

  /* The audit trail: every figure that went into the cost, in order, each naming its source.
     Rendered in the UI and printed on the worksheet. */
  function pushDerivation(out, cur, inc) {
    var q = out.quantity, c = out.cost, D = out.derivation;
    function row(k, v, from) { D.push({ k: k, v: v, from: from }); }
    row("Bulk packs paid for", q.packsPaid + " × " + formatBase(q.packBase, q.packUnit), "you entered");
    if (q.packsFree > 0) {
      row("Free packs", "+ " + q.packsFree + " × " + formatBase(q.packBase, q.packUnit),
        "free goods — no extra money paid, so they lower the cost of every unit");
    }
    row("Quantity acquired", formatBase(q.acquired, q.packUnit),
      q.packsTotal + (q.packsTotal === 1 ? " pack" : " packs") + " × pack size");
    if (out.ideal) {
      row("Wastage", "none entered — IDEAL CASE", "no wastage figure of yours is loaded; this is not your real cost");
    } else {
      row("Wastage", formatMinor(q.wastagePctMinor, 2) + "% = " + formatBase(q.wasted, q.packUnit) + " lost",
        "your own figure, applied to the quantity acquired");
    }
    row("Left to sell", formatBase(q.saleable, q.packUnit), "acquired − wastage, cut down to a whole base unit");
    row("Whole repack units", String(q.units) + " × " + formatBase(q.repackBase, q.repackUnit),
      "left to sell ÷ repack size, cut down");
    if (q.leftover > 0) {
      row("Left over", formatBase(q.leftover, q.repackUnit) + " (" + fmtPct(q.leftoverUnitFraction) + " of a unit)",
        "does not make a whole unit — its cost is carried by the " + q.units + " units above");
    }
    row("Bulk cost paid", money(c.bulkMinor, cur), "you entered");
    if (c.oneOffMinor > 0) row("One-off cost", money(c.oneOffMinor, cur), "carting, labour — you entered, spread over all units");
    if (c.packagingEachMinor > 0) {
      row("Packaging", money(c.packagingEachMinor, cur) + " × " + q.units + " = " + money(c.packagingTotalMinor, cur),
        "you entered, per unit");
    }
    row("Total cost to recover", money(c.totalMinor, cur), "bulk + one-off + packaging");
    row("Cost of one unit (exact)", moneyExact(c.perUnitNum, c.perUnitDen, cur, 2),
      "total ÷ " + q.units + " units" + (out.ideal ? " — IDEAL CASE" : ""));
    row("Cost of one unit (rounded up)", money(c.perUnitCeilMinor, cur),
      q.units + " × that = " + money(imul(c.perUnitCeilMinor, q.units), cur) + ", i.e. " +
      money(c.residueMinor, cur) + " over the total — the stated residue of rounding each unit up");
    if (inc) row("Smallest chargeable increment", money(inc, cur), "you set it — this tool ships no value for it");
  }

  var api = {
    CURRENCIES: CURRENCIES, UNITS: UNITS, KIND_BASE: KIND_BASE, KIND_NAME: KIND_NAME,
    LABEL: LABEL, LAW: LAW,
    currency: currency, unit: unit,
    parseMinor: parseMinor, parseCount: parseCount, parseQuantity: parseQuantity,
    formatMinor: formatMinor, formatBase: formatBase, groupDigits: groupDigits,
    money: money, moneyExact: moneyExact, pctMinor: pctMinor, fmtPct: fmtPct,
    compute: compute
  };
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.TingiPricing = api;
})(typeof self !== "undefined" ? self : this);
