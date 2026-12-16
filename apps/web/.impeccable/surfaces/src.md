---
version: 1
slug: "src"
primary_target: "src"
related_targets: []
---

# Merchant + supplier app (apps/web)

Scope: every screen of the web app — merchant (Home, Bill, Udhaar, customer detail, Stock, Pools + map, Settings), supplier (Orders, Products), login. Mode: Operate. Audience: kirana owner at the counter on an Android phone, one hand free, bright daylight; supplier at a godown; judges on a projector.
Unresolved: none blocking. Decision page skipped at the user's instruction ("build yourself, only ask for very critical decisions"); assigned direction built unattended.

## Direction contract
THESIS: The app is the shop's painted signboard brought to the counter: the few numbers that matter (bill total, credit score, rupees saved) are painted plates you read from a metre away, and everything else is a quiet, standard, thumb-reachable mobile tool. It refuses the fintech default of white cards and a blue accent on grey.
OWN-WORLD: Signwriter enamels on a cool lime-washed wall: haldi yellow (#F2B91D) owns the top bar and active tab; board black (#1C1A17) ink; bottle green (#13603F) for confirm/paid/good; sindoor red (#C21E2A) for risky/overdue; kesar amber (#B86E00) for watch; shutter indigo (#2A3F8F) for pools/neighbours. Plates: solid enamel field, a painted inset keyline, Teko numerals with a 2px painted letter shadow. UI text in Hind (Latin + Devanagari so Hindi transcripts render in-family). Lucide icons, 1.75 stroke.
STORY: Merchant opens to today's sales and what needs attention (risky udhaar, low stock with a pool that saves money), holds the mic to bill, sees the draft and the customer's score plate, confirms. Supplier sees combined orders and moves them along.
FIRST VIEWPORT: 390x844. Haldi top bar with shop name + bell/settings. Today's sales as a black plate with yellow numerals; below it the copilot strip (red risky-customer row, low-stock row with "save ₹X in pool" action). Bottom tab bar: Home, Udhaar, Bill (raised round mic, centre), Stock, Pools; Bill is the primary action.
FORM: grounded candidate 4 of 6 (hand-painted shop signboards), seed:460fa734d4cbf58f
FINISH: unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance
