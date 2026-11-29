# Podtask — design guidelines (נוהל עיצוב)

The "Ocean" identity, introduced 2026-11-29 in podtask2. Every Ocean screen,
state and component follows this document.

**Where it applies.** Ocean is an opt-in skin, like the GPT-Live engine: a
browser that opens `/test` gets it (cookie `pt_skin=ocean`, `/test?off`
removes it); non-production deployments (test.podtask.org, local dev) show it
to everyone who has not switched it off; everyone else on podtask.org keeps
the current look. Mechanics: `lib/theme/skin.ts`, `<html data-skin="ocean">`,
CSS in `styles/themes/ocean/*.css` (every rule under `[data-skin="ocean"]`,
loaded after the forest files), components branch on `useOcean()` (client)
or `getSkin()` (server). An Ocean browser always runs the forest layouts
underneath, so changes for Ocean must never alter what default browsers see.

## 1. What the product has to feel like

Podtask changes how people learn with AI. It must read as:

- **Quiet intelligence**: advanced technology that never shouts to prove itself.
- **Belonging and confidence**: a place where a student feels free to ask, try,
  get it wrong and move on. Not an exam hall, not a surveillance tool.
- **Academic seriousness**: something a university head trusts on sight.
- **Real innovation**: built new for a new generation, not an old LMS with AI glued on.
- **Humanity**: technology at the heart, the person at the centre.
- **Optimism**: you can always understand more and do better.

The two tests: an institution head thinks *"this is what the future of education
looks like"*; a student thinks *"I can succeed here"*, and leaves feeling a bit
more capable than when they came in.

**Design language**: mature, precise, elegant, international minimalism. Not
childish, not a cold corporate tool, not a generic SaaS template. Every
component, gap, heading, animation and button has to earn its place. Minimal is
not empty; warm is not unprofessional. Rich in content, simple to use.

**UX rules**

- Lower cognitive load, never add to it: one clear next step per screen.
- Show opportunities, not only obligations; progress, not only grades;
  direction, not confusion.
- No artificial pressure: no leaderboards, streak guilt, red countdowns,
  noisy alerts or addictive loops. Deadlines are stated calmly (`בעוד 3 ימים`).
- Aria (אריה) is a host who wants the student to succeed. Copy speaks to the
  student warmly, in Hebrew feminine second person by default.

## 2. Colour

| Token | Hex | RGB var | Use |
|---|---|---|---|
| Navy | `#203B50` | `--ink`, `--navy` | Text, hero panels, Aria's stage, active tabs |
| Teal | `#187D83` | `--cyan` | The one primary action, links, focus, "next" |
| Sand | `#D6A66C` | `--sand` | Topic chips, progress fills, "needs upload" badge (fill only) |
| Cream | `#F6F5F1` | `--bg` | Page background (most of the app) |
| White | `#FFFFFF` | `--white` | Cards, inputs, menus |

Supporting: muted text `#5A6B78` (`--muted`), hairline `#E7E4DC` (`--line`),
secondary ink `#3D5466` (`--ink-2`), teal hover `#146A6F` (`--accent-hover`),
teal wash `#E4F1F0` (`--accent-bg`), sand ink `#8A6230` (`--sand-ink`, the only
way sand appears as text on light surfaces), sand wash `#F8EFE2` (`--sand-bg`),
warm error `#B84034` (`--danger`) on `#FAE9E5` (`--danger-bg`).

- The page is cream; content sits on white cards. Navy is reserved for hero
  panels and Aria's presence (dashboard hero, processing, the interview stage,
  report header). One navy panel per screen at most.
- Teal marks the single most important action on a screen. A second action is
  outlined teal or quiet (white with hairline).
- Sand never carries body text on cream or white (contrast). On navy, sand
  outlines with `#F0DCC0` text are fine (topic chips).
- Navy hero gradient: `radial-gradient(900px 520px at 16% 40%, #2C5069, #203B50 62%, #1C3447)`.

## 3. The yellow check (סימן ה-V הצהוב)

The yellow circle with a navy check from the Podtask icon is a core motif.
Component: `CheckBadge` (`components/podtask/check-badge.tsx`), yellow `#F8C163`
(`--sun`), check `#203B50`.

- Use it for every "done" moment: submitted, ready, completed step, answered
  question, feedback ready, a successful upload, a finished interview.
- Always the same shape and colours; sizes 16 / 20 / 28 / 44 / 64.
- It replaces generic green ticks and "success" greens. There is no green in the
  palette.
- One check per item; never as decoration with no meaning behind it.

## 4. Type

- UI and headings: **Heebo** (`--font-heebo`; English pages use Manrope via `--font-active`).
- Display: Heebo 800, tracking `-0.03em`, line-height ~1.02. Hero headline
  `clamp(40px, 3.6vw + 16px, 72px)`; page titles `clamp(30px, 1.6vw + 18px, 44px)`;
  section titles 26–30px / 800 / `-0.015em`.
- Dates and big numerals: **Frank Ruhl Libre** 700 (`--font-serif`), e.g. `02.12`
  on a card.
- Meta lines (dates, durations, counts, ids): **IBM Plex Mono** 500, 12–13px,
  muted (`--font-mono`; Hebrew falls back to Heebo).
- Body 15–17px, line-height 1.6. Never below 12px.

## 5. Shape, depth and spacing

- Radii: cards 20px (`--radius-card`), hero panels 28px (`--radius-lg`), buttons
  and inputs 12–14px (`--radius-md`), chips and nav pills fully round.
- Card: white, `1px solid #E7E4DC`, shadow
  `0 1px 2px rgba(32,59,80,.05), 0 10px 28px -12px rgba(32,59,80,.10)` (`--shadow-card`).
- Hero panel shadow: `0 28px 56px -28px rgba(32,59,80,.6)` (`--shadow-hero`).
- Primary button: teal fill, white 700 text, radius 12–14px, shadow
  `0 8px 18px -10px rgba(24,125,131,.7)`; hover `#146A6F`.
- Secondary: white, `1.5px solid #187D83`, teal text; hover fills teal.
- Quiet: white, hairline border, navy text; hover border navy.
- On navy: white button with navy text.
- Spacing on an 4/8 rhythm: 8, 12, 16, 20, 24, 28, 36, 44, 56. Pages: max width
  1460px, side padding 56px desktop / 16px phone.

## 6. The neural mind (הרשת הנוירונית)

`NeuralMind` (`components/podtask/neural-mind.tsx`) is the brand signature: a
slowly turning sphere of connected nodes with sparks running along its edges.
It stands for connection, knowledge, thinking and growth.

- It appears only where Aria is present: login, the dashboard hero, processing
  (Aria reading the work), the interview stage. One per screen.
- `tone="night"` on navy panels (the default and the intended look);
  `tone="day"` only when it must sit on cream.
- `state`: `listening` (sparks flow inward), `thinking` (nodes fire), `speaking`
  (sparks flow outward and the sphere breathes with `level`, Aria's live audio
  level). The interview room passes the real host state and level.
- It never becomes a light show: no bloom on text, no full-screen effects,
  no autoplaying sound. It pauses offscreen and renders a single still frame
  under `prefers-reduced-motion`.

## 7. Motion

- Ease `cubic-bezier(.2,.7,.2,1)`; UI transitions 150–240ms; entrances fade up
  8px over ~400ms with 40ms stagger, once.
- No bounces, wobbles, confetti or pulsing calls to action. A single soft
  "live" ring is allowed on a live indicator.
- Respect `prefers-reduced-motion` everywhere.

## 8. Speed (חוויית מהירות)

The interface has to fly between screens.

- A click always moves at once. Every route area has a `loading.tsx` skeleton
  that keeps the shell (top bar / sidebar) in place while data loads.
- Navigation items show their new active/pending state immediately
  (`useLinkStatus`), and a thin teal progress line runs at the top while a
  route loads.
- Buttons that start async work show feedback on the same frame (spinner or
  label change) and never block navigation on non-essential work.
- No layout shift when data arrives: skeletons match the final layout.

## 9. Components at a glance

- **Top bar**: brand (icon + "Podtask"), area name, pill nav (active = teal
  fill, white text), date in mono, help, language, avatar (navy circle).
- **Queue card**: serif date, status badge (teal "next", sand "needs upload",
  yellow check "submitted"), title 17/700, course muted, mono meta, one action
  pinned to the bottom.
- **Chips**: pill, 1px border; on navy use sand outline.
- **Stat strip**: big 800 number + muted label, hairline dividers.
- **Empty states**: one sentence, one action, optionally a small day-tone mind.
- **Icons**: the thin line set in `components/podtask/icons.tsx`, stroke 1.8;
  never emoji.

## 10. Accessibility and languages

- WCAG 2.2 AA contrast; focus ring 2px teal with 2px offset.
- Logical properties only (`margin-inline-start`, `inset-inline-*`), so Hebrew
  (RTL) and English (LTR) both work; arrows flip with direction.
- Every new string exists in both `he.json` and `en.json`.
