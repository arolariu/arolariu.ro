# PWA Icons

This folder contains the following icon files for the PWA manifest. Two of them are also the site's only favicons. Everything in `static/`
is published with the site, including this file.

## Required Icons (PNG format)

### Standard Icons (`purpose: any`)

- `icon-48.png` - 48×48px (also used as a favicon)
- `icon-72.png` - 72×72px
- `icon-96.png` - 96×96px
- `icon-128.png` - 128×128px
- `icon-144.png` - 144×144px (also used for MS Tile)
- `icon-152.png` - 152×152px
- `icon-192.png` - 192×192px (also used as a favicon and for Apple Touch Icon)
- `icon-256.png` - 256×256px
- `icon-384.png` - 384×384px
- `icon-512.png` - 512×512px

### Maskable Icons (with safe zone padding)

- `icon-maskable-192.png` - 192×192px with safe zone
- `icon-maskable-512.png` - 512×512px with safe zone

> **Note**: Maskable icons should have important content within the center 80% (safe zone) as the edges may be cropped on some devices.

### Shortcut Icons

- `shortcut-human.png` - 96×96px (for Human CV shortcut)
- `shortcut-pdf.png` - 96×96px (for PDF shortcut)
- `shortcut-json.png` - 96×96px (for JSON shortcut)

## Regenerating Icons

You can regenerate these from a single high-resolution source image (1024×1024px recommended; none is stored in this repository) using one
of the options below. Generators may choose their own filenames, so rename their output to match the lists above and keep the sizes:
`static/manifest.json` and `src/app.html` reference these exact names.

### Option 1: Online Tools

- [RealFaviconGenerator](https://realfavicongenerator.net/)
- [PWA Asset Generator](https://pwa-asset-generator.nicetab.dev/)

### Option 2: CLI Tool

```bash
npx pwa-asset-generator ./source-logo.png ./static/icons --manifest ./static/manifest.json
```

### Option 3: ImageMagick

```bash
# Generate standard icons (run from static/icons)
for size in 48 72 96 128 144 152 192 256 384 512; do
  magick source-logo.png -resize ${size}x${size} icon-${size}.png
done
```

The loop creates the standard icons only. Create the maskable and shortcut icons separately.

## Social/OG Images

The parent `static/` folder also contains:

- `og-image.png` - 1200×630px (Open Graph / social sharing)
- `author.jpeg` - profile photo

`src/app.html` references both files by name.

## Screenshots (in `/screenshots` folder)

Not yet present: `static/manifest.json` lists these under `screenshots`, but `static/screenshots/` does not exist. Add them for a richer PWA
install experience:

- `desktop-home.png` - 1920×1080px (wide form factor)
- `mobile-home.png` - 750×1334px (narrow form factor)
