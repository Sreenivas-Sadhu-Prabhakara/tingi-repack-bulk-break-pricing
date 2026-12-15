# Tingi / repack bulk-break pricing

Break a sack, a dozen or a drum into small units and work out what **one unit really costs** —
after free goods, your own wastage and the packet it goes in — then see the prices you can
**actually charge**, with the margin each one really earns. Runs entirely in your browser, offline.
Part of the **Open MSME** family of free tools for micro and small businesses in **India and the
Philippines**.

Live tool: <https://sreenivas-sadhu-prabhakara.github.io/tingi-repack-bulk-break-pricing/>

## Read this first

A per-unit cost of ₹17.6367 is arithmetic. A **price** of ₹17.6367 is fiction: you cannot take that
money at the counter. Somewhere between the two, most repack pricing quietly loses its margin — the
exact price is rounded to a coin that can actually be handed over, and the target margin is reported
as if it had been earned.

This tool will not do that.

- **The smallest chargeable increment is yours to set.** It ships no value for it. The smallest
  amount that can really be settled differs between markets and changes over time as coins leave
  circulation, so a figure baked in here would be wrong somewhere, for someone, soon. Until you
  enter one, **no price is suggested at all**.
- **The margin against a price is always computed from that price.** Ask for 20% and the tool tells
  you that 20% needs ₹22.045918…, that you can only charge whole multiples of ₹0.50, that ₹22.00
  earns **19.83%** and ₹22.50 earns **21.61%**, and that neither of them is 20%. You pick knowingly.
- **With no wastage figure entered, the result is the IDEAL CASE and is stamped as such.** How much
  you lose to spillage, dust, short fills and the scoop depends on the commodity and on your shop.
  It is not something a program can know, so nothing is seeded and nothing is guessed. An ideal
  figure is never presented as your real per-unit cost.
- **A target that cannot be reached is reported as unreachable, not approximated.** Give the tool
  the most a customer will pay and it will say plainly when no chargeable price gets you there —
  and what the best achievable margin actually is.

## What it does

1. **Works out the quantity before it works out the money.** Packs paid for plus free packs give
   what you acquired; your wastage percentage comes off *that quantity*, because that is where it
   happens. The money you paid is untouched by wastage.
2. **Counts whole units and reports the leftover.** A 25 kg sack into 400 g packets is 62 units and
   200 g left over. That leftover is a line on the screen, not a rounding the tool keeps to itself —
   its cost is carried by the 62 units, and you should be able to see that.
3. **Costs one unit exactly.** Bulk cost + one-off costs + a packet per unit, divided by the whole
   units. Shown as an exact fraction *and* rounded **up** to the next paisa or centavo, because a
   cost rounded down is margin given away. The residue from rounding every unit up is stated, so the
   per-unit costs add back to what you paid.
4. **Prices free goods properly.** Ten sacks paid for plus one free is eleven sacks of stock for ten
   sacks of money: ₹16.50 a unit becomes ₹15.00 a unit. Enter the paid and free packs separately —
   not a discounted total — and the tool shows the effective cost of a pack after the free goods.
5. **Shows the achievable price points above and below your target**, with margin on the selling
   price, mark-up on cost, profit per unit and profit over the whole break at each — plus the
   break-even price, the lowest chargeable multiple that is not a loss.
6. **Separates margin from mark-up**, because mixing them up is how a shop thinks it earns 25% and
   earns 20%. A ₹16.50 unit sold at ₹22.00 is a 25% margin on the price and a 33.33% mark-up on cost.
7. **Prints small repack labels at real physical size**, with a 50 mm calibration bar to measure on
   the paper, and a costing worksheet with every figure and where it came from.

## The named rules — and what this tool does with them

**This tool implements no statutory rule and decides no legal question.** Repacking bulk into
packets for retail sale can bring a seller within the scope of packaging and net-quantity rules.
Whether it does in your case, and from what point, is a question for the rules themselves and for
your Legal Metrology or DTI office. The tool names the enactments and stops there.

| Named | Market | What this tool does with it |
|---|---|---|
| The Legal Metrology Act, 2009 | India | **Names it only.** No rule number, threshold, fee or penalty is stated or implied. |
| The Legal Metrology (Packaged Commodities) Rules, 2011 | India | **Names it only.** No sub-rule, schedule, minimum character height or tolerance appears anywhere in this tool. Net-quantity declarations are the sibling tool's job (below). |
| Republic Act No. 7394, the Consumer Act of the Philippines | Philippines | **Names it only.** No provision, threshold or penalty is stated. |

Those are the figures an inspector measures and charges against; they have been amended; a
remembered one here would be worse than none. A test in `test/pricing.test.cjs` asserts that no rule
number, sub-rule or schedule reference appears in the tool's data at all.

### If you do need a net-quantity declaration, use the sibling tool

[**LMPC packaged-commodity declaration & registration
helper**](https://sreenivas-sadhu-prabhakara.github.io/lmpc-packaged-commodity-declaration/)
([source](https://github.com/Sreenivas-Sadhu-Prabhakara/lmpc-packaged-commodity-declaration)) lays
out the declarations a retail pre-pack carries at **real printed character heights** and computes
the unit sale price exactly. It ships its character-height table and its declaration list **empty**,
for you to load from your own copy of the Rules — which is why neither tool reimplements the other's
figures, and why you should not improvise a declaration from the label here.

**The label this tool prints is this tool's own working layout.** It is a counter and shelf label:
what is in the packet, how much is in it, what it costs, who packed it. It is **not** a prescribed
form and **not** a declaration, every printed label carries `NOT A DECLARATION` on its face, and the
layout lives in exactly one place — the `LABEL` object in `assets/pricing.js` — so you can correct it
once. Check it against the rules that apply to you before putting it on goods for sale.

## Money and quantity arithmetic

| Rule | How |
|---|---|
| Money | Whole **paise / centavos** as integers. Parsed from text by string surgery, never through a binary float. |
| Quantity | Whole **milligrams / microlitres / pieces**. A pack measured by weight cannot be broken into units measured by volume — the tool refuses rather than converting. |
| Wastage | Applied to the **quantity acquired**, not to the money. Saleable quantity is cut down to a whole base unit. |
| Whole units | Cut down. The leftover is reported, with its share of a unit. |
| Cost per unit | Rounded **up** to the next minor unit; the exact fraction and the resulting residue are both shown. |
| Percentages | Half away from zero, 2 decimals. |
| Too large | A product that JavaScript cannot hold exactly is **refused with a message**, never truncated. |

## Install and run

No build, no dependencies, no server. Open `index.html` in a browser, or:

```sh
git clone https://github.com/Sreenivas-Sadhu-Prabhakara/tingi-repack-bulk-break-pricing.git
cd tingi-repack-bulk-break-pricing
python3 -m http.server 8000      # then open http://127.0.0.1:8000/
```

Run the tests (Node 18 or later, no packages to install):

```sh
node --test
```

The tests are the specification: they assert every figure in this README as an exact integer in
minor units, including the 25 kg / 250 g worked example, the free-goods case, the sack that does not
divide evenly, the wastage that leaves a fractional unit, the unreachable target, and that the
per-unit costs sum back to the bulk cost within the stated residue.

## Scope and accuracy — what it does NOT do

- It does **not** decide whether any packaging, labelling or net-quantity rule applies to you, or
  from what point. It names the enactments and points at the sibling tool.
- It prints **no compliant declaration**. The label is this tool's own working layout and says so.
- It ships **no wastage figure, no chargeable increment and no target margin**. Those are yours.
- It knows nothing about your competitors' prices. The "most the customer will pay" figure is your
  own judgement, not a market reading.
- It is not stock control, a ledger, a cash book or a GST/VAT calculator. It prices one break of one
  bulk pack. Tax treatment of a repacked sale is not modelled at all.
- It stores nothing. Everything lives in the page while it is open; reloading clears it. There are
  **no network calls of any kind** — nothing you type leaves your device, and the page's
  Content-Security-Policy allows no external script, style or font.

## Licence

MIT — see [LICENSE](LICENSE). Part of [Open MSME](https://sreenivas-sadhu-prabhakara.github.io/openmsme/).
