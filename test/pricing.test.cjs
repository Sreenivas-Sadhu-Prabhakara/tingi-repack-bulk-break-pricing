/* node --test
 * The engine's whole job is money that adds up, so these tests are mostly arithmetic:
 * every figure below was worked out by hand first and is asserted as an exact integer
 * in minor units. Any binary-float creep shows up here immediately.
 */
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const P = require("../assets/pricing.js");

const base = {
  currency: "INR", packQty: "25", packUnit: "kg", paidPacks: "1", freePacks: "",
  bulkCost: "1650", oneOff: "", packaging: "", repackQty: "250", repackUnit: "g",
  wastage: "", increment: "", basis: "margin", target: "", ceiling: ""
};
const run = (o) => P.compute(Object.assign({}, base, o));

/* ---------------------------------------------------------------- exact parsing */

test("money parses to exact minor units by string surgery, never through a float", () => {
  assert.equal(P.parseMinor("1,200.07", 2).minor, 120007);
  assert.equal(P.parseMinor("0.1", 2).minor, 10);
  assert.equal(P.parseMinor("₹ 7.43", 2).minor, 743);
  assert.equal(P.parseMinor("", 2).empty, true);
  assert.match(P.parseMinor("1.005", 2).error, /more than 2 decimal places/);
  assert.match(P.parseMinor("-5", 2).error, /not a number/);
  assert.match(P.parseMinor("abc", 2).error, /not a number/);
  // 0.1 + 0.2 in paise is exactly 30, not 30.000000000000004
  assert.equal(P.parseMinor("0.1", 2).minor + P.parseMinor("0.2", 2).minor, 30);
});

test("quantities parse to exact integer base units", () => {
  assert.equal(P.parseQuantity("25", "kg").base, 25000000);   // mg
  assert.equal(P.parseQuantity("0.250", "kg").base, 250000);
  assert.equal(P.parseQuantity("1.5", "l").base, 1500000);    // microlitres
  assert.equal(P.parseQuantity("12", "pc").base, 12);
  assert.match(P.parseQuantity("0.5", "pc").error, /decimal place/);
});

test("an unknown unit is an error, never a silent default (trap 12)", () => {
  // A <select> whose option carried no value= submits its label text; the engine must
  // reject whatever arrives rather than fall back to some unit of its own choosing.
  assert.match(P.parseQuantity("1", "— pick a unit —").error, /Unknown unit/);
  const r = run({ repackUnit: "grams", increment: "0.50" });
  assert.equal(r.ok, false);
  assert.match(r.errors.join(" "), /Unknown unit/);
  assert.equal(P.compute({ currency: "USD" }).errors[0], "Unknown currency “USD”.");
});

/* ------------------------------------------------- the break that does not divide */

test("a bulk pack that does not divide evenly reports the leftover, and the units carry its cost", () => {
  // 25 kg into 400 g units: 62 units = 24.8 kg, 200 g left over.
  const r = run({ repackQty: "400", increment: "0.50" });
  assert.equal(r.ok, true);
  assert.equal(r.quantity.units, 62);
  assert.equal(r.quantity.leftover, 200000);            // mg
  assert.equal(P.formatBase(r.quantity.leftover, r.quantity.repackUnit), "200 g");
  assert.equal(r.quantity.leftoverUnitFraction, 5000);  // half a unit, in hundredths of a percent
  // the whole bulk cost is recovered from the 62 whole units, not from 62.5
  assert.equal(r.cost.totalMinor, 165000);
  assert.equal(r.cost.perUnitDen, 62);
  assert.equal(r.cost.perUnitCeilMinor, 2662);          // 165000/62 = 2661.29..., rounded UP
});

test("per-unit costs sum back to the bulk cost within the stated residue", () => {
  for (const repackQty of ["250", "400", "333", "70"]) {
    const r = run({ repackQty, packaging: "0.80", oneOff: "45", increment: "0.50" });
    const u = r.quantity.units, c = r.cost;
    // exact: the fraction really is total/units
    assert.equal(c.perUnitNum, c.totalMinor);
    assert.equal(c.perUnitDen, u);
    // rounded up, the only slack is the residue the tool states
    assert.equal(c.perUnitCeilMinor * u - c.totalMinor, c.residueMinor);
    assert.ok(c.residueMinor >= 0 && c.residueMinor < u, "residue is smaller than one minor unit per unit");
    // and the total really is its parts
    assert.equal(c.totalMinor, c.bulkMinor + c.oneOffMinor + c.packagingEachMinor * u);
  }
});

test("the cost of a unit is rounded UP, and the exact fraction is shown beside it", () => {
  const r = run({ increment: "0.50" });           // 100 units of 250 g from 25 kg, ₹1650
  assert.equal(r.quantity.units, 100);
  assert.equal(r.cost.perUnitCeilMinor, 1650);    // exactly ₹16.50 — nothing to round
  assert.equal(r.cost.residueMinor, 0);
  const odd = run({ repackQty: "333", increment: "0.50" });
  assert.equal(odd.quantity.units, 75);           // 25 kg / 333 g = 75.07...
  assert.equal(odd.cost.perUnitCeilMinor, 2200);  // 165000/75 = 2200 exactly
  const odd2 = run({ bulkCost: "1657", repackQty: "333", increment: "0.50" });
  assert.equal(odd2.cost.perUnitCeilMinor, 2210); // 165700/75 = 2209.33..., up to 2210
  assert.equal(P.moneyExact(odd2.cost.perUnitNum, odd2.cost.perUnitDen, P.CURRENCIES.INR, 2),
    "₹22.0933…");                       // cut, with the ellipsis, never rounded silently
});

/* ------------------------------------------------------------------- free goods */

test("free goods lower the cost of every unit because no extra money was paid for them", () => {
  const paidOnly = run({ paidPacks: "10", increment: "0.50", bulkCost: "16500" });
  const withFree = run({ paidPacks: "10", freePacks: "1", increment: "0.50", bulkCost: "16500" });
  assert.equal(paidOnly.quantity.units, 1000);
  assert.equal(withFree.quantity.units, 1100);               // 11 sacks of goods
  assert.equal(withFree.cost.totalMinor, paidOnly.cost.totalMinor); // same money paid
  assert.equal(paidOnly.cost.perUnitCeilMinor, 1650);        // ₹16.50
  assert.equal(withFree.cost.perUnitCeilMinor, 1500);        // ₹15.00 — the free sack
  // effective cost of ONE pack after free goods: ₹16,500 / 11 packs = ₹1,500
  assert.equal(withFree.cost.perPackEffectiveDen, 11);
  assert.equal(P.moneyExact(withFree.cost.perPackEffectiveNum, withFree.cost.perPackEffectiveDen,
    P.CURRENCIES.INR, 0), "₹1,500.00");
  // and the derivation says the free packs are why
  assert.match(JSON.stringify(withFree.derivation), /Free packs/);
});

/* --------------------------------------------------------------------- wastage */

test("no wastage entered means the IDEAL case, flagged, never a real per-unit cost", () => {
  const r = run({ increment: "0.50" });
  assert.equal(r.ideal, true);
  assert.equal(r.quantity.wastagePctMinor, null);
  assert.equal(r.quantity.wasted, 0);
  const d = r.derivation.find((x) => x.k === "Wastage");
  assert.match(d.v, /IDEAL CASE/);
  assert.match(d.from, /not your real cost/);
  assert.equal(run({ wastage: "0", increment: "0.50" }).ideal, false); // an entered 0 is a figure
});

test("a wastage percentage that leaves a fractional unit cuts down and reports the leftover", () => {
  // 25 kg less 1.5% = 24.625 kg; / 250 g = 98.5 units -> 98 whole, 125 g left over
  const r = run({ wastage: "1.5", increment: "0.50" });
  assert.equal(r.ideal, false);
  assert.equal(r.quantity.acquired, 25000000);
  assert.equal(r.quantity.saleable, 24625000);
  assert.equal(r.quantity.wasted, 375000);
  assert.equal(r.quantity.units, 98);
  assert.equal(r.quantity.leftover, 125000);
  assert.equal(r.quantity.leftoverUnitFraction, 5000);  // 50.00% of a unit
  // wastage lands on the quantity, not the money: the money paid is untouched
  assert.equal(r.cost.bulkMinor, 165000);
  assert.equal(r.cost.perUnitCeilMinor, 1684);          // 165000/98 = 1683.67..., up
  // a wastage that is not a round share of the pack still stays exact
  const odd = run({ wastage: "3.33", increment: "0.50" });
  assert.equal(odd.quantity.saleable, 24167500);        // 25,000,000 x 9667 / 10000, cut down
  assert.equal(odd.quantity.units, 96);
});

test("wastage of 100% or more is refused loudly", () => {
  const r = run({ wastage: "100", increment: "0.50" });
  assert.equal(r.ok, false);
  assert.match(r.errors.join(" "), /nothing to sell/);
});

/* ----------------------------------------------------- the chargeable increment */

test("with no increment set, no price is suggested and the tool says why", () => {
  const r = run({ target: "20" });
  assert.equal(r.ok, true);
  assert.ok(r.cost, "the cost is still computed");
  assert.equal(r.target, null);
  assert.deepEqual(r.ladder, []);
  assert.match(r.priceBlocked, /smallest amount you can actually charge/);
  assert.match(r.priceBlocked, /will not pick one for you/);
});

test("the increment is the operator's parameter, and different increments give different prices", () => {
  // cost ₹16.8367.../unit, 20% margin on price wants ₹21.0459...
  const fine = run({ wastage: "1.5", increment: "0.25", target: "20" });
  const coarse = run({ wastage: "1.5", increment: "1", target: "20" });
  assert.equal(fine.target.belowMinor, 2100);
  assert.equal(fine.target.aboveMinor, 2125);
  assert.equal(coarse.target.belowMinor, 2100);
  assert.equal(coarse.target.aboveMinor, 2200);
  assert.equal(fine.target.incrementMinor, 25);
  // the same target, two increments, two different achievable prices
  assert.notEqual(fine.target.aboveMinor, coarse.target.aboveMinor);
});

/* ------------------------------------------------------------ margin and target */

test("a target margin not landing on a chargeable coin is reported as unreachable, with both brackets", () => {
  // cost ₹16.8367.../unit after 1.5% wastage and ₹0.80 packaging; 20% margin on price
  // needs ₹22.0459.../unit, which is not a multiple of 50 paise.
  const r = run({ wastage: "1.5", packaging: "0.80", increment: "0.50", target: "20" });
  assert.equal(r.target.exactlyReachable, false);
  assert.equal(r.target.belowMinor, 2200);
  assert.equal(r.target.aboveMinor, 2250);
  const below = r.ladder.find((x) => x.priceMinor === 2200);
  const above = r.ladder.find((x) => x.priceMinor === 2250);
  // THE POINT OF THE TOOL: the margin reported is computed from the price charged,
  // never carried over from the target the price was rounded off.
  assert.equal(below.marginPctMinor, 1983);   // 19.83%, not 20%
  assert.equal(above.marginPctMinor, 2161);   // 21.61%, not 20%
  assert.notEqual(below.marginPctMinor, r.target.pctMinor);
  assert.notEqual(above.marginPctMinor, r.target.pctMinor);
  assert.match(below.why, /margin 19\.83% on the price/);
  assert.match(below.why, /whole multiple of ₹0\.50/);
});

test("a target that does land exactly on a chargeable coin says so", () => {
  // ₹800 for 100 units = ₹8.00 each; 20% margin on price = ₹10.00, a whole 50-paise step
  const r = run({ packQty: "10", bulkCost: "800", repackQty: "100", increment: "0.50", target: "20" });
  assert.equal(r.quantity.units, 100);
  assert.equal(r.cost.perUnitCeilMinor, 800);
  assert.equal(r.target.exactlyReachable, true);
  assert.equal(r.target.belowMinor, 1000);
  assert.equal(r.target.aboveMinor, 1000);
  assert.equal(r.ladder.find((x) => x.priceMinor === 1000).marginPctMinor, 2000); // exactly 20%
});

test("margin on the selling price and mark-up on cost are different targets, both honoured", () => {
  const margin = run({ increment: "0.50", target: "25", basis: "margin" });
  const markup = run({ increment: "0.50", target: "25", basis: "markup" });
  // cost ₹16.50: 25% margin on price -> ₹22.00; 25% mark-up on cost -> ₹20.625
  assert.equal(margin.target.aboveMinor, 2200);
  assert.equal(margin.target.exactlyReachable, true);
  assert.equal(markup.target.belowMinor, 2050);
  assert.equal(markup.target.aboveMinor, 2100);
  assert.equal(markup.target.exactlyReachable, false);
  const row = markup.ladder.find((x) => x.priceMinor === 2100);
  assert.equal(row.markupPctMinor, 2727);   // 27.27% mark-up
  assert.equal(row.marginPctMinor, 2143);   // the same price is a 21.43% margin
});

test("a margin of 100% or more on the selling price is refused, with the way out named", () => {
  const r = run({ increment: "0.50", target: "100", basis: "margin" });
  assert.equal(r.ok, false);
  assert.match(r.errors.join(" "), /goods cost nothing/);
  assert.match(r.errors.join(" "), /mark-up on cost/);
  assert.equal(run({ increment: "0.50", target: "150", basis: "markup" }).ok, true);
});

test("break-even is the lowest chargeable price that is not a loss, and losses are flagged", () => {
  const r = run({ wastage: "1.5", increment: "0.50", target: "20" });
  assert.equal(r.cost.perUnitCeilMinor, 1684);
  assert.equal(r.target.breakEvenMinor, 1700);           // 16.8367... up to the next 50 paise
  const be = r.ladder.find((x) => x.priceMinor === 1700);
  assert.equal(be.belowCost, false);
  assert.ok(be.profitBulkMinor > 0);
  const loss = P.compute(Object.assign({}, base, { wastage: "1.5", increment: "0.50" })).ladder;
  assert.ok(r.ladder.every((x) => x.isMultiple), "every price offered is a whole multiple of the increment");
  assert.ok(loss.length > 0);
});

/* ------------------------------------- unreachable at ANY price the customer pays */

test("when no chargeable price up to the customer's ceiling reaches the target, the tool says so", () => {
  // A ₹16.84 unit cannot carry a 40% margin if the customer will not pay more than ₹20:
  // the best chargeable price is ₹20.00 and that is a 15.82% margin, not 40%.
  const r = run({ wastage: "1.5", increment: "0.50", target: "40", ceiling: "20" });
  assert.equal(r.ceiling.enteredMinor, 2000);
  assert.equal(r.ceiling.bestChargeableMinor, 2000);
  assert.equal(r.ceiling.targetReachable, false);
  assert.equal(r.ceiling.coversCost, true);
  assert.equal(r.ceiling.row.marginPctMinor, 1582);
  assert.notEqual(r.ceiling.row.marginPctMinor, 4000);
  // and a reachable one reports reachable
  const ok = run({ wastage: "1.5", increment: "0.50", target: "20", ceiling: "25" });
  assert.equal(ok.ceiling.targetReachable, true);
  assert.equal(ok.ceiling.bestChargeableMinor, 2500);
});

test("a ceiling below cost is reported as not covering cost at all", () => {
  const r = run({ wastage: "1.5", increment: "0.50", target: "20", ceiling: "12" });
  assert.equal(r.ceiling.bestChargeableMinor, 1200);
  assert.equal(r.ceiling.coversCost, false);
  assert.equal(r.ceiling.targetReachable, false);
  assert.ok(r.ceiling.row.belowCost);
  assert.match(r.ceiling.row.why, /a LOSS of/);
});

test("a ceiling smaller than one increment leaves no chargeable price", () => {
  const r = run({ increment: "5", target: "20", ceiling: "3" });
  assert.equal(r.ceiling.bestChargeableMinor, null);
  assert.equal(r.ceiling.row, null);
  assert.equal(r.ceiling.targetReachable, false);
});

/* -------------------------------------------------------------- loud failures */

test("a repack unit bigger than the stock is a loud failure, not an empty result", () => {
  const r = run({ repackQty: "30", repackUnit: "kg", increment: "0.50" });
  assert.equal(r.ok, false);
  assert.equal(r.cost, null);
  assert.match(r.errors.join(" "), /No whole repack unit comes out of this/);
  assert.match(r.errors.join(" "), /Nothing below is computed/);
});

test("weight cannot be repacked into volume — the tool refuses instead of converting", () => {
  const r = run({ repackQty: "250", repackUnit: "ml", increment: "0.50" });
  assert.equal(r.ok, false);
  assert.match(r.errors.join(" "), /cannot be broken into units measured by volume/);
});

test("missing inputs are named one by one", () => {
  const r = P.compute({ currency: "PHP", packUnit: "kg", repackUnit: "g", basis: "margin" });
  assert.equal(r.ok, false);
  assert.match(r.errors.join(" "), /size of one bulk pack/);
  assert.match(r.errors.join(" "), /how many bulk packs you paid for/);
  assert.match(r.errors.join(" "), /what you actually paid/);
  assert.match(r.errors.join(" "), /size of one repack/);
});

test("numbers too big to hold exactly are refused, not truncated", () => {
  const r = run({ packQty: "99999999", packUnit: "kg", paidPacks: "1000000", increment: "0.50" });
  assert.equal(r.ok, false);
  assert.match(r.errors.join(" "), /too large for this tool to hold exactly/);
});

/* ------------------------------------------------------------ pesos and formatting */

test("the Philippine side is centavos and plain thousands; India is paise and lakh grouping", () => {
  const php = P.compute(Object.assign({}, base, {
    currency: "PHP", packQty: "12", packUnit: "pc", bulkCost: "33", repackQty: "1",
    repackUnit: "pc", increment: "1", target: "25"
  }));
  assert.equal(php.quantity.units, 12);
  assert.equal(php.cost.perUnitCeilMinor, 275);               // ₱2.75 exactly
  assert.equal(P.money(php.cost.perUnitCeilMinor, php.currency), "₱2.75");
  // ₱1 steps: a 25% margin wants ₱3.6667..., so ₱3 or ₱4 — neither is 25%
  assert.equal(php.target.exactlyReachable, false);
  assert.equal(php.target.belowMinor, 300);
  assert.equal(php.target.aboveMinor, 400);
  assert.equal(php.ladder.find((x) => x.priceMinor === 300).marginPctMinor, 833);   // 8.33%
  assert.equal(php.ladder.find((x) => x.priceMinor === 400).marginPctMinor, 3125);  // 31.25%
  assert.equal(P.money(1234567, P.CURRENCIES.PHP), "₱12,345.67");
  assert.equal(P.money(1234567, P.CURRENCIES.INR), "₹12,345.67");
  assert.equal(P.money(123456789, P.CURRENCIES.INR), "₹12,34,567.89");
});

test("percentages round half away from zero at two decimals", () => {
  assert.equal(P.pctMinor(1, 3), 3333);       // 33.3333% -> 33.33%
  assert.equal(P.pctMinor(2, 3), 6667);       // 66.6666% -> 66.67%
  assert.equal(P.pctMinor(1, 8), 1250);
  assert.equal(P.pctMinor(1, 16), 625);
  assert.equal(P.pctMinor(1, 1600), 6);       // 0.0625% -> 0.06%
  assert.equal(P.pctMinor(-1, 3), -3333);
  assert.equal(P.pctMinor(1, 0), null);
  assert.equal(P.fmtPct(null), "—");
  assert.equal(P.fmtPct(1983), "19.83%");
});

/* ------------------------------------------------- the law, asserted about nothing */

test("the enactments are named and nothing is claimed about when they apply", () => {
  const all = JSON.stringify(P.LAW) + JSON.stringify(P.LABEL);
  assert.ok(P.LAW.in.includes("The Legal Metrology (Packaged Commodities) Rules, 2011"));
  assert.ok(P.LAW.in.includes("The Legal Metrology Act, 2009"));
  assert.equal(P.LAW.sibling.slug, "lmpc-packaged-commodity-declaration");
  // no rule number, sub-rule, schedule or character height is stated anywhere
  assert.doesNotMatch(all, /[Rr]ule\s*\d/);
  assert.doesNotMatch(all, /[Ss]chedule\s*[IVX0-9]/);
  assert.doesNotMatch(all, /sub-rule/);
  assert.match(P.LABEL.note, /Not a prescribed form and not a declaration/);
});
