# RPSIT CONNECT — UI/UX Design System

**Version:** 1.0 (Prompt 02 Baseline)  
**Tagline:** One Campus. One Platform. Faster Solutions.  
**Stack:** React 19, TypeScript (strict), Tailwind CSS v4 (`@theme inline`), Lucide icons

---

## 1. Design Principles

1. **Institutional Authority & Clarity:** Calm, structured enterprise SaaS styling appropriate for university administration and student daily use.
2. **Restrained Surface Language:** Hairline `1px` borders, subtle shadows reserved for elevated layers (modals, dropdowns, toasts), and crisp radii (`4px–12px`). No flashy gradients or gratuitous animations.
3. **Single Source of Truth:** All colors, typography, radii, shadows, and layout dimensions are centralized in [src/styles/tokens.css](./src/styles/tokens.css) and mapped into Tailwind via [src/styles/globals.css](./src/styles/globals.css).
4. **Accessibility First (WCAG 2.2 AA target):** Verified foreground/background contrast pairs in both light and dark modes, visible keyboard focus rings, semantic HTML, ARIA attributes, and non-color-only priority/status indicators.
5. **Bilingual & Theme Ready:** Externalized `en` / `ta` dictionaries with Tamil-safe typography (`Inter` + `Noto Sans Tamil`) and full light/dark/system theming.

---

## 2. Color Token System

| Semantic Role | CSS Variable | Light Hex | Contrast / Usage Notes |
| --- | --- | --- | --- |
| Deep Navy | `--color-navy` | `#142B45` | Sidebar surface, navy CTA, avatar fill (`>14:1` vs white) |
| Primary Blue | `--color-primary` | `#2878B9` | Primary buttons, active navigation, links, focus rings (`~4.9:1` vs white) |
| Success Green | `--color-success` | `#16A36A` | Status dot / accent; pair with `--color-success-text` (`#0E6B46`) for AA text |
| Warning Amber | `--color-warning` | `#E8A33B` | Status dot / accent; pair with `--color-warning-text` (`#8C5206`) for AA text |
| Danger Red | `--color-danger` | `#D94C4C` | Destructive button / dot; pair with `--color-danger-text` (`#A62626`) for AA text |
| Background | `--color-background` | `#F5F7FA` | Workspace canvas behind white surface cards |
| Surface | `--color-surface` | `#FFFFFF` | Cards, tables, top navigation bar, modals, dropdowns |
| Primary Text | `--color-text-primary` | `#1F2937` | Headings, body copy, table cell primary text |
| Secondary Text | `--color-text-secondary` | `#64748B` | Helper copy, subtitles, metadata, table headers |
| Border | `--color-border` | `#E2E8F0` | Dividers, card outlines, input/table hairline borders |

Dark mode overrides every token under `.dark` on `<html>`, automatically updating every Tailwind utility class without duplicating component styles.

---

## 3. Typography System

- **Font Stack:** `'Inter', 'Noto Sans Tamil', ui-sans-serif, system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif`
- **Tamil Support:** `html[lang='ta']` increases global line-height to `1.65` for vertical glyph comfort.

| Utility Class | Size / Line Height | Weight | Usage |
| --- | --- | --- | --- |
| `.type-page-title` | `24px / 32px` (md: `28px / 36px`) | `700` | Primary page heading (`<h1>`) |
| `.type-section-title` | `18px / 26px` | `600` | Major section & modal headings (`<h2>`) |
| `.type-card-title` | `15px / 22px` | `600` | Card headings (`<h3>`) |
| `.type-body` | `14px / 23.2px` | `400` | Paragraphs, descriptions, notes |
| `.type-label` | `13px / 20px` | `500` | Form labels, menu titles |
| `.type-helper` | `12px / 18px` | `400` | Helper copy, validation messages, timestamps |
| `.type-table` | `13px / 20px` | `400` | Data table body values |
| `.type-button` | `14px / 20px` | `500` | Action buttons |

---

## 4. Responsive Breakpoints

| Range | Class | Layout Behavior |
| --- | --- | --- |
| `320px–767px` | Mobile | Compact top bar, slide-over navigation drawer, stacked table cards (`mobileCardRender`), full-width controls where needed, zero horizontal overflow |
| `768px–1023px` | Tablet | Drawer navigation, multi-column grids (`sm:` / `md:`), responsive table view |
| `1024px–1439px` | Laptop | Fixed/collapsible Deep Navy sidebar (`260px` ↔ `72px`), spacious main container |
| `1440px+` | Desktop | Centered max-width content shell (`1440px`), generous padding (`lg:px-8`) |

---

## 5. Reusable Component Inventory

### `src/components/ui/`
| Component | Key Features |
| --- | --- |
| `Button` | Variants (`primary`, `navy`, `secondary`, `outline`, `ghost`, `danger`), sizes (`sm`, `md`, `lg`, `icon`), `isLoading`, icon slots, accessible disabled state |
| `Input` | Auto-generated `id`/`aria-describedby`/`aria-invalid`, required marker, error live region, icon & adornment slots |
| `Textarea` | Multi-line input with optional `maxLength` + live character counter |
| `Select` | Styled native select with consistent chevron, placeholder, helper, and error support |
| `Checkbox` | Accessible label + optional description |
| `Card` | Composable `CardHeader`, `CardTitle`, `CardDescription`, `CardContent`, `CardFooter` |
| `Badge` | Variants (`neutral`, `navy`, `primary`, `success`, `warning`, `danger`), optional status dot/icon |
| `Avatar` | Image with automatic fallback to initials |
| `Modal` | Accessible `role="dialog"`, focus trap + focus restore, Escape key, backdrop close, scrollable body |
| `ConfirmDialog` | Standardized confirmation prompt (`primary` / `danger` tones, loading guard) |
| `DropdownMenu` | Keyboard navigation (`ArrowUp`/`ArrowDown`/`Home`/`End`/`Escape`), outside click dismiss |
| `Tabs` | WAI-ARIA `tablist`/`tab` pattern with arrow-key switching and optional count badges |
| `SearchInput` | Semantic `role="search"`, clear button, accessible label |

### `src/components/data-display/`
- `StatCard` — Minimal KPI display card (label, value, helper, toned icon).
- `TicketStatusBadge` — Maps all 9 canonical ticket lifecycle states (`DATABASE_DESIGN.md`) with localized labels.
- `PriorityBadge` — Maps `low`, `medium`, `high`, `critical` with **icon + text** (color-blind accessible).
- `DataTable` — Generic typed table with sortable headers (`aria-sort`), skeleton loading rows, empty state, and optional `mobileCardRender`.
- `Pagination` — Ellipsis-aware pagination aligned with `API_CONTRACTS.md` pagination metadata.

### `src/components/feedback/`
- `Spinner`, `Skeleton`, `LoadingState`
- `EmptyState`
- `ErrorState` (with optional `requestId` and retry callback)
- `ToastViewport` (paired with `ToastProvider`, `aria-live="polite"`)

### `src/components/layout/`
- `AppShell` (skip-to-content link, desktop collapsible sidebar, mobile drawer, top bar, `<main id="main-content">`)
- `Sidebar` (Deep Navy enterprise nav driven by `ROLE_NAVIGATION_MAP` and optional permission filtering)
- `TopBar` (mobile menu trigger, search slot, EN/TA toggle, Light/Dark toggle, notifications, profile menu)
- `NotificationMenu` (unread badge, accessible dropdown, mark-all-read callback, empty state)
- `UserProfileMenu` (avatar dropdown wired to callback props)
- `Breadcrumb` (semantic `<nav aria-label="Breadcrumb">`)
- `PageHeader` (optional breadcrumb, `<h1>`, description, actions slot)

---

## 6. Providers & Role-Aware Navigation

- `ThemeProvider` (`src/app/providers/ThemeProvider.tsx`) — Persists `light` / `dark` / `system` preference and syncs `<html class="dark">` + `<meta name="theme-color">`.
- `I18nProvider` (`src/app/providers/I18nProvider.tsx`) — Loads `src/i18n/locales/en/common.json` and `src/i18n/locales/ta/common.json` and updates `<html lang>`.
- `ToastProvider` (`src/app/providers/ToastProvider.tsx`) — Managed toast queue with auto-dismiss cleanup.
- `getNavigationForRole()` (`src/app/router/navigation.ts`) — Returns exact role-scoped menus for `student`, `faculty_staff`, `technician`, `hod`, `facility_manager`, `system_admin`, and `principal`. Backend RBAC always remains authoritative.

---

## 7. Ready for Prompt 03 (Professional Landing Page)

All design tokens, providers, typography helpers, and UI components are verified and ready to compose the public **RPSIT CONNECT** Landing Page and routing layer in Prompt 03.
