# Status Site Local Guide

Architecture and conventions of the status page. The [README](README.md) owns its commands, tests and deployment. The Svelte path
instruction covers the CV only and does not apply here.

## Data flow

1. `.github/workflows/official-status-probe.yml` runs `npm run probe:all` on a schedule and commits the results to the orphan branch
   `status-data`.
2. `scripts/probe.ts` probes every service in its `SERVICES` list and appends the results to `raw/<day>.jsonl`.
3. `scripts/aggregate.ts` writes `fine.json`, `hourly.json` and `daily.json`.
4. `scripts/detectIncidents.ts` updates `incidents.json`. An incident opens after two probes in a row that are not healthy.
5. `src/lib/api/fetchStatusData.ts` loads these files in the browser. It caches the aggregates in memory and in `localStorage`, and the
   incidents in memory only. A hard reload clears the stored aggregates.

Rules that follow from this design:

- `hourly.json`, `daily.json` and `incidents.json` keep history that the raw files no longer contain. The scripts stop when one of these
  files is damaged, so repair it instead of deleting it.
- Each probe starts with warmup requests whose results are discarded. They wake services that scale to zero, so that the measured samples
  show normal response times. The number of samples and the timeouts are constants at the top of `scripts/probe.ts`.
- Pass every description from a service through `sanitizeDescription` in `scripts/sanitize.ts` before publishing it.

## Add a service

1. Add its ID to `ServiceId` and `SERVICE_IDS` in `src/lib/types/status.ts`, and to `SERVICE_DISPLAY_ORDER` in
   `src/lib/routes/pageLogic.ts`.
2. Write a parser and its test in `scripts/parsers/`.
3. Add it to `SERVICES` in `scripts/probe.ts`.
4. Add a storyline to `src/lib/api/mockData.ts`, so that it appears on `localhost`.

## Code layout

- `src/routes/+page.svelte` owns the page state, data loading and layout. Its styles are in the same file.
- `src/lib/components/` is grouped by page area: `chrome` (page controls), `summary`, `table`, `charts` and `incidents`.
- `src/lib/types/status.ts` owns the domain types and `WINDOW_CONFIGS`, which sets the length, data file and weekday chart of each filter
  window. Read those values from it instead of repeating them.
- `src/lib/aggregation/` and `src/lib/routes/` hold logic without Svelte, so tests can cover it without rendering a component.
- `src/lib/hooks/` holds hooks that use runes. They need the `.svelte.ts` extension.
- `src/lib/stores/themeStore.svelte.ts` stores the theme choice. A script in `src/app.html` applies it before the first paint and reads the
  same storage key.
- `scripts/` splits aggregation and incident detection into a main file, shared logic, services and sub-checks.

## Conventions

- Use runes, not the legacy reactive syntax.
- Check fetched data with the type guards in `src/lib/types/guards.ts`. The site has no schema library.
- Use `FilterChip` for rows of chips, and `Popover` for floating surfaces and dialogs. `SegmentTooltip` is the exception: it uses
  `usePopoverPosition`, because the way it flips at the edge of the window does not fit the shared component.
- Take colors from the custom properties in `src/app.css` instead of writing them in components. `--status-table-grid` is the column layout
  of the service table, and `.label-comment` and `.heading-hash` add the shared text prefixes.
- Keep the segments of the uptime bar as `<button>` elements with an `aria-label`.
- `src/lib/routes/keyboardShortcuts.ts` handles the keyboard shortcuts. When you change one, update the list in
  `KeyboardHelpOverlay.svelte`.
- Put tests beside the source as `*.test.ts`. Use `*.svelte.test.ts` when the test itself uses runes.
