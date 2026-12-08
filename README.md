# SubayBayad

Expense splitter for barkada trips, group dinners, and shared bills.

## Features
- **Local-first**: Groups and expenses save in `localStorage` with JSON export and import.
- **Centavo-safe math**: Uses integer minor units and deterministic remainder allocation (`BigInt`).
- **Flexible splits**: Different orders (with `+` math like `95+39`), equal, exact, percentage, shares, and itemized receipts, plus cash/change tracking.
- **Shareable links (`#s=...`)**: Compresses group data into a URL hash so friends can check what they owe without an account.

## Run locally

```bash
npm install
npm run dev
```

Open `http://localhost:5173/?preview=notebook` for the notebook view.

## Scripts

```bash
npm run typecheck
npm run lint
npm test
npm run build
npm run check
```

## Project structure
- `src/domain/` — Currency formatting/parsing, split calculator, and settlement engine.
- `src/storage/` — Zod schemas, `localStorage` persistence, and `#s=...` share link codec.
- `src/state/` — React context and state provider.
- `src/components/` — Notebook UI, expense form, share modal, and dialogs.
- `src/utils/` — Clipboard, date formatting, IDs, and text summary helpers.
