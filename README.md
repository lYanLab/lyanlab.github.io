# lYanLab

Personal site for lYan / Yannick Andries.

## Requirements

Node.js 20 or newer.

## Commands

```bash
npm ci
npm run dev
npm run build
npm run preview
npm run check
npm run smoke
```

`npm run build` writes the production site to `dist/`.

`npm run build:review` writes a review build to `dist-review/`. That build is not for publishing.

`npm run check` reads `dist/` and checks page content and file-size budgets. Run it after `npm run build`.

`npm run smoke` loads every public page in Chromium at desktop and phone sizes. Run it after `npm run build`.

Processed fonts and images already live in `public/`. To regenerate them, put source files in `src/assets-src/` (gitignored) and run `npm run fonts` and `npm run images`.
