# ORÈ CARE customer design system

The customer website's visual language is extracted from the mobile app screens in
`docs/designs/screens` (all 38 files). The website keeps the app's identity — logo, indigo-violet
gradient, lavender surfaces, pill controls, soft rounded cards — and adapts the layout to desktop
instead of stretching phone screens.

Tokens live in `src/app/globals.css` (`@theme`), so every value below is available as a Tailwind
class (`bg-brand-600`, `rounded-card`, `shadow-soft`, …). Components never hard-code hex values.

## Brand

| Asset | File | Notes |
| --- | --- | --- |
| Master logo | `public/brand/ore-care-logo.png` | 1080×1080 transparent master logo with clean edge matte and vivid metallic colors. Also used as `app/icon.png`. |
| Logo mark | `public/brand/ore-care-logo-mark.png` | Authentic artwork cropped to bounds (672×500, ratio 1.344) with full opacity and metallic blue/violet sheen. |
| Component | `components/brand/logo.tsx` | Sizes `sm` 36px, `md` 46px, `lg` 64px, `xl` 96px tall. Defaults to the official brand mark. |

The serif wordmark with the leaf in the O, the grave accent on the E and the droplet in the C is
never redrawn or recoloured.

## Color

| Token | Value | Use (from the app) |
| --- | --- | --- |
| `brand-50 … brand-900` | `#f6f4ff` → `#241d5e` | Indigo-violet scale; `brand-600 #5543d1` is the primary (chips, prices, links). |
| `violet-accent` | `#8b5cf6` | Gradient highlight, glows. |
| `bg-brand-gradient` | `#7b5bf0 → #5b47d6 → #4a3ec4` | Every primary CTA pill, AI FAB, skin-report banner. |
| `bg-brand-gradient-deep` | `#3b2f9c → #5543d1 → #8b5cf6` | Hero panels, "Analyzing your skin profile", profile card. |
| `bg-splash` | Layered lavender radial washes | Splash/onboarding background, auth pages, hero. |
| `ink` / `ink-soft` | `#1f1d2b` / `#3b3950` | Headings / body copy. |
| `muted` / `subtle` | `#6e6b80` / `#9a98aa` | Secondary text and overlines (AA on white) / placeholders and decorative icons only. |
| `canvas` / `surface` | `#fbfaff` / `#ffffff` | Page background / cards. |
| `lavender` / `lavender-strong` | `#f4f2fe` / `#eae6fc` | Icon tiles, selected cards, secondary buttons, filled OTP cells. |
| `line` / `line-strong` | `#ecebf5` / `#dcd8ee` | Card hairlines / field borders. |
| `success`, `warning`, `info`, `danger` (+ `-soft`) | green / amber / blue / red | Delivered, Preparing, On The Way, delete & errors. |
| `rating` | `#f59e0b` | Stars and favourites. |
| `deal` | `#ec4899` | Flash-deal % badges. |

## Typography

| Role | Font | Scale |
| --- | --- | --- |
| UI / body | Plus Jakarta Sans (`font-sans`) — geometric sans like the app | 12 caption · 13 helper · 14 small · 15 body · 16–18 lead |
| Display | Cormorant Garamond (`font-display`) — echoes the serif logo and promo banners | 28–72 for hero, section and banner headlines, often with an italic gradient word |
| Headings in UI | Jakarta bold, `tracking-tight` | 18 card · 20–24 section · 30–34 page |
| Overline | Jakarta semibold, uppercase, `tracking-[0.14em]` | Section labels such as "SHOP BY CONCERN" (from "YOUR AGE RANGE") |

## Spacing, radius, elevation, layout

- Spacing follows Tailwind's 4px scale; sections use `py-16 sm:py-24`, cards `p-5 sm:p-6`.
- Radii: `rounded-xs` 8 · `rounded-sm` 12 (icon tiles) · `rounded-field` 14 (inputs, OTP) ·
  `rounded-card` 20 · `rounded-panel` 28 · `rounded-hero` 36 · `rounded-full` (buttons, chips, badges).
- Shadows: `shadow-soft` (cards), `shadow-lift` (hover), `shadow-glow` (gradient CTAs), `shadow-float` (menus, toasts, floating cards).
- Container: `container-page` — max 1280px, 20/32/40px gutters.
- Breakpoints: Tailwind defaults — `sm` 640, `md` 768, `lg` 1024, `xl` 1280, `2xl` 1536.
  Desktop navigation and split auth layout start at `lg`; the floating tab bar is phone-only (`< md`).

## Motion

`animate-fade-up` (section entrances), `animate-fade-in`, `animate-scale-in` (menus, success),
`animate-shimmer` (skeletons), `animate-float` (decorative cards), `animate-pulse-ring` (AI button).
Hover: cards lift 2px with `shadow-lift`; buttons brighten and press to 98%.
All motion is disabled under `prefers-reduced-motion`.

## Components (`src/components/ui`)

| Component | Variants | App origin |
| --- | --- | --- |
| `Button`, `ButtonLink` | `primary` (gradient), `solid`, `secondary` (lavender), `outline`, `ghost`, `light`, `danger`, `link`; sizes `sm/md/lg/icon`; `loading`, `block` | Continue / Add to Cart / Track Order / Reorder |
| `Input`, `Field` | leading/trailing icons; label above, hint or error below, `aria-describedby` wired | Log In / Sign up fields |
| `PhoneInput` | Separate country box + number, Egypt +20 only | Delivery address phone |
| `CountryPhoneInput` | Country picker (Egypt + GCC, SVG flags via `CountryFlag`, native `<select>` overlay) + number | Sign up / Log In / Forgot password phone field |
| `PasswordInput` | Lock icon, show/hide toggle (`aria-pressed`) | Sign up / Log In / Reset password |
| `OtpInput` | 6 cells, lavender when filled, paste, SMS autofill, arrow/backspace navigation | OTP screen |
| `Checkbox` | Indigo check | Sign-up terms |
| `Chip` | Selected solid indigo / outlined | Skin quiz, category filters |
| `Card` | `surface`, `lavender`, `selected`, `gradient`, `outline`; `interactive` hover lift | Product, address, order and quiz cards |
| `Badge` | `brand`, `soft`, `success`, `warning`, `info`, `danger`, `deal`, `outline`, `glass`; `tag` corner shape | % OFF, Save 22%, order status pills |
| `Alert` | `info`, `success`, `warning`, `danger` | Success info card, notices |
| `Skeleton` | Lavender shimmer | Loading states |
| `EmptyState`, `ErrorState` | Lavender orb illustration + title + text + CTA; error adds retry | Empty cart / wishlist / orders |
| `Spinner`, `Toaster` | Sonner toasts styled as soft cards below the header | — |

## Layout (`src/components/layout`)

- `SiteHeader` — sticky glass header; desktop navigation (Home, the "Categories" `MegaMenu` with
  categories, discovery, concerns and the AI feature card, the "AI Beauty" `NavDropdown`, Brands, Deals,
  About), search, wishlist, cart and account menu; on phones a drawer (`MobileDrawer`, native `<dialog>`)
  plus the app's floating tab bar with the raised AI button (`BottomNav`).
- `SiteFooter` — brand blurb, live Shop categories plus link columns, newsletter (`NewsletterForm`,
  no backend yet: it validates and says sign-up opens soon), legal line.
- Navigation entries live in `src/config/navigation.ts`; `ready: false` entries render with a "Soon"
  tag and are not focusable until their module ships.

## Accessibility rules

- Skip link, landmarks (`header`, `nav` with labels, `main#main-content`, `footer`).
- Visible `focus-visible` outline in `brand-500` on every interactive element.
- Forms: labels, `aria-invalid`, `aria-describedby`, errors announced with `role="alert"`.
- Menus close on Escape and outside click and return focus to their trigger; the drawer traps focus.
- Text contrast: `ink`/`ink-soft`/`muted` on white and lavender meet WCAG AA for body text.
