# Labada brand kit

**Ang Bintana (the window).** The washing machine's round glass door, with the water sitting level. The window means owners can see their whole shop from their phone. The level water means a good day ends balanced. The blue is Tina, named after the laundry bluing added to the last rinse.

## What's inside

```
logo/svg        Master logo files. Use these wherever SVG works (web, Figma, print).
logo/png        Same logos as transparent PNG, in several widths.
app-icon        App icons: master SVG, iOS 1024, Play Store 512, Android mipmaps + adaptive icon.
web             Favicon, Apple touch icon, PWA icons, share image, manifest, <head> snippet.
tokens          Colours and type as CSS variables, Tailwind v3/v4 config and JSON.
```

## Which file to use

| Where | File |
|---|---|
| Landing page header (light background) | `logo/svg/labada-logo.svg` |
| On Tina blue or a dark background | `logo/svg/labada-logo-white.svg` |
| Receipts, claim stubs, stamps, fax/photocopy | `logo/svg/labada-logo-black.svg` |
| Square spaces (splash screen, profile banner) | `logo/svg/labada-logo-stacked.svg` |
| Mark alone, 32 px and larger | `logo/svg/labada-mark.svg` |
| Mark alone, below 32 px | `logo/svg/labada-mark-small.svg` (thicker ring and gap so it stays clear) |
| Facebook / Messenger profile photo | `app-icon/android/play-store-512.png` (Facebook crops it to a circle) |
| Link previews (Facebook, Messenger, Viber) | `web/og-image.png` |

## Logo rules

- **Clear space:** keep empty space of at least half the mark's width on every side of the logo.
- **Smallest size:** horizontal logo 96 px wide on screen, 25 mm in print. The mark alone can go down to 16 px using the small version.
- **Colours:** Tina mark with Uling wordmark on light backgrounds; all white on Tina or dark; all black when only one ink is available.
- **Don't:** stretch or squash it, tilt the water line, recolour the mark in other colours, add shadows, outlines or gradients, retype the wordmark in another font, or put the colour logo on a busy photo.

## Colour

| Name | Meaning | Hex | Use |
|---|---|---|---|
| **Tina** | Laundry bluing | `#2D3FE0` | Primary: buttons, links, the logo |
| **Banlaw** | Rinse | `#C9D2FF` | Tints, highlights, selected states |
| **Puti** | White | `#F7F7F4` | Page background |
| **Uling** | Charcoal | `#101218` | Text, black-only logo |
| White | | `#FFFFFF` | Cards on Puti |
| Muted | | `#5B5F6B` | Secondary text |
| Line | | `#D9DAD4` | Borders and dividers |
| Success | Balanced, paid | `#157A42` on `#E7F5EC` | Status |
| Danger | Short, void, unpaid | `#C2292E` on `#FCEBEC` | Status |
| Warning | Unclaimed | `#9A5B00` on `#FDF2E0` | Status |

Every text pairing above passes WCAG AA, which requires a contrast ratio of 4.5:1. Tina text measures 6.75:1 on Puti and 7.24:1 on white. White text measures 7.24:1 on Tina, Muted measures 5.94:1 on Puti, and each status colour measures at least 4.79:1 on its own tint. Use `tina-700` (`#2232BD`) for hover and pressed states.

## Typography

**Inter** for everything: app, website, receipts. Inter is free under the SIL Open Font License, so you can use it in a commercial app and logo. The logo's wordmark is already converted to shapes, so you don't need the font to show the logo.

Load it with the Google Fonts `@import` in `tokens/brand.css`, or self-host it: `npm i @fontsource-variable/inter`.

| Style | Size | Line height | Weight | Letter spacing |
|---|---|---|---|---|
| Display (hero) | 56 px (40 on mobile) | 1.05 | 600 | -0.03em |
| H1 | 40 px (32 on mobile) | 1.1 | 600 | -0.025em |
| H2 | 28 px (24 on mobile) | 1.2 | 600 | -0.02em |
| H3 | 20 px | 1.3 | 600 | -0.01em |
| Body large | 18 px | 1.55 | 400 | 0 |
| Body | 16 px | 1.5 | 400 | 0 |
| Label / button | 14 px | 1.3 | 500 | 0 |
| Caption | 12 px | 1.4 | 500 | 0 |

For prices, totals and kilos, use `font-variant-numeric: tabular-nums` (the `.num` class) so the digits line up in columns.

## Setup

**Website / landing page**
1. Copy everything in `web/` into your site's public folder (on Vercel with Next.js or Vite, that's `public/`).
2. Paste `web/head-snippet.html` into your `<head>` and replace `YOUR-DOMAIN`.
3. Import `tokens/brand.css`, or merge `tokens/tailwind-v3.config.js` / `tokens/tailwind-v4.css` if you use Tailwind.

**Android app**
1. Copy each `app-icon/android/mipmap-*` folder into `app/src/main/res/`.
2. For the adaptive icon (Android 8+): in Android Studio choose **New › Image Asset**, select `adaptive/ic_launcher_foreground.svg` as the foreground and colour `#2D3FE0` as the background. Or copy `ic_launcher.xml` into `res/mipmap-anydpi-v26/`, `colors.xml` into `res/values/`, and import both foreground and monochrome SVGs as Vector Drawables.
3. Upload `app-icon/android/play-store-512.png` as the Play Store icon.

**iOS:** use `app-icon/ios/AppIcon-1024.png`. It's square on purpose, because iOS rounds the corners itself.
