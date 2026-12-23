# Bob's Bench

A personal benchmark for AI models. Save the prompts you test with, give them to any model, drop the output file back in, score it, and compare models side by side. Model scores, prices and speed come from [Artificial Analysis](https://artificialanalysis.ai) and [Arena](https://arena.ai/leaderboard), so your own results sit next to the public numbers. Everything is stored locally, so you can follow how models change over the years.

The interface is built on the Ply design system from [ply-designs](https://github.com/Dodothereal/ply-designs) (a reference copy is in `_design-ref/`): the same fonts, controls, animated icons, command palette, dialogs and motion.

![Bob's Bench](docs/hero.jpg)

Watch the [launch film](https://github.com/RodnanI/bobs-bench/releases/latest) (86 s, 1080p60).

| Overview | Add result |
| --- | --- |
| ![Overview heatmap](docs/overview.jpg) | ![Add result dialog](docs/add-result.jpg) |
| **Compare** | **Viewer** |
| ![Split compare view](docs/compare.jpg) | ![Full-screen viewer](docs/viewer.jpg) |

![Models page with Artificial Analysis and Arena data](docs/models.jpg)

## Start

Requires Node.js 22.13 or later (it uses the built-in `node:sqlite`).

```
npm install
npm start
```

Then open http://127.0.0.1:4310.

To try it with sample results first, run `npm run demo` and open http://127.0.0.1:4311. The demo uses its own `data-demo/` folder and never touches your data.

## How it works

1. **Prompts**: write or pick a prompt. Eight starter prompts are included (3D, physics, SVG, games, design, audio and data). Press **Copy prompt** (or `C`). A stopwatch starts in the top bar.
2. Paste the prompt into the model you are testing, wherever it runs.
3. When the model returns its HTML file, **drop it anywhere in the window**, paste the code with `Ctrl V`, or press `N`. The *Add result* dialog already knows the prompt, captures the time from the stopwatch, and guesses the model from the file name. Choose the model (search the catalog to track a new one on the spot), its reasoning level (each level shows its Artificial Analysis score), the cost if you know it, and a score out of 10 (a click gives a whole point; Alt-click, a drag or the arrow keys give halves).
4. Open any result to view it full screen at desktop, laptop, tablet or phone size, and edit its details. **Compare** shows every model's output for one prompt in a grid, in a split view with a divider, or one at a time in focus mode, where you rate them in one pass.
5. **Overview** starts with a heatmap of every model on every prompt. Click an empty cell to copy that prompt and start the stopwatch for that model. It also charts a terrain of scores, a timeline, progress by model release date, and score against cost or time. **Models** puts your results next to Artificial Analysis and Arena data. **Leaderboard** shows the whole catalog with the intelligence frontier over time.

Prompts open in read mode, so stray keys never change them. Press **Edit** (`E`) to change one. Editing a prompt that already has results drafts a new revision, so older results stay tied to the exact text they were made with.

## Model data

- **Artificial Analysis**: with a free API key (Settings, then *Artificial Analysis*), Bob's Bench uses the official Data API. Without a key, it reads the public leaderboard pages instead. That fallback can break if the site changes, so a key is the reliable option. The free tier allows 100 requests a day, and a full check uses a few.
- **Arena**: ratings come from the official [`lmarena-ai/leaderboard-dataset`](https://huggingface.co/datasets/lmarena-ai/leaderboard-dataset) on Hugging Face (CC BY 4.0): the Text, Code (WebDev), HTML and Vision leaderboards, plus score history.

The catalog is checked when you search for a model and the data is older than the interval in Settings (12 hours by default), or when you press *Check for new models*. It is never checked on page load. The one exception is the very first visit to the Leaderboard, when the catalog is empty. Each check stores a snapshot of the key numbers, so the history builds up over time. Run `npm run sync` to check from the command line.

Both sources require attribution when their data is shown. The app credits them on the Models and Leaderboard pages.

## Your data

Everything lives in `data/`: `bench.db` (SQLite), `artifacts/` (uploaded files) and `thumbs/` (preview images). Back it up by copying the folder, or use *Settings → Export* for a single JSON file that includes the files.

Deleted prompts, models and results can be restored with *Undo* and are removed for good after seven days.

## Thumbnails

If Chrome, Edge or Brave is installed, previews of HTML outputs are rendered in the background with `puppeteer-core`. Set `CHROME_PATH` to use a different browser, or `BENCH_THUMBS=off` to turn this off. Without a browser, cards show live, sandboxed previews instead.

## Security

- Uploaded outputs are served with `Content-Security-Policy: sandbox`, and frames use the `sandbox` attribute without `allow-same-origin`. Their scripts run, but they cannot read the app's storage or call its API.
- API changes only accept same-origin requests with a JSON body or a custom upload header.
- The server listens on `127.0.0.1` only. To reach it from other devices, set `HOST=0.0.0.0` and also set `BENCH_PASSWORD`, which turns on HTTP Basic authentication. The API key is stored in the database and is never sent to the browser.

## Settings by environment

| Variable | Default | Purpose |
| --- | --- | --- |
| `PORT` | `4310` | HTTP port |
| `HOST` | `127.0.0.1` | Interface to listen on |
| `BENCH_DATA` | `data` | Data folder |
| `BENCH_PASSWORD` | none | Password for HTTP Basic authentication |
| `CHROME_PATH` | auto | Browser used for thumbnails |
| `BENCH_THUMBS` | on | `off` disables rendered thumbnails |

## Keyboard

| Action | Keys |
| --- | --- |
| Find anything | `Ctrl K` |
| All workspaces | `Ctrl Shift K` |
| Switch workspace | `Alt 1` to `Alt 6` |
| Add a result | `N` |
| Paste an HTML output | `Ctrl V` |
| Undo a delete | `Ctrl Z` |
| Copy the prompt (Prompts) | `C` |
| Edit the prompt (Prompts) | `E`, then `Ctrl Enter` to save |
| New prompt (Prompts) | `Alt N` |
| Filter results (Results) | `/` |
| Chart type (Overview, Leaderboard) | `1` to `5` |
| Grid, split, focus (Compare) | `G`, `S`, `F` |
| Score in focus mode or the viewer | `1` to `9`, `0` for 10 |
| Previous or next result | `←` `→` |
| Settings | `Ctrl ,` |
| All shortcuts | `?` |

## Showcase film

`showcase/` records the real app and edits it into a launch film, `showcase/bobs-bench-launch.mp4` (1080p, 60 fps). It needs Chrome (set `CHROME_PATH` if it isn't in the default place) and ffmpeg on the `PATH`.

```
node showcase/record.mjs           # record the app, one frame at a time
node showcase/render.mjs --score   # write the edit's sound cues (clicks, keys, cuts, hits)
node showcase/music.mjs            # synthesize the soundtrack and sound effects from those cues
node showcase/render.mjs           # composite the titles, camera and pointer, then encode
```

The recorder runs its own demo bench on port 4320 with data under `showcase/.cache/`, so your own data is never touched. The edit itself is `showcase/film/film.js`; the compositor it uses is documented at the top of `showcase/film/kit.js`. `render.mjs --serve` opens the film for scrubbing at http://127.0.0.1:4330/?debug, `--stills 12,30` writes single frames to `showcase/checks/`, and `--scale 2` supersamples for a sharper encode. The cache holds every recorded frame and can be deleted once the film is made.

## Project layout

```
server/            Node server, no framework
  index.js         HTTP server, static files, sandboxed outputs
  api.js           JSON API
  db.js, seed.js   SQLite schema and starter prompts
  catalog/         Artificial Analysis and Arena sources, matching, sync
  thumbs.js        Rendered previews
  demo.js          Sample data for npm run demo
public/            The app: plain ES modules, no build step
  css/ply.css      Ply design system styles (copied from ply-designs)
  css/bench/       Bob's Bench additions, one file per area
  js/core/         Shell, motion, icons, dialogs, charts, store
  js/apps/         Overview, Prompts, Results, Compare, Models, Leaderboard
showcase/          Launch film: recorder, compositor, music, render
```

Fonts: Geist, IBM Plex Mono and Source Serif 4 under the SIL Open Font License (see `public/fonts/LICENSES.txt`).
