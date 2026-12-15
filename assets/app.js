/* tingi-repack-bulk-break-pricing — DOM wiring only. Every number shown here comes from
 * assets/pricing.js; this file computes nothing. No storage, no network, no outbound calls.
 */
(function () {
  "use strict";
  var P = window.TingiPricing;
  var $ = function (id) { return document.getElementById(id); };
  var state = { currency: "INR", basis: "margin", blanks: "show" };

  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"]/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c];
    });
  }
  function cur() { return P.currency(state.currency); }
  function m(minor) { return P.money(minor, cur()); }

  var FIELDS = ["packQty", "packUnit", "bulkCost", "paidPacks", "freePacks", "repackQty",
    "repackUnit", "packaging", "oneOff", "wastage", "increment", "ceiling", "target"];

  function readInput() {
    return {
      currency: state.currency, basis: state.basis,
      packQty: $("packQty").value, packUnit: $("packUnit").value,
      bulkCost: $("bulkCost").value, paidPacks: $("paidPacks").value, freePacks: $("freePacks").value,
      repackQty: $("repackQty").value, repackUnit: $("repackUnit").value,
      packaging: $("packaging").value, oneOff: $("oneOff").value,
      wastage: $("wastage").value, increment: $("increment").value,
      ceiling: $("ceiling").value, target: $("target").value
    };
  }

  /* ---------------------------------------------------------------- results */

  function render() {
    var r = P.compute(readInput());
    window.__tingiResult = r;   /* for the browser check script; read-only */
    renderErrors(r);
    $("result").innerHTML = r.ok ? resultHtml(r) : "";
    renderPriceOptions(r);
    renderLabels(r);
    renderWorksheet(r);
  }

  function renderErrors(r) {
    if (!r.errors.length) { $("errors").innerHTML = ""; return; }
    $("errors").innerHTML = '<div class="errbox"><h3>Nothing is priced until these are fixed</h3><ul>' +
      r.errors.map(function (e) { return "<li>" + esc(e) + "</li>"; }).join("") + "</ul></div>";
  }

  function resultHtml(r) {
    var q = r.quantity, c = r.cost, h = [];

    h.push('<div class="result-primary" data-status="' + (r.ideal ? "ideal" : "real") + '">');
    if (r.ideal) h.push('<span class="stamp">Ideal case &#8212; no wastage entered</span>');
    h.push('<div class="k">Cost of one ' + esc(P.formatBase(q.repackBase, q.repackUnit)) + ' unit' +
      (r.ideal ? ", if nothing at all is lost" : "") + '</div>');
    h.push('<div class="v">' + esc(m(c.perUnitCeilMinor)) + '</div>');
    var whole = c.perUnitNum % c.perUnitDen === 0;
    h.push('<div class="exact">exactly ' + esc(P.moneyExact(c.perUnitNum, c.perUnitDen, cur(), 2)) +
      (whole ? " &#8212; it divides evenly, nothing to round"
             : ", rounded up to the next " + esc(cur().minorOne)) + "</div>");
    h.push('<div class="sub">' + q.units + ' whole units out of ' + q.packsTotal + ' pack' +
      (q.packsTotal === 1 ? "" : "s") +
      (q.packsFree ? " (" + q.packsFree + " free)" : "") +
      (q.leftover ? ", plus " + esc(P.formatBase(q.leftover, q.repackUnit)) + " left over" : "") + "</div>");
    if (r.ideal) {
      h.push('<div class="sub"><b>This is not your real per-unit cost.</b> Enter the share you actually ' +
        'lose to spillage, dust and short fills and this figure will go up.</div>');
    }
    h.push("</div>");

    if (r.priceBlocked) {
      h.push('<div class="verdict unreachable"><b>No price is suggested yet.</b><br>' + esc(r.priceBlocked) + "</div>");
    } else if (r.target) {
      h.push(targetHtml(r));
      h.push(ladderHtml(r));
      if (r.ceiling) h.push(ceilingHtml(r));
    }

    h.push('<details class="assumptions"><summary>Where every figure came from</summary>' +
      '<table class="dtable"><tbody>' + r.derivation.map(function (d) {
        return "<tr><td>" + esc(d.k) + '</td><td class="v">' + esc(d.v) + '</td><td class="from">' +
          esc(d.from) + "</td></tr>";
      }).join("") + "</tbody></table></details>");
    return h.join("");
  }

  function basisWord() { return state.basis === "margin" ? "margin on the selling price" : "mark-up on cost"; }

  function targetHtml(r) {
    var t = r.target, h = [];
    h.push('<h3 class="res">The price you can actually charge</h3>');

    if (t.pctMinor == null) {
      h.push('<div class="verdict"><b>No target set.</b> The prices below are the chargeable steps around ' +
        'break-even &#8212; the lowest whole multiple of ' + esc(m(t.incrementMinor)) +
        ' that is not a loss is <span class="big">' + esc(m(t.breakEvenMinor)) + "</span></div>");
      return h.join("");
    }

    var want = P.moneyExact(t.requiredNum, t.requiredDen, cur(), 4);
    if (t.exactlyReachable) {
      h.push('<div class="verdict exact"><b>Your target lands exactly on a price you can charge.</b>' +
        '<span class="big">' + esc(m(t.aboveMinor)) + '</span>' +
        'A ' + esc(P.fmtPct(t.pctMinor)) + " " + basisWord() + " needs " + esc(want) +
        ", which is a whole multiple of " + esc(m(t.incrementMinor)) + ". Charge it and you earn the target.</div>");
    } else {
      h.push('<div class="verdict unreachable"><b>Your target does not land on a price you can charge.</b><br>' +
        "A " + esc(P.fmtPct(t.pctMinor)) + " " + basisWord() + " needs <b>" + esc(want) +
        "</b> for one unit. You can only charge whole multiples of " + esc(m(t.incrementMinor)) +
        ", so that exact price cannot be taken at the counter. Here is what you can charge, " +
        "and what each one really earns &#8212; pick knowingly.</div>");
    }

    var below = find(r, t.belowMinor), above = find(r, t.aboveMinor);
    h.push('<div class="brackets">');
    h.push(bracketHtml("Below your target", below, t, "under"));
    h.push(bracketHtml(t.exactlyReachable ? "Exactly your target" : "Above your target", above, t, "over"));
    h.push("</div>");
    h.push('<p class="why">' + esc((above || below || {}).why || "") + "</p>");
    return h.join("");
  }

  function bracketHtml(cap, row, t, cls) {
    if (!row) {
      return '<div class="bracket ' + cls + '"><div class="cap">' + esc(cap) + '</div>' +
        '<div class="none">There is no chargeable price below this one: one increment of ' +
        esc(m(t.incrementMinor)) + " is already at or above it.</div></div>";
    }
    return '<div class="bracket ' + cls + (row.belowCost ? " loss" : "") + '"><div class="cap">' + esc(cap) +
      '</div><div class="price">' + esc(m(row.priceMinor)) + '</div><div class="mar">' +
      (row.belowCost ? "<b>sells at a loss</b> &#8212; " : "") +
      esc(P.fmtPct(row.marginPctMinor)) + " margin on the price &middot; " +
      esc(P.fmtPct(row.markupPctMinor)) + " mark-up on cost<br>" +
      (row.profitBulkMinor < 0 ? "loses " + esc(m(-row.profitBulkMinor)) : "earns " + esc(m(row.profitBulkMinor))) +
      " over the whole break</div></div>";
  }

  function find(r, price) {
    if (price == null) return null;
    for (var i = 0; i < r.ladder.length; i++) if (r.ladder[i].priceMinor === price) return r.ladder[i];
    return null;
  }

  function ladderHtml(r) {
    var t = r.target;
    var rows = r.ladder.map(function (x) {
      var cls = [];
      if (x.belowCost) cls.push("loss");
      if (x.isAboveTarget || x.isBelowTarget) cls.push("pick");
      var flags = [];
      if (x.isBelowTarget && !t.exactlyReachable) flags.push("below target");
      if (x.isAboveTarget) flags.push(t.exactlyReachable ? "your target, exactly" : "above target");
      if (x.isBreakEven) flags.push("break-even");
      return '<tr class="' + cls.join(" ") + '"><td>' + esc(m(x.priceMinor)) +
        (flags.length ? '<span class="flag">' + esc(flags.join(" \u00b7 ")) + "</span>" : "") +
        '</td><td class="num">' + esc(P.fmtPct(x.marginPctMinor)) +
        '</td><td class="num">' + esc(P.fmtPct(x.markupPctMinor)) +
        '</td><td class="num">' + esc(P.moneyExact(x.profitPerUnitNum, x.profitPerUnitDen, cur(), 2)) +
        '</td><td class="num">' + esc(m(x.profitBulkMinor)) + "</td></tr>";
    }).join("");
    return '<h3 class="res">Margin at each chargeable price</h3>' +
      '<table class="ltable"><thead><tr><th>Price per unit</th><th class="num">Margin</th>' +
      '<th class="num">Mark-up</th><th class="num">Per unit</th><th class="num">Over ' + r.quantity.units +
      ' units</th></tr></thead><tbody>' + rows + "</tbody></table>" +
      '<p class="fine">Every price here is a whole multiple of ' + esc(m(r.target.incrementMinor)) +
      ', so every one of them can actually be charged. The margin on each row is worked out from that row\'s ' +
      'price &#8212; never carried over from your target.</p>';
  }

  function ceilingHtml(r) {
    var ce = r.ceiling, t = r.target;
    if (!ce.bestChargeableMinor) {
      return '<div class="verdict bad"><b>Nothing can be charged within that ceiling.</b> ' +
        esc(m(ce.enteredMinor)) + " is less than one increment of " + esc(m(t.incrementMinor)) +
        ". Either the increment is too coarse for this unit, or the unit is too big to sell at that price.</div>";
    }
    var row = ce.row;
    if (ce.targetReachable) {
      return '<div class="verdict exact"><b>Your target fits under the ceiling.</b> The most you can charge ' +
        "within " + esc(m(ce.enteredMinor)) + " is <b>" + esc(m(ce.bestChargeableMinor)) + "</b> (" +
        esc(P.fmtPct(row.marginPctMinor)) + " margin), and your target price sits below that.</div>";
    }
    return '<div class="verdict ' + (ce.coversCost ? "unreachable" : "bad") + '">' +
      "<b>Your target margin cannot be reached at any price you can charge.</b>" +
      '<span class="big">best you can charge: ' + esc(m(ce.bestChargeableMinor)) + " &#8212; " +
      esc(P.fmtPct(row.marginPctMinor)) + " margin</span>" +
      "The customer will pay at most " + esc(m(ce.enteredMinor)) + ", so the highest whole multiple of " +
      esc(m(t.incrementMinor)) + " you can take is " + esc(m(ce.bestChargeableMinor)) + ". That earns " +
      esc(P.fmtPct(row.marginPctMinor)) + ", not the " + esc(P.fmtPct(t.pctMinor)) + " you asked for" +
      (ce.coversCost ? ", and this tool will not pretend otherwise. To reach the target you would have to " +
        "cut the cost, cut the wastage, or sell a smaller unit."
        : ". <b>It does not even cover the cost of the unit</b> &#8212; at this price every sale loses " +
          esc(m(-row.profitBulkMinor)) + " over the break.") + "</div>";
  }

  /* ---------------------------------------------------------------- labels
     The label is THIS TOOL'S OWN working layout (TingiPricing.LABEL). It is not a
     declaration, it is not a prescribed form, and the printed label says so on its face
     so a printed copy cannot be mistaken for one. */

  function renderPriceOptions(r) {
    var sel = $("lblPrice"), keep = sel.value;
    /* trap 12: the placeholder carries an explicit value="" and the code below treats
       anything that is not a positive integer of minor units as "no price". */
    var opts = ['<option value="">&#8212; no price on the label &#8212;</option>'];
    var seen = {};
    (r.ladder || []).forEach(function (x) {
      if (seen[x.priceMinor]) return;
      seen[x.priceMinor] = true;
      opts.push('<option value="' + x.priceMinor + '">' + esc(m(x.priceMinor)) + " &#8212; " +
        esc(P.fmtPct(x.marginPctMinor)) + " margin" + (x.belowCost ? " (a loss)" : "") + "</option>");
    });
    sel.innerHTML = opts.join("");
    sel.value = seen[keep] ? keep : "";
  }

  /* Blank fields: shown as a visible blank (so a half-filled label looks half-filled)
     or left out entirely. Never filled in with anything this tool made up. */
  function blankOr(text, fallback) {
    if (text) return { text: text, blank: false };
    if (state.blanks === "hide") return null;
    return { text: fallback, blank: true };
  }

  function el(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }

  function renderLabels(r) {
    var L = P.LABEL;
    var w = clamp(num($("lblW").value, L.widthMm), L.minMm, L.maxMm);
    var hgt = clamp(num($("lblH").value, L.heightMm), L.minMm, L.maxMm);
    var copies = clamp(Math.round(num($("lblCopies").value, 1)), 1, 200);

    var qty = "";
    var pq = P.parseQuantity($("repackQty").value, $("repackUnit").value);
    if (!pq.error && !pq.empty && pq.base > 0) qty = P.formatBase(pq.base, pq.unit);

    var priceText = "", raw = $("lblPrice").value;
    if (/^\d+$/.test(raw)) {
      var n = parseInt(raw, 10);
      if (find(r, n)) priceText = m(n);   /* only a price this tool computed */
    }

    var f = {
      item: blankOr($("lblItem").value.trim(), "what is in the packet"),
      netq: blankOr(qty, "net quantity"),
      packed: blankOr($("lblPacked").value.trim(), "packed on"),
      seller: blankOr($("lblSeller").value.trim(), "who packed it")
    };

    /* Sizes are set through the CSSOM, not a style attribute: the page's CSP allows no
       inline styles, and a blocked style attribute would silently draw the label at the
       wrong physical size. */
    var sheet = $("labelSheet");
    sheet.textContent = "";
    var bar = el("div", "prule");
    var ruler = el("i");
    ruler.style.width = L.ruleBarMm + "mm";
    bar.appendChild(ruler);
    bar.appendChild(el("span", null, L.ruleBarMm +
      " mm \u2014 measure this on the paper before trusting the label size"));
    sheet.appendChild(bar);
    for (var i = 0; i < copies; i++) sheet.appendChild(oneLabel(w, hgt, L, f, priceText));

    $("labelCaption").textContent = copies + " label" + (copies === 1 ? "" : "s") + " at " + w +
      " \u00d7 " + hgt + " mm, drawn at printed size. " + L.note +
      " Print at 100% with no \u201cfit to page\u201d, then measure the bar.";
  }

  function oneLabel(w, hgt, L, f, priceText) {
    var lab = el("div", "label");
    lab.style.width = w + "mm";
    lab.style.height = hgt + "mm";
    lab.style.padding = L.paddingMm + "mm";
    lab.style.gap = "0.7mm";
    function line(cls, mm) {
      var d = el("div", cls);
      d.style.fontSize = sz(hgt, mm) + "mm";
      return d;
    }
    function span(cls, v) { return el("span", v.blank ? cls + " l-blank" : cls, v.text); }

    if (f.item) { var it = line(f.item.blank ? "l-item l-blank" : "l-item", 3); it.textContent = f.item.text; lab.appendChild(it); }
    var row = line("l-row", 3.6);
    row.appendChild(f.netq ? span("l-qty", f.netq) : el("span"));
    if (priceText) row.appendChild(el("span", "l-price", priceText));
    lab.appendChild(row);
    if (f.packed) {
      var pk = line("l-small", 2.1);
      pk.appendChild(el("span", null, "Packed: "));
      pk.appendChild(span("", f.packed));
      lab.appendChild(pk);
    }
    if (f.seller) {
      var sl = line(f.seller.blank ? "l-small l-blank" : "l-small", 2.1);
      sl.textContent = f.seller.text;
      lab.appendChild(sl);
    }
    var ft = line("l-foot", 1.9);
    ft.textContent = "NOT A DECLARATION";
    lab.appendChild(ft);
    return lab;
  }

  function sz(h, at30) { return Math.round(at30 * Math.min(1.6, Math.max(0.7, h / 30)) * 10) / 10; }
  function num(v, d) { var n = parseFloat(v); return isFinite(n) ? n : d; }
  function clamp(n, lo, hi) { return Math.min(hi, Math.max(lo, n)); }

  /* ---------------------------------------------------------------- the law
     Named, and asserted about nothing. Whether or from what point any of it applies to a
     shop that breaks bulk is not this tool's call, and it does not make one. */

  function renderLaw() {
    var S = P.LAW.sibling;
    $("law").innerHTML =
      "<p>Selling a scoop out of an open sack is one thing. Weighing that scoop into a packet, closing it and " +
      "putting it on the shelf is another: a shop that pre-packs for retail sale can come within the scope of " +
      "packaging and net-quantity rules. <b>Whether it does in your case, and from what point, is not something " +
      "this tool decides</b> &#8212; it prices the break, nothing more.</p>" +
      "<p>The enactments to read, by name:</p><ul>" +
      "<li><b>" + esc(P.LAW.in[0]) + "</b> and <b>" + esc(P.LAW.in[1]) + "</b> (India)</li>" +
      "<li><b>" + esc(P.LAW.ph[0]) + "</b> (Philippines)</li></ul>" +
      "<p>No rule number, sub-rule, schedule, minimum character height, tolerance or penalty appears anywhere " +
      "in this tool, and none is implied. Those are the figures an inspector measures and charges against, they " +
      "have been amended, and a remembered one here would be worse than none. Read the current text, or ask your " +
      "Legal Metrology or DTI office.</p>" +
      '<div class="verdict"><b>A sibling Open MSME tool already does the declarations.</b><br>' +
      'If you do have to carry a net-quantity declaration, do not improvise it from the label below. ' +
      '<a href="' + S.url + '">' + esc(S.title) + '</a> lays out the declarations a retail pre-pack carries ' +
      "at real printed character heights and computes the unit sale price exactly. It ships its character-height " +
      "table and its declaration list <em>empty</em>, for you to load from your own copy of the Rules &#8212; " +
      "which is why neither tool reimplements the other's figures.</div>" +
      "<p><b>The label this tool prints is its own working layout.</b> " + esc(P.LABEL.note) +
      " It is a counter and shelf label: what is in the packet, how much is in it, what it costs and who packed " +
      "it. Every label it prints carries <code>NOT A DECLARATION</code> on its face. Do not treat it as a " +
      "compliant declaration, because it is not one and this tool does not claim it is.</p>";
    $("label-warning").innerHTML = "<b>" + esc(P.LABEL.note) + "</b> It is not a net-quantity declaration. " +
      'See <a href="#step-law">Repacking and net-quantity declarations</a> below before you print anything you ' +
      "intend to put on goods for sale.";
  }

  /* ------------------------------------------------------- printable worksheet */

  function renderWorksheet(r) {
    var el = $("worksheet");
    if (!r.ok) { el.innerHTML = ""; return; }
    var rows = r.derivation.map(function (d) {
      return "<tr><th>" + esc(d.k) + '</th><td class="n">' + esc(d.v) + "</td><td>" + esc(d.from) + "</td></tr>";
    }).join("");
    var prices = (r.ladder || []).map(function (x) {
      return "<tr><td>" + esc(m(x.priceMinor)) + '</td><td class="n">' + esc(P.fmtPct(x.marginPctMinor)) +
        '</td><td class="n">' + esc(P.fmtPct(x.markupPctMinor)) + '</td><td class="n">' +
        esc(m(x.profitBulkMinor)) + "</td></tr>";
    }).join("");
    el.innerHTML = '<div class="sheetdoc"><h3>Repack costing worksheet</h3>' +
      '<p class="sub">' + esc(P.formatBase(r.quantity.repackBase, r.quantity.repackUnit)) + " units out of " +
      r.quantity.packsTotal + " × " + esc(P.formatBase(r.quantity.packBase, r.quantity.packUnit)) +
      " &middot; " + esc(cur().market) + " &middot; all money in " + esc(cur().minorName) + "</p>" +
      (r.ideal ? '<div class="stamp">IDEAL CASE — NO WASTAGE FIGURE ENTERED · NOT THE REAL PER-UNIT COST</div>' : "") +
      "<table><tbody>" + rows + "</tbody></table>" +
      (prices ? '<h3 class="p2">Prices you can charge</h3><table><thead><tr>' +
        "<th>Price</th><th>Margin on price</th><th>Mark-up on cost</th><th>Over " + r.quantity.units +
        " units</th></tr></thead><tbody>" + prices + "</tbody></table>" : "") +
      '<p class="foot">Worked out by the Open MSME tingi / repack bulk-break pricing tool from the figures ' +
      "above. Wastage, the smallest chargeable increment and the target are the shop's own figures. This is a " +
      "costing worksheet, not a declaration, a bill or a return.</p></div>";
  }

  /* ---------------------------------------------------------------- wiring */

  function setCurrency(id) {
    state.currency = id;
    Array.prototype.forEach.call(document.querySelectorAll("[data-cur]"), function (b) {
      b.setAttribute("aria-pressed", String(b.getAttribute("data-cur") === id));
    });
    Array.prototype.forEach.call(document.querySelectorAll(".cursym"), function (s) {
      s.textContent = P.currency(id).symbol;
    });
    render();
  }

  function setBasis(b) {
    state.basis = b;
    Array.prototype.forEach.call(document.querySelectorAll("[data-basis]"), function (x) {
      x.setAttribute("aria-pressed", String(x.getAttribute("data-basis") === b));
    });
    $("basis-note").innerHTML = b === "margin"
      ? "Margin on the selling price: profit ÷ <b>price</b>. A unit costing 75 sold at 100 is a 25% margin."
      : "Mark-up on cost: profit ÷ <b>cost</b>. The same unit, cost 75 sold at 100, is a 33.33% mark-up. " +
        "The two are not the same number — pick the one your target means.";
    render();
  }

  function printAs(kind) {
    document.body.setAttribute("data-print", kind);
    window.print();
    setTimeout(function () { document.body.removeAttribute("data-print"); }, 400);
  }

  function init() {
    var ws = document.createElement("section");
    ws.id = "worksheet";
    document.querySelector("main > .wrap").appendChild(ws);

    FIELDS.forEach(function (f) {
      $(f).addEventListener("input", render);
      $(f).addEventListener("change", render);
    });
    ["lblItem", "lblPacked", "lblSeller", "lblW", "lblH", "lblCopies", "lblPrice"].forEach(function (f) {
      $(f).addEventListener("input", function () { renderLabels(window.__tingiResult || { ladder: [] }); });
      $(f).addEventListener("change", function () { renderLabels(window.__tingiResult || { ladder: [] }); });
    });
    Array.prototype.forEach.call(document.querySelectorAll("[data-cur]"), function (b) {
      b.addEventListener("click", function () { setCurrency(b.getAttribute("data-cur")); });
    });
    Array.prototype.forEach.call(document.querySelectorAll("[data-basis]"), function (b) {
      b.addEventListener("click", function () { setBasis(b.getAttribute("data-basis")); });
    });
    Array.prototype.forEach.call(document.querySelectorAll("[data-blank]"), function (b) {
      b.addEventListener("click", function () {
        state.blanks = b.getAttribute("data-blank");
        Array.prototype.forEach.call(document.querySelectorAll("[data-blank]"), function (x) {
          x.setAttribute("aria-pressed", String(x.getAttribute("data-blank") === state.blanks));
        });
        renderLabels(window.__tingiResult || { ladder: [] });
      });
    });
    $("printLabels").addEventListener("click", function () { printAs("labels"); });
    $("printSheet").addEventListener("click", function () { printAs("sheet"); });

    renderLaw();
    setBasis("margin");
    setCurrency("INR");
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
})();
