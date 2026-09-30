# ORÈ CARE — Admin Design System Specification

## 1. Brand Essence & Visual Language

ORÈ CARE is a premium dermatological and luxury skincare platform. Its visual design language balances scientific rigor, clinical trust, and high-end luxury aesthetics.

The admin platform reflects these principles:
- **Elegance without clutter**: High data density without visual fatigue.
- **Deep Emerald & Luxury Gold**: Deep forest emerald conveys health, nature, and clinical authority, while subtle warm gold communicates luxury prestige.
- **Micro-Delight**: Smooth transitions, delicate borders, status indicators with glowing pulses, and thoughtful empty states.

---

## 2. Color System

### Primary Brand Palette (Deep Emerald)
- **Primary 500 (`#0F766E`)**: Primary CTA buttons, active sidebar highlights, key metric badges, focus rings.
- **Primary 50 (`#F0FDFA`)**: Selected row backgrounds, light badge fills, soft alerts.
- **Primary 900 (`#134E4A`)**: High contrast headings, dark theme emphasis.

### Luxury Accent Palette (Warm Gold)
- **Gold 500 (`#C8A951`)**: Secondary luxury highlights, rating stars, VIP/Super-Admin badges, premium cards.
- **Gold 100 (`#F9F5EC`)**: Warm gold tinted card backgrounds.
- **Gold 800 (`#695223`)**: High-contrast gold text on light badges.

### Neutral Palette (Slate & Canvas)
- **Canvas Background (`#F8FAFC`)**: Page background canvas.
- **Card Surface (`#FFFFFF`)**: Crisp card surfaces with subtle border `#E2E8F0`.
- **Text Main (`#111827`)**: Deep charcoal for optimal legibility.
- **Text Muted (`#64748B`)**: Secondary details, labels, timestamps.
- **Dark Mode Background (`#0B1117`)**: Deep slate with dark card surfaces (`#111827`) and muted borders (`#1F2937`).

### Semantic Status Tokens

| Entity / State | Background | Text | Dot / Accent |
| --- | --- | --- | --- |
| **Order: Pending** | `#FEF3C7` (Amber 100) | `#92400E` | Amber 500 |
| **Order: Confirmed** | `#E0F2FE` (Sky 100) | `#0369A1` | Sky 500 |
| **Order: Preparing** | `#EDE9FE` (Purple 100) | `#6D28D9` | Purple 500 |
| **Order: Out For Delivery** | `#FEF08A` (Yellow 100) | `#854D0E` | Yellow 500 |
| **Order: Delivered** | `#DCFCE7` (Emerald 100) | `#15803D` | Emerald 500 |
| **Order: Cancelled** | `#FEE2E2` (Rose 100) | `#B91C1C` | Rose 500 |
| **Stock: In Stock** | `#F0FDF4` (Green 50) | `#166534` | Emerald 500 |
| **Stock: Low Stock** | `#FFFBEB` (Amber 50) | `#B45309` | Amber 500 (pulse) |
| **Stock: Out of Stock** | `#FEF2F2` (Rose 50) | `#B91C1C` | Rose 500 |
| **User/Product: Active** | `#F0FDF4` | `#166534` | Emerald 500 |
| **User: Suspended** | `#FEF2F2` | `#991B1B` | Rose 500 |
| **Product: Draft** | `#F8FAFC` | `#475569` | Slate 400 |

---

## 3. Typography Scale

- **Font Family**: Geist Sans (primary UI), Geist Mono (SKUs, UUIDs, code).
- **Heading 1**: `text-2xl font-bold tracking-tight text-foreground sm:text-3xl`
- **Heading 2**: `text-lg font-semibold tracking-tight text-foreground`
- **Heading 3 / Subhead**: `text-sm font-semibold text-foreground`
- **Body Regular**: `text-sm font-normal text-foreground leading-relaxed`
- **Caption / Meta**: `text-xs font-medium text-muted-foreground`
- **Micro / Badge**: `text-[11px] font-semibold tracking-wide uppercase`

---

## 4. Component Rules

### Buttons (`BrandButton`)
- **Primary**: Deep emerald fill, crisp white text, subtle shadow elevation, scale `0.98` on click.
- **Gold**: Luxury gold `#C8A951` for high-value operations or promotions.
- **Emerald Outline**: Soft emerald border with 10% fill on hover.
- **Destructive**: Soft red background or crisp outline for archive, suspend, and delete actions with confirmation dialogs.
- **Loading State**: Automatic spinner disabling pointer events.

### Cards & Surfaces
- **`MetricCard`**: Top border color indicator (emerald/gold/slate/amber), uppercase micro-title, large bold metric, trend pill with delta indicator, and icon badge with hover scale effect.
- **`SurfaceCard`**: 1px border `#E2E8F0`, rounded 12px (`rounded-xl`), soft shadow `#000000 4%`.

### Status Badges (`StatusBadge`)
- Rounded pills (`rounded-full`) with 1.5px glowing dot indicator.
- Never use raw unstyled text for status codes.

### Tables (`DataTableContainer`)
- Styled border with overflow handling.
- Sticky or prominent headers with slate uppercase text.
- Row hover with soft emerald or slate wash.
- Skeleton rows with smooth shimmer for loading states.
- Clean pagination footer showing exact item ranges and page jumps.

### Dialogs & Slide-Overs (`ModalDialog`, `SlideOver`)
- Soft backdrop blur (`backdrop-blur-xs`).
- ESC key dismiss and background click dismiss.
- Mobile friendly width and scrollable body containers.
