# Geiger Events — members mobile app

Expo SDK 57 / React Native 0.86 / React 19 / expo-router v57, **TypeScript**.
This app is the buyer-facing members app, plus **Control** for event teams. It is a
**client of the Next.js API** in the parent directory (`../app/api/portal/*` for
attendees, `../app/api/control/*` for Control). It never queries Supabase directly;
the only Supabase use is **Auth** for the team sign-in (`src/lib/team_auth.ts`).

## Non-negotiables

- **TypeScript, strict.** No `any` unless there is genuinely no type; prefer
  `unknown` + a narrow. Every API response gets a type in `src/types/portal.ts`.
- **Theme tokens only.** Every colour comes from `src/theme/tokens.ts`. Never
  write a hex literal in a screen or component. There are two palettes with the
  same keys, `lightColors` (the default) and `darkColors`, so a colour added to one
  is added to both. Three groups are the same in both: `paper*` (the QR pass is
  white so scanners read it), and `media*` / `onMedia*` / `scrim*` for anything
  drawn on a photo or video. Text on an image is never `primary` or `foreground`.
- **Themed styles.** Use `const useStyles = createStyles((colors) => ({ … }))` at the
  bottom of the file and `const styles = useStyles()` inside each component;
  `useColors()` for a colour passed as a prop. Plain `StyleSheet.create` is for
  styles with no colour in them. `ThemeScope` forces one theme on a subtree (the
  pass, toasts, the membership card). The user's choice lives in `useTheme()` and is
  set by `DarkModeRow` in More. There is no "System" option: `app.json` pins
  `userInterfaceStyle`, and changing it needs a new build.
- **Typography comes from `type.*`.** Geist ships as separate files per weight,
  so a `fontWeight` override without a matching `fontFamily` renders the wrong
  face — use `type.labelStrong` / `type.bodyStrong` / `fonts.semibold` instead.
  Import font weights from their per-weight subpath, never the package barrel.
- **No inline style objects.** Inline styles only for values computed at render
  (animated, measured).
- **Flat before boxed.** Lists are rows split by hairlines on the canvas, not
  bordered cards. A block that needs to stand apart gets a soft fill
  (`surfaceSubtle` / `surfaceCard`), never a border. Buttons are pills, inputs are
  outlined, covers run edge to edge (`-spacing.gutter`), and the page margin is
  `spacing.gutter`.
- **Shared primitives before bespoke layout.** Build from `src/components/ui/*`
  (`Screen`, `Card`, `Button`, `Input`, `Field`, `Pill`, `LiveDot`, `Meter`,
  `SectionTitle`, `EmptyState`, `Skeleton`, `ListRow`, `Segmented`, `Sheet`,
  `FilterChips`, `IconButton`, `IconTile`, `Perforation`). If one is *almost*
  right, extend it — do not fork layout into a screen.
- **Icons are lucide, via `src/components/ui/icons.tsx`.** Render `<Icon
  name="qr-code" />` and type icon props as `IconName`. Never import
  `@expo/vector-icons`, and never import the lucide barrel — Metro does not
  tree-shake, so each icon is deep-imported (`lucide-react-native/icons/<name>`)
  and registered in `ICONS`. Adding an icon means adding it there first. Names
  are lucide v1's, which differ from Feather's (`circle-play`, `square-pen`,
  `funnel`, `house`, `circle-check`).
- **Headers:** tab roots use `ScreenTitle` (large title); pushed screens use
  `ScreenHeader` (44pt back target, compact title; pass `inset` when the screen
  isn't built on `Screen`). Event, ticket and order pages open with `DetailHero`.
- **Keyboard:** `Screen scroll`, `Sheet` and `ChatComposer` already make room for the
  keyboard. Don't wrap their contents in another `KeyboardAvoidingView`.
- **Three list states, always:** loading (skeletons, not a bare spinner), empty
  (`EmptyState` with an action), and content. Filtered lists get a fourth
  "no results" state.
- **No mock data.** Screens render what the API returns. There are no seed
  arrays anywhere in this app.
- **Concise single-line comments.** Same style as the parent repo — explain why,
  never narrate what the next line does. No JSDoc blocks, no banner comments.
- Every touchable has `accessibilityRole` / `accessibilityLabel`, and a
  `hitSlop` when its box is under 44pt.

## Navigation

Five tabs: **Home, Tickets, Memberships, Inbox, More**. Inbox is one merged list over
four sources (organiser threads, announcements, event chats, Q&A) with filter
chips; the per-source screens still exist as pushed routes for deep links.
Live stays reachable from Home's live strip and deep links. Orders, Memberships,
Watch and Account hang off More. `/pass/[id]` lives outside
the tabs so the QR fills the screen with no chrome.

**Control** (`src/app/control/`) is the organiser mode, with its own five tabs in
`control/(tabs)/`: **Today, Events, Orders, Inbox, More**. Orders and Inbox only show
when the active project's role grants them. Detail screens (`event/[id]/*`,
`order/[id]`, `thread/[id]`, `event/new`) push over the tabs on the Control stack.
Every tab reads the active project from `useControl().project`; switch it with
`ProjectSwitcher`. Switching modes lives in **More** in both modes and always goes
through `useModeSwitch()`, so neither mode is a dead end. Hide any action whose
`can` flag is false — the server re-checks every call anyway.

**Manage** (`control/manage`) lists every dashboard area the role opens, from the server catalog
(`../lib/control/catalog`): generic record modules (`control/records/[module]`), settings pages
(`control/settings/[setting]`, event-level ones under `control/event/[id]/settings`) and hand-built
screens registered in `catalog/screens/*.js`. Control areas may keep their view models in
`src/types/control_<area>.ts` instead of `portal.ts`.

## Layout

```
src/
  app/          expo-router routes only — a route file renders a screen, nothing more
  components/   ui/ primitives + shared feature components
  lib/          api client, auth, formatters, push, realtime — no JSX
  state/        React context providers
  theme/        tokens.ts (both palettes, spacing, radii, type scale), theme.tsx (provider, createStyles)
  types/        portal.ts — the API's view models
```

Import with the `@/*` alias (`@/lib/api`, `@/theme/tokens`), never a deep
relative path.

## API contract

- Base URL comes from `Constants.expoConfig.extra.apiBaseUrl`, overridable at
  runtime with `EXPO_PUBLIC_API_BASE_URL`. Prod is `https://geiger.studio/events`
  (the Next app has `basePath: "/events"` in production); a dev machine is
  `http://<lan-ip>:3000` with no base path.
- Auth is an **opaque session token** kept in `expo-secure-store`, sent as
  `Authorization: Bearer <token>`. It is *not* a JWT — never try to decode it.
- Every request sends `x-geiger-client: mobile`.
- A `401` from any call means the session is gone: clear the token and send the
  user to `(auth)/sign-in`.
- Control uses a **separate** team session (Supabase Auth, chunked into SecureStore)
  sent as the Bearer token to `/api/control/*` via `src/lib/control_api.ts`. A 401
  there never signs the attendee out, and the attendee token is never sent to Control.
- Server view models are already camelCase. Do not re-map them.

## Motion

`react-native-reanimated` v4 (worklets are in `react-native-worklets`) and
`react-native-gesture-handler`. Animation is part of the spec, not decoration:
list items stagger in, the tab bar springs, sheets are gesture-driven, the ticket
QR has a shared-element-style open. Keep durations 180–320ms and use spring
physics for anything a finger controls. Every meaningful action fires
`expo-haptics` (`Selection` for taps, `Success`/`Error` for outcomes).

Respect `useReducedMotion()` from Reanimated: when it is on, cross-fade instead
of translating, and skip the splash draw-in.

## Control design language

Control is an instrument panel for running a live event, in the same light and dark palettes as the rest of the app.
Colour only ever encodes state (success = live / on sale / inside, warning = needs a decision,
info = messages, danger = destructive); everything else is neutral.

- **Figures are mono.** Live counts, money, dates, times and codes use `type.figure` (lead
  figure), `type.figureSmall` (secondary figures) or `type.mono*`. Labels above figures use
  `type.micro` in sentence case.
- **`Readout`** (`ui/Readout`) is the figures panel: one `lead` figure, a row of `items` split by
  hairlines, and optional children under the lead (usually a `TickMeter`). Prefer it over a row of
  `StatTile`s whenever one number matters most.
- **`TickMeter`** (`ui/TickMeter`) is the signature: a ruler of ticks that fills for
  value/max (sold/capacity, inside/expected, used/limit). Use it wherever there's a capacity.
- **`ListGroup`** (`ui/ListGroup`) is the flat grouped list (`title`, `action`,
  `footer`). Never re-declare a local `group` style; wrap rows in `ListGroup`.
- **`ToolTile` + `ToolGrid`** (`control/ToolTile`) lay out an area's main tools two to a row,
  with a live `detail` line and a `badge` count. Use a grid for 2–6 primary actions, a
  `ListGroup` of `ListRow`s for the rest.
- **`DateStub`** leads anything dated (events, sessions, bookings); **`StatusButton`** is a
  status you can change; `CountBadge` is a count in a row; `IconTile` tones follow the state rule.
- **Detail screens** open with a header block, not a bare form: a 52–64pt thumb/`IconTile`/
  `DateStub`, the name in `type.title`/`display`, then a meta row (status + mono facts). Pass
  `backdrop={<CoverWash uri=… numeral=… />}` to `Screen` when the record has a cover or a date.
- **Sections are titled.** Group content under titles that say what's inside ("Run the
  event", "Set up", "Details"); show read-only facts with `DetailRow` inside a `ListGroup`.
- **Motion:** stagger a screen's top-level blocks in with `FadeInDown.delay(i * 50).springify()`
  (cap the index); no other decorative motion. No glows, no decorative gradients — the only
  gradient is `CoverWash` fading real cover art into the canvas.
