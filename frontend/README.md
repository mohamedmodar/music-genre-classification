# TuneTag frontend

React 19 + TypeScript (strict) + Vite + Tailwind v4, with React Router, TanStack Query, React Hook Form and Zod.

## Run it

```bash
cp .env.example .env     # VITE_API_MODE=mock by default
npm install
npm run dev              # http://localhost:5173
npm test                 # unit tests (upload validation, playlists)
npm run build            # typecheck + production build
```

## Docker

`Dockerfile` builds the app in `http` mode and serves it with unprivileged Nginx on port 8080 (`nginx/`). Nginx forwards `/api` to the API container, falls back to `index.html` for app routes, caches hashed assets for a year, and adds a Content Security Policy and other security headers.

## API modes

| `VITE_API_MODE` | What happens |
|---|---|
| `mock` (default) | Everything runs in the browser against `localStorage`. File size and duration are real; **genre predictions are simulated** from a hash of the file and mean nothing. A banner on every page says so. For UI development only. |
| `http` | Calls the Node API at `/api/v1`. The Vite dev server proxies `/api` to `VITE_DEV_API_TARGET` so the refresh-token cookie stays same-origin. |

The contract both modes implement is `src/api/types.ts` (`ApiClient`), described in `../IMPLEMENTATION_PLAN.md`.

## Structure

```
src/
  api/          types.ts (contract), http.ts (fetch + refresh-on-401), mock.ts, session.ts (in-memory access token)
  features/
    auth/       AuthProvider, route guards, Zod schemas
    analyses/   TanStack Query hooks
    playlists/  file and folder picking, background uploads, TanStack Query hooks
  components/   AppShell, SliceStrip, BarList, AnalysisTable, ui primitives
  pages/        one file per route (lazy-loaded)
  lib/          config, genres, formatting, upload validation, audio probing
  styles/       Tailwind theme tokens
```

## Decisions

- **Access token in memory, refresh token in an HttpOnly cookie.** On reload the app calls `/auth/refresh`; concurrent 401s share one refresh.
- **Client-side upload checks are for feedback only.** Format is detected from the file's first bytes (not its name or MIME type), size and duration are checked before upload. The backend repeats all of it.
- **Results and details are one page** (`/analyses/:id`); after upload it opens with a "just analyzed" state.
- **Playlist uploads run outside React**, three at a time, so they continue while the user moves between pages. Failed uploads can be retried; closing the tab mid-upload asks first.
- **Playlist files are made in the browser** as `.m3u8` with relative paths, so they work from inside the user's music folder. They hold no audio.
- **History filters live in the URL**, so filtered views survive reloads and can be bookmarked.
- **Charts highlight one genre** in the accent colour and keep the rest neutral, with every genre labelled; ten distinct colours can't be told apart reliably, especially with colour-vision deficiencies. The slice strip has a table view.
- **Design:** sleeve-grey paper, indigo ink, one magenta "record label" accent; Archivo (self-hosted variable font) using its width axis: expanded for headlines, condensed for slice labels.
