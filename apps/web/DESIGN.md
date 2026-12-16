---
name: KhataSync
description: A kirana counter tool painted like the shop's own signboard; enamel plates for the numbers that matter, a quiet thumb-reachable tool for everything else.
colors:
  haldi: "#f2b91d"
  haldi-deep: "#d9a210"
  haldi-wash: "#fdf1c9"
  ink: "#1c1a17"
  ink-2: "#47443d"
  ink-3: "#66625a"
  plate-cream: "#e9dfc4"
  wall: "#eaeee8"
  wall-2: "#dde3dc"
  board: "#f6f8f4"
  paper: "#ffffff"
  line: "#cfd6ce"
  green: "#13603f"
  green-wash: "#dcefe4"
  red: "#c21e2a"
  red-wash: "#fbe3e2"
  amber-field: "#b86e00"
  amber: "#9a5800"
  amber-wash: "#fbecd2"
  indigo: "#2a3f8f"
  indigo-wash: "#e2e7f7"
typography:
  display:
    fontFamily: "Teko, Hind, sans-serif"
    fontSize: "clamp(44px, 13vw, 60px)"
    fontWeight: 600
    lineHeight: 0.95
    letterSpacing: "0.005em"
  display-sign:
    fontFamily: "Teko, Hind, sans-serif"
    fontSize: "clamp(48px, 15vw, 72px)"
    fontWeight: 600
    lineHeight: 0.9
  headline:
    fontFamily: "Teko, Hind, sans-serif"
    fontSize: "26px"
    fontWeight: 600
    lineHeight: 0.9
    letterSpacing: "0.01em"
  score:
    fontFamily: "Teko, Hind, sans-serif"
    fontSize: "21px"
    fontWeight: 600
    lineHeight: 1
  title:
    fontFamily: "Hind, Noto Sans Devanagari, system-ui, sans-serif"
    fontSize: "19px"
    fontWeight: 700
    lineHeight: 1.15
  body:
    fontFamily: "Hind, Noto Sans Devanagari, system-ui, sans-serif"
    fontSize: "16px"
    fontWeight: 400
    lineHeight: 1.45
    fontFeature: "tnum"
  label:
    fontFamily: "Hind, Noto Sans Devanagari, system-ui, sans-serif"
    fontSize: "14px"
    fontWeight: 700
    lineHeight: 1.2
  meta:
    fontFamily: "Hind, Noto Sans Devanagari, system-ui, sans-serif"
    fontSize: "14px"
    fontWeight: 400
    lineHeight: 1.45
  tab:
    fontFamily: "Hind, Noto Sans Devanagari, system-ui, sans-serif"
    fontSize: "12.5px"
    fontWeight: 700
rounded:
  score: "5px"
  plate: "6px"
  card: "8px"
  control: "10px"
  panel: "14px"
  composer: "18px"
  pill: "999px"
spacing:
  hair: "4px"
  tight: "8px"
  list: "10px"
  stack: "12px"
  row: "13px 14px"
  gutter: "16px"
  section: "22px"
components:
  plate:
    backgroundColor: "{colors.ink}"
    textColor: "{colors.haldi}"
    typography: "{typography.display}"
    rounded: "{rounded.plate}"
    padding: "14px 18px 12px"
  plate-good:
    backgroundColor: "{colors.green}"
    textColor: "{colors.paper}"
    rounded: "{rounded.plate}"
  plate-watch:
    backgroundColor: "{colors.amber-field}"
    textColor: "{colors.paper}"
    rounded: "{rounded.plate}"
  plate-risky:
    backgroundColor: "{colors.red}"
    textColor: "{colors.paper}"
    rounded: "{rounded.plate}"
  plate-haldi:
    backgroundColor: "{colors.haldi}"
    textColor: "{colors.ink}"
    rounded: "{rounded.plate}"
  plate-indigo:
    backgroundColor: "{colors.indigo}"
    textColor: "{colors.paper}"
    rounded: "{rounded.plate}"
  score-chip:
    backgroundColor: "{colors.ink}"
    textColor: "{colors.paper}"
    typography: "{typography.score}"
    rounded: "{rounded.score}"
    padding: "3px 8px 1px"
    width: "52px"
  button-primary:
    backgroundColor: "{colors.green}"
    textColor: "{colors.paper}"
    typography: "{typography.body}"
    rounded: "{rounded.control}"
    padding: "0 18px"
    height: "48px"
  button-primary-hover:
    backgroundColor: "#0e4f33"
  button-danger:
    backgroundColor: "{colors.red}"
    textColor: "{colors.paper}"
    rounded: "{rounded.control}"
    height: "48px"
  button-danger-hover:
    backgroundColor: "#a3161f"
  button-haldi:
    backgroundColor: "{colors.haldi}"
    textColor: "{colors.ink}"
    rounded: "{rounded.control}"
    height: "48px"
  button-haldi-hover:
    backgroundColor: "{colors.haldi-deep}"
  button-secondary:
    backgroundColor: "{colors.paper}"
    textColor: "{colors.ink}"
    rounded: "{rounded.control}"
    height: "48px"
  button-ghost:
    textColor: "{colors.ink}"
    padding: "0 10px"
    height: "40px"
  button-small:
    padding: "0 12px"
    height: "38px"
  chip:
    backgroundColor: "{colors.paper}"
    textColor: "{colors.ink-2}"
    rounded: "{rounded.pill}"
    padding: "0 14px"
    height: "38px"
  chip-selected:
    backgroundColor: "{colors.ink}"
    textColor: "{colors.haldi}"
  status-good:
    backgroundColor: "{colors.green-wash}"
    textColor: "{colors.green}"
    rounded: "{rounded.pill}"
    padding: "2px 9px"
  status-risky:
    backgroundColor: "{colors.red-wash}"
    textColor: "{colors.red}"
    rounded: "{rounded.pill}"
    padding: "2px 9px"
  status-watch:
    backgroundColor: "{colors.amber-wash}"
    textColor: "{colors.amber}"
    rounded: "{rounded.pill}"
    padding: "2px 9px"
  input:
    backgroundColor: "{colors.paper}"
    textColor: "{colors.ink}"
    rounded: "{rounded.control}"
    padding: "10px 14px"
    height: "48px"
  panel:
    backgroundColor: "{colors.board}"
    rounded: "{rounded.card}"
  list-row:
    padding: "{spacing.row}"
    height: "60px"
  topbar:
    backgroundColor: "{colors.haldi}"
    textColor: "{colors.ink}"
    typography: "{typography.headline}"
    height: "56px"
  tabbar:
    backgroundColor: "{colors.paper}"
    textColor: "{colors.ink-3}"
    typography: "{typography.tab}"
    height: "68px"
  mic-disc:
    backgroundColor: "{colors.haldi}"
    textColor: "{colors.ink}"
    rounded: "{rounded.pill}"
    size: "62px"
  toast:
    backgroundColor: "{colors.ink}"
    textColor: "{colors.paper}"
    rounded: "12px"
    padding: "12px 16px"
---

# Design System: KhataSync

## Overview

**Creative North Star: "The Signwriter's Counter"**

The app is the shop's hand-painted signboard brought down to the counter. A kirana's board is enamel on tin: a flat field of haldi yellow or board black, letters cut in a condensed sign face, a painted keyline just inside the edge, a hard offset shadow behind each letter. The system keeps that grammar for the few numbers that matter (sales today, a customer's credit score, udhaar outstanding, rupees saved in a pool) and keeps everything else quiet and standard: a sentence-case Hind list, a 48px button, a thumb-reachable tab bar. One loud thing per screen, read from a metre away; the rest is a tool.

The ground is a cool lime-washed wall (#eaeee8), not white, and the board-off-white panels sit on it with a hairline. Colour is semantic signwriting: green confirms and means paid or good, red means risky or overdue, amber means watch, indigo means neighbours and pools, haldi owns the shop's own identity (top bar, the mic, the active tab). Density is phone-first and one-handed: 16px gutters, 60px rows, a raised round Bill mic in the centre of the tab bar. On a projector the phone column stays a phone, and the shop's name hangs beside it as a wall sign.

It refuses the fintech default of white cards and a blue accent on grey, and it must not borrow any Paytm identity (logo, wordmark, brand blue).

**Key Characteristics:**
- Enamel plates: solid field, inset painted keyline, Teko numerals with a 2px hard letter shadow.
- Band colours carry meaning everywhere: plate field, score chip, status pill, row meta, meter fill.
- Haldi top bar with a 2px ink rule; white tab bar with a haldi-deep active tick and a raised haldi mic.
- Hind for all UI text (Latin and Devanagari in one family); Teko only for painted numbers and sign names.
- Lucide line icons at the library's default 2px stroke (the contract named 1.75; the build ships 2), sitting in 40px washed squares at the start of list rows.

## Colors

Signwriter enamels on a cool lime-washed wall: a few saturated fields on a quiet grey-green ground, every hue tied to a meaning.

### Primary
- **Haldi Yellow** (haldi): the shop's own colour. Top bar, the Bill mic disc, the haldi plate, the haldi button, the "me" pin and pill, text selection. Never a status colour.
- **Haldi Deep** (haldi-deep): pressed/hover haldi, the active tab tick, today's bar in the sales chart.
- **Haldi Wash** (haldi-wash): the input focus halo only.

### Secondary
- **Bottle Green** (green): confirm, paid, good band. Primary button, good plate and score chip, meter fill, pool pin, text caret.
- **Sindoor Red** (red): risky band and overdue. Danger button (confirm on a risky customer), risky plate and chip, risky row meta, recording mic, error toast.
- **Kesar Amber Field** (amber-field): the watch band as a field (plate, score chip, meter). **Kesar Amber Text** (amber) is the darker step used for amber text and icons on washes, where the field value fails contrast.

### Tertiary
- **Shutter Indigo** (indigo): neighbours and pools. Pool plate, pool tier track, "join a pool and save" links, other shops' map pins.

### Neutral
- **Board Black** (ink): primary text, the default plate field, selected chips, toasts, focus outline, keylines on haldi elements.
- **Smoke Ink** (ink-2) and **Dust Ink** (ink-3): secondary text and labels; meta, hints, inactive tabs, axis labels.
- **Plate Cream** (plate-cream): labels and subtitles on the ink plate and the wall sign.
- **Lime Wash Wall** (wall): page ground and the quiet lead-icon square. **Wall Shadow** (wall-2): segmented track, meter and chart troughs, skeleton.
- **Board Off-White** (board): panels and sheet cards. **Paper** (paper): inputs, buttons, chips, the receipt, the composer, the tab bar.
- **Lime Hairline** (line): all borders and row dividers.
- Each band also has a **wash** (green-wash, red-wash, amber-wash, indigo-wash) used behind lead icons, status pills and notices, always with the band colour as the text.

### Named Rules
**The Band Is the Meaning Rule.** Green, amber, red and indigo are reserved for good, watch, risky and pools. A band colour never decorates; if it appears, it is saying something about money or risk.

**The Haldi Belongs to the Shop Rule.** Haldi marks the shop's identity and the counter's primary verb (the mic). It is never used for a status, a warning, or a chart series other than "today".

**The Two Ambers Rule.** Amber has a field value (amber-field) for plates, chips and meters with white text, and a text value (amber) for type and icons on the amber wash. Do not swap them.

## Typography

**Display Font:** Teko (with Hind, sans-serif), self-hosted variable 300 to 700
**Body Font:** Hind (with Noto Sans Devanagari, system-ui, sans-serif), self-hosted 400 and 700

**Character:** Teko is the condensed signwriter's face, tall and tight, used only where a number or a name is being painted. Hind is a plain, legible Indian-made sans that renders Hindi transcripts in the same family as the English UI.

### Hierarchy
- **Display** (Teko 600, clamp(44px, 13vw, 60px), 0.95): the plate numeral. One per screen. Carries a 2px hard letter shadow.
- **Display Sign** (Teko 600, clamp(48px, 15vw, 72px), 0.9): the login board and the 54px projector wall sign; 3px red letter shadow.
- **Headline** (Teko 600, 26px, 0.9): the shop name in the top bar.
- **Score** (Teko 600, 21px, 1): the band-coloured score chip. Teko at 24px (500) also voices the empty receipt prompt, and at 34px the supplier quantity and value figures.
- **Title** (Hind 700, 19px, 1.15): section heads. Page titles on secondary screens run at 22px; sheet card heads at 17px.
- **Body** (Hind 400, 16px, 1.45): everything else; row titles at 16px 700. Tabular numerals are on globally.
- **Label** (Hind 700, 14px): plate labels, field labels, chip and button-small text at 14.5px.
- **Meta** (Hind 400, 14px): row meta, section asides, hints at 13.5px. Status pills at 13px 700; tab labels at 12.5px 700.

### Named Rules
**The Painted Number Rule.** Teko is for numbers and sign names that are meant to be read from across the counter. It never sets a sentence, a button, a label or a heading.

**The Sentence Case Rule.** Labels are sentence-case Hind, never uppercase-tracked. "Sales today", not a spaced capital kicker.

## Layout

A single phone column, max 520px, centred on the wall; above 560px it gains a 1px hairline and the deep shadow so it reads as a device on a projector. Pages pad 16px at the sides and leave room for the 68px fixed tab bar; vertical rhythm is 22px between sections, 10px inside a section, 12px in stacks. Rows are at least 60px tall with 13px 14px padding; every tap target is at least 44px (icon buttons), 48px (buttons, inputs) or 38px (small buttons and chips).

The top bar is sticky at 56px. The Bill composer is sticky just above the tab bar. Plates lead the page they summarise, full width.

Above 1100px a wall sign (the shop name on an ink board, Hindi name underneath, one line of description) hangs fixed to the left of the phone column. The supplier app uses a wide shell (max 1080px) with haldi tabs under the top bar; its orders run as an auto-fill grid of 320px cards, and at 900px and above each order becomes a two-pane card (summary left, actions and shop table right).

## Elevation & Depth

Mostly flat: depth comes from the wall/board/paper tonal steps and 1.5px hairlines. Two soft, ink-tinted shadows exist. The painted letter shadow on plate numerals is a signwriting device, not elevation.

### Shadow Vocabulary
- **Resting** (`box-shadow: 0 1px 2px rgb(28 26 23 / 0.07), 0 3px 10px rgb(28 26 23 / 0.05)`): plates, the map, the selected segment.
- **Lifted** (`box-shadow: 0 2px 4px rgb(28 26 23 / 0.1), 0 10px 28px rgb(28 26 23 / 0.12)`): things that float over content: the mic disc, the composer, toasts, the phone column on wide screens.
- **Painted letter shadow** (`text-shadow: 2px 2px 0 <band shadow>`): plate numerals only; 3px on the sign boards. Each plate band has its own dark shadow (red behind haldi-on-ink, deep green, deep brown, deep maroon, deep indigo; a white 55% shadow on the haldi plate).

### Named Rules
**The Flat Panel Rule.** Panels, rows, chips and inputs carry no shadow; they separate by tone and hairline. Shadow is for plates (resting) and floating controls (lifted).

## Shapes

Small, firm corners that read as cut tin rather than soft app cards: score chip 5px, plate 6px, panel and receipt 8px, controls 10px, notices and map 14px, composer 18px, and fully round for chips, pills, status, the mic and icon buttons. Borders are 1.5px hairlines in line colour; ink borders (1.5 to 2px) appear only on haldi elements (top bar rule, mic, haldi button) and the receipt, where they make the sign edge. The plate keyline is an inset outline (1.5px, 70% of the plate's foreground, offset -6px), which gives the double-frame look of a painted board. Dashed lines mark the receipt head and disabled buttons.

## Components

### Plates (signature)
The painted signboard number. One per screen, at the top of the page it summarises.
- **Field:** ink with haldi numerals by default (sales today, supplier orders); green, amber-field, red for a customer's score band; haldi for udhaar outstanding; indigo for pools.
- **Anatomy:** 14px 700 label in the plate's light tint, Teko display numeral with the band's painted shadow, 14.5px subtitle stating the context in words.
- **Edge:** 6px radius, inset 1.5px keyline at -6px, resting shadow.

### Score Chip
A miniature plate: Teko 21px on the band field, white numerals, 5px radius, min-width 52px. Sits at the end of list rows and next to the customer name in the bill draft. Always paired with an accessible label naming the band.

### Buttons
- **Shape:** gently cut corners (10px), 48px tall, 0 18px padding, Hind 700 16px, 20px icons.
- **Primary:** bottle green on white text; hover darkens. Confirm on the bill is 56px block.
- **Danger:** sindoor red; replaces primary when confirming a bill for a risky customer (warn, never block).
- **Haldi:** haldi with an ink border; shop-identity actions.
- **Secondary:** paper with a hairline; hover deepens the border to dust ink.
- **Ghost:** underlined ink text, 40px; the pool variant is indigo.
- **Disabled:** transparent, dust-ink text, dashed hairline border; never a faded fill.
- **Press:** 1px drop on active; 150ms ease-out-expo transitions.

### Chips and Segmented
- **Chip:** 38px pill, paper with hairline, ink-2 700 text; selected is ink with haldi text. Counts inside at 400.
- **Segmented:** wall-2 track, 4px inset; selected segment is paper with resting shadow, or ink with haldi when the choice is udhaar.

### Status Pills and Notices
- **Status:** 13px 700 pill on the band wash with band-coloured text (good, risky, watch, indigo, quiet).
- **Notice:** 14px-radius box on the band wash with a band-tinted border and deep band text; used for the "all healthy" state and inline warnings.

### Cards / Containers
- **Panel:** board off-white, 8px radius, 1.5px hairline, no shadow, holding a list of rows divided by 1px hairlines. Rows hover to paper.
- **Lead icon:** 40px square, 10px radius, band wash with band-coloured Lucide icon.
- **Receipt:** paper with a 1.5px ink border and a dashed head rule; lines are name, stepper, amount.

### Inputs / Fields
- **Style:** 48px, paper, 1.5px hairline, 10px radius (14px inside the composer). Labels are 14px 700 ink-2 above.
- **Focus:** border turns ink with a 3px haldi-wash halo. Global focus-visible is a 3px ink outline offset 2px.
- **Error:** 14px 700 red text below.

### Navigation
- **Top bar:** haldi, 56px, 2px ink bottom rule; shop name in Teko 26px with the address in 12.5px below; a 44px round settings button whose small ink dot appears only when Telegram is unlinked.
- **Tab bar:** fixed white bar, 68px, five columns (Home, Udhaar, Bill, Stock, Pools), 24px icons over 12.5px 700 labels in dust ink; active is ink with a 4px haldi-deep tick at the top.
- **Bill mic:** a 62px haldi disc with a 2px ink ring and lifted shadow, raised 22px above the bar; scales to 0.94 on press.
- **Supplier tabs:** haldi strip under the top bar with ink 4px underline on the active tab.

### Voice Composer
Sticky paper card (18px radius, lifted shadow) above the tab bar: a 56px haldi mic beside the text input, the copilot's reply below with a 28px ink avatar disc in haldi. Recording turns the mic red, scales it to 1.06 and pulses a red ring outward (1.1s); reduced motion stops it.

## Do's and Don'ts

### Do:
- **Do** put at most one plate at the top of a screen, and make it the number the merchant came for.
- **Do** colour every risk or money signal by band (good green, watch amber, risky red, pools indigo) consistently across plate, chip, pill, meta and meter.
- **Do** state the money in words beside every number: plate subtitles, "save ₹X in pool", "owes ₹X after this".
- **Do** keep tap targets at 44px or more and primary actions at 48px, within thumb reach of the tab bar.
- **Do** use Hind for every piece of UI text and Teko only for painted numbers and sign names.
- **Do** use the amber text value (#9a5800) for amber type on washes and the amber field (#b86e00) only for filled surfaces.

### Don't:
- **Don't** use white cards with a blue accent on grey; the ground is the lime wall and the accents are enamels.
- **Don't** use any Paytm logo, wordmark or brand blue.
- **Don't** use haldi or any band colour decoratively.
- **Don't** add uppercase tracked labels or kickers above headings; labels are sentence-case Hind.
- **Don't** add box shadows to panels, rows, chips or inputs; only plates and floating controls carry shadow.
- **Don't** set a heading, button or sentence in Teko.
