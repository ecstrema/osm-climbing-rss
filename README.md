# This repository is archived. Please use https://ecstrema.github.io/bloknote/settings for climbing osm rss feeds.

# OSM climbing RSS (Quebec)

Very small Bun + TypeScript app that:

- fetches OpenStreetMap data from Overpass
- finds all `sport=climbing` elements modified in the last 7 days in Quebec, Canada
- builds an RSS feed (`public/feed.xml`) with Added/Modified info
- builds a simple welcome page (`public/index.html` by default) with:
  - a link to the RSS feed
  - a link to request more regions
- publishes a generated artifact directory directly to GitHub Pages every 24 hours (no generated XML/HTML committed)

## Local run

```bash
bun install
bun run build-feed
```

Generated files:

- `public/feed.xml`
- `public/index.html`

Use a different output folder:

```bash
OUTPUT_DIR=site bun run build-feed
```

## GitHub Pages automation

Workflow file: `.github/workflows/publish-pages.yml`

- schedule: every day (`0 0 * * *`)
- manual run: `workflow_dispatch`
- deploy target: GitHub Pages via Actions artifact upload from `site/` (generated in CI only)

Before first deploy, ensure GitHub Pages is enabled for the repo and set to **GitHub Actions** as source.
