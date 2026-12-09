# SubayBayad

Expense splitter for barkada trips, group dinners, and shared bills, styled like a handwritten *listahan* notebook.

![Closed notebook cover](docs/screenshots/cover.png)

## What it does

- **Balances & expenses side by side**: Open a group to see who owes whom on the left page and the expense ledger on the right page.
- **Draggable physics page flip & tear-out**: Drag across the spread, click a bookmark tab, or use `ArrowLeft`/`ArrowRight` to turn pages; drag the top-right corner or use **Tear out** to remove a group with an 8-second **Undo**.
- **Quick food order entry**: Enter each person's order (supports `+` math like `95+39`), split equally, or use exact, percentage, shares, and itemized splits.
- **Cash & change tracking**: Record cash handed to the payer (`Friends gave me cash`) and track change still owed or already returned.
- **Interactive walkthrough**: A 4-step **Guide** walks through groups, people, expenses, and sharing on first open and can be replayed anytime.
- **Compact shareable links (`#s=~...`)**: Binary-packs the group into a short URL hash so anyone can view what they owe and where to pay (GCash, Maya, bank) without an account or backend.
- **Local-first**: Saves groups in `localStorage` with JSON export and import.

## Screenshots

### Two-page notebook
![Open notebook spread](docs/screenshots/spread.png)

### Interactive walkthrough
![Interactive 4-step walkthrough guide](docs/screenshots/walkthrough.png)

### All groups & bookmark tabs
![All groups index with bookmark stars](docs/screenshots/all-groups.png)

### Adding an expense & tracking cash
![Add expense with cash and change tracking](docs/screenshots/add-expense.png)

### Draggable 3D page flip
![Mid-turn 3D spring page flip](docs/screenshots/page-flip.png)

### Tear-out delete with Undo
![Torn-out group page](docs/screenshots/tear-out.png)

### Compact shareable link
![Share link modal](docs/screenshots/share-link.png)

### Mobile view
<img src="docs/screenshots/mobile.png" alt="Mobile view" width="320" />

## Getting started

```bash
npm install
npm run dev
```

Open `http://localhost:5173/`.

## Scripts

```bash
npm run typecheck   # TypeScript check
npm run lint        # ESLint
npm test            # Vitest + React Testing Library
npm run build       # Production build
npm run check       # Run all checks + build
```

## Project structure

```text
src/
  components/   Notebook UI, custom selects, walkthrough tour, expense form, share modal
  domain/       Currency math, split calculator, settlement engine
  state/        React context and app state provider
  storage/      localStorage persistence, Zod schemas, compact #s= link codec
  utils/        Spring physics, clipboard, date formatting, IDs, text summaries
```
