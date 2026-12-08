# English Unit: design system

| | |
| --- | --- |
| Status | Built and used by every unit screen. Checked by hand in a desktop browser (Hebrew and English, full width and 375 px) during steps 7 to 10, on 2026-12-08; the bar again after it was reorganised the same day (section 4), from 1440 down to 360 px. No audit by an accessibility expert and no test with assistive technology users. The contrast of the colour pairs was computed from the tokens on 2026-12-08 (section 3); three pairs fall short (section 9). |
| Verified against | The code at commit 57f71f1, with the bar and the part cards as the commit that changed this row left them; `DESIGN.md` (the product's Ocean identity), sections 1 to 10 |
| Code described | `components/english-unit/ui/` (`tokens.module.css`, `ui.module.css`, `ui.tsx`), `components/english-unit/shell/`, the CSS modules of each area (`aria`, `content`, `legal`, `room`, `shell`, `student`, `teacher`), `components/podtask/neural-mind.tsx` |
| Open items | Section 9 |

The unit extends PodTask's own design language (`DESIGN.md`, the Ocean
identity) rather than inventing one: the clarity of an exam system, the
restraint of a premium product, and Aria as the one living element. The
specification's principles, and how the unit meets them:

| Principle | In the unit |
| --- | --- |
| Clear visual hierarchy, open space, good type | One page width (1120 px), generous gutters, two typefaces (section 2), one main action per screen |
| Few actions per screen | The home has one main button and two more actions (`STUDENT-DASHBOARD.md`, section 3); the room has one step at a time |
| Very few nested containers | One card surface (`Card`) on the cream page; a section is a heading and its content |
| Short, precise motion | Transitions of 150 to 160 ms on one easing curve; the neural mind is the only continuous motion apart from loading shapes (section 6) |
| No exaggerated glass, gradients or glows; no clutter of tags and icons; nothing childish | Flat surfaces with soft shadows; icons only where they carry meaning, always with words |
| Nothing that looks interactive and does not work | An action that is not available is not offered as a working control: the screen says why in words (for example, Part C with no published clip, or project upload with no reading service). A button is disabled only while another change on the same screen is running. |
| Excellent on desktop, tablet and phone | Every page is laid out for 375 px and up; tables break words only when a word is longer than its column |
| Hebrew RTL and English LTR, fully | Logical properties only; English inside Hebrew is isolated (section 5) |
| No jumps during a conversation | The room keeps the player and Aria in place between steps; skeletons hold the shape of a page while it loads |

## 1. Scope

The tokens live on the unit's own root element (`EuRoot`, class
`tokens.root`, attribute `data-eu-root`). Nothing of the unit's styling
reaches any other screen of PodTask, and the unit looks the same whatever
skin the rest of the app is in. Its components are used only inside the
unit.

## 2. Tokens

`components/english-unit/ui/tokens.module.css`.

| Group | Tokens |
| --- | --- |
| Navy (Aria's presence, text) | `--eu-navy` #203b50, `--eu-navy-2` #2c5069, `--eu-navy-deep` #1c3447, `--eu-ink-2` #3d5466, `--eu-muted` #55656f |
| Teal (the one primary action) | `--eu-teal` #187d83, `--eu-teal-hover` #146a6f (also teal text), `--eu-teal-wash` #e4f1f0 |
| Sand and sun | `--eu-sand` #d6a66c, `--eu-sand-ink` #7d5727, `--eu-sand-wash` #f8efe2, `--eu-sun` #f8c163 (the yellow check) |
| Surfaces and lines | `--eu-bg` #f6f5f1 (the cream page), `--eu-white`, `--eu-line` #e7e4dc, `--eu-line-strong` #cfcabd |
| Danger (destructive actions only) | `--eu-danger` #a8362b, `--eu-danger-wash` #fae9e5 |
| On navy | `--eu-on-navy` #fbfaf6, `--eu-on-navy-muted` #c9d6dd |
| Shape | radius 28 px (hero), 20 px (card), 12 px (controls); two soft navy shadows |
| Motion | `--eu-ease` cubic-bezier(0.2, 0.7, 0.2, 1) |
| Type | Heebo for Hebrew, Manrope for English (`:lang(en)`), a monospace for codes; 16 px base, line height 1.6 |
| Layout | page 1120 px, gutter clamp(16 px, 4vw, 40 px) |

No green and no alarming red: a level or a result is never told by colour,
and red is kept for the one control that deletes something.

## 3. Contrast

Computed from the tokens (WCAG relative luminance), 2026-12-08:

| Pair | Ratio | Use |
| --- | --- | --- |
| navy on cream | 10.7 | Body text |
| ink-2 on cream | 7.2 | Secondary text |
| muted on cream / on white | 5.5 / 6.0 | Hints, captions |
| teal-hover on white / cream / teal wash | 6.3 / 5.8 / 5.5 | Teal text: text buttons, links, the teal pill, a chosen option |
| white on teal | 4.9 | The primary button |
| on-navy / on-navy-muted on navy | 11.2 / 7.9 | Text in Aria's panel |
| sun on navy | 7.1 | The yellow check |
| sand-ink on sand wash | 5.7 | The sand pill |
| danger on white / on danger wash | 6.5 / 5.5 | Destructive actions, errors |
| teal on white | 4.9 | Borders of a chosen option, the focus ring |

Three pairs fall short and are listed in section 9: the field borders, the
placeholder text, and two teal text styles of the content screens.

## 4. Primitives

`components/english-unit/ui/ui.tsx`. Hand-written, like the rest of PodTask's
UI. Accessibility is part of each primitive, not of the screens that use
them.

| Primitive | What it guarantees |
| --- | --- |
| `Button`, `ButtonLink` | Seven tones (primary, secondary, quiet, on navy, ghost on navy, text, danger), three sizes; every target at least 44 px (large: 56 px). A pending button says so to assistive technology and cannot be pressed twice. A link shows its pending state while the next page loads (`useLinkStatus`). |
| `IconButton` | An icon-only button always has a label. |
| `En` | English inside a Hebrew screen: `lang="en"`, `dir="ltr"` and the English typeface, so it reads and is spoken correctly. |
| `SrOnly`, `Eyebrow`, `Card`, `Pill` | Text for screen readers only; a small heading line; the one card surface; a pill in four tones. |
| `DoneMark` | The yellow check of a step that is done (`DESIGN.md`, section 3). It decorates; the words beside it say what is done. |
| `Notice` | A message in the page. It announces itself only when it appears after an action (`status`, or `alert` for an error), never when it is part of the page from the start. |
| `Skeleton`, `Spinner` | Loading shapes, hidden from assistive technology. Every route has a skeleton, so a click changes the page at once. |
| `Field`, `TextInput`, `TextArea` | A label tied to its control; a hint and an error tied by `aria-describedby`. An error announces itself, except in a form that checks every field and moves focus to the first wrong one, so that several errors are not read together. |
| `Choices` | Real radio inputs in a `fieldset` with a legend. |
| `Dialog` | The platform's own `<dialog>`: focus is trapped and returned by the browser; Escape closes it. |
| `focusInView` | Moves focus to an element and scrolls it clear of the sticky bar (WCAG 2.4.11). |
| `flipInRtl` | Mirrors an arrow that means forward or back in a right-to-left page. |

**The bar** (`shell/shell.module.css`) has three places that never mix: the
brand; the area's sections, as tabs set apart from the brand by a hairline,
the current one underlined in teal on the bar's edge and marked
`aria-current="page"`; and the account with the interface language. The
student's account is one control, her initial with her name over her level,
that leads to her settings. When one row no longer fits, the sections take
a row of their own under the brand and the account, shared evenly: the
student's bar from 1080 px down, the teacher's always (in English its
sections need more than the page's 1120 px), and every bar on a phone
(640 px and down). The widths were measured in English, the longer
language, with the longest name the bar shows, plus room for a scrollbar.

## 5. Languages and direction

- Every string exists in Hebrew and English
  (`lib/i18n/messages/english-unit/*.{he,en}.json`). Hebrew addresses the
  student in the feminine, as PodTask does.
- Layout uses logical properties only (`margin-inline-start`,
  `inset-inline-*`), so one stylesheet serves both directions. No unit
  stylesheet uses `left`, `right`, `margin-left` or `text-align: left`.
- English inside Hebrew goes through `En` (90 places). Text a person wrote,
  whose language is unknown (a project title, her own words, a passage from
  her document), is isolated with `dir="auto"` or `<bdi dir="auto">`.
- Questions, clips and Aria's speech are in English; the interface around
  them follows the student's choice.

## 6. Aria and motion

Aria is the neural mind PodTask already has (`components/podtask/neural-mind.tsx`),
placed on a navy panel. It is the only continuous motion in the unit, and
its state follows what really happens (`NEURAL-INTERFACE.md`). With reduced
motion it draws one still frame. It stops when it is off screen or the tab
is hidden, and its pixel ratio is capped at 1.5.

Everything else moves briefly: transitions of 150 to 160 ms on one easing
curve. The loading shapes loop (a 700 ms spinner, a 1.4 s shimmer). With
`prefers-reduced-motion` every animation and transition is cut to almost
nothing. In Windows high-contrast mode borders and the focus ring stay
visible.

## 7. Focus and keyboard

One focus ring everywhere: 2 px teal, 2 px from the element; white on navy.
Every page with a bar has a skip link to its content. The room has no bar:
the whole page is the conversation, inside `main`. After an action that removes the
control that made it, focus moves to the heading of its section, so the
keyboard and a screen reader stay where the change happened. Dialogs return
focus to what opened them.

A card that opens something is one link whose area covers the card (the
part cards on the student's home: `.partLink` and its `::after`). The whole
card is the target and the focus ring goes around the card, while the
link's own words stay in sight, so it is clear what a click does.

## 8. Phones

Every page was checked at 375 px in a desktop browser. A shell fix keeps a
wide table from widening the page (the grid's one column is
`minmax(0, 1fr)`). On a phone every bar takes two rows: her name gives way
to her initial while her level stays, and in the student's and the
teacher's bar the language switch keeps only its globe. Both keep their
full accessible names, and the bar was checked at 375 and 360 px. Not
checked on a real phone or tablet (section 9).

## 9. Open items

1. **Field borders.** Text fields and the option cards are outlined in
   `--eu-line-strong` (#cfcabd): 1.6:1 against white. WCAG 1.4.11 asks 3:1
   for the boundary that identifies a field. A border of #7f857c (3.8:1 on
   white, 3.5:1 on cream) would meet it. To fix before release.
2. **Placeholder text** (#7b8992) is 3.6:1 on white, under the 4.5:1 that
   text needs. To fix before release (for example, `--eu-muted`).
3. **Two teal text styles of the content screens** (`.good` and `.link` in
   `content.module.css`) use `--eu-teal`: 4.9:1 on white but 4.5:1 on cream,
   on the edge. They should use `--eu-teal-hover`, as every other teal text
   does.
4. Every unit page has the same browser title. Each page needs its own
   (WCAG 2.4.2).
5. Some screens still move focus with a plain `focus()` (the home and the
   content screens) and should use `focusInView`.
6. Field errors announce themselves one by one. A form with several
   problems at once could announce several alerts.
7. No check on a real phone or tablet, with a screen reader (VoiceOver,
   TalkBack, NVDA), or by an accessibility expert. IS 5568 compliance is a
   claim of this design, not a certified result.
8. No static check that every message key exists in both languages.
