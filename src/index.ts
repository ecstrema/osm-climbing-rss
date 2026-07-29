import { mkdir } from "fs/promises";

type OsmElementType = "node" | "way" | "relation";

interface OverpassElement {
  type: OsmElementType;
  id: number;
  lat?: number;
  lon?: number;
  center?: {
    lat: number;
    lon: number;
  };
  timestamp: string;
  version: number;
  changeset: number;
  user?: string;
  uid?: number;
  tags?: Record<string, string>;
}

interface OverpassResponse {
  elements: OverpassElement[];
}

const OVERPASS_ENDPOINTS = (process.env.OVERPASS_URLS ??
  process.env.OVERPASS_URL ??
  [
    "https://overpass.kumi.systems/api/interpreter",
    "https://lz4.overpass-api.de/api/interpreter",
    "https://overpass-api.de/api/interpreter",
  ].join(","))
  .split(",")
  .map((url) => url.trim())
  .filter((url) => url.length > 0);
const SITE_URL = process.env.SITE_URL ?? "";
const FEED_URL = process.env.FEED_URL ?? (SITE_URL ? `${SITE_URL.replace(/\/$/, "")}/feed.xml` : "");
const GITHUB_REPOSITORY = process.env.GITHUB_REPOSITORY ?? "";
const DAYS_LOOKBACK = 7;
const OUTPUT_DIR = process.env.OUTPUT_DIR ?? "public";

function xmlEscape(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&apos;");
}

function toOverpassTimestamp(date: Date): string {
  return date.toISOString().replace(/\.\d{3}Z$/, "Z");
}

function objectLink(element: OverpassElement): string {
  return `https://www.openstreetmap.org/${element.type}/${element.id}`;
}

function elementCoordinates(element: OverpassElement): string {
  const lat = element.center?.lat ?? element.lat;
  const lon = element.center?.lon ?? element.lon;
  return lat !== undefined && lon !== undefined ? `${lat}, ${lon}` : "unknown";
}

function buildOverpassQuery(sinceTimestamp: string): string {
  return `
[out:json][timeout:180];
area["name"="Quebec"]["boundary"="administrative"]["admin_level"="4"]["ISO3166-2"="CA-QC"]->.searchArea;
nwr["sport"="climbing"](area.searchArea)(newer:"${sinceTimestamp}");
out center meta;
`;
}

async function fetchClimbingElements(): Promise<OverpassElement[]> {
  const since = new Date(Date.now() - DAYS_LOOKBACK * 24 * 60 * 60 * 1000);
  const query = buildOverpassQuery(toOverpassTimestamp(since));
  const errors: string[] = [];
  const body = new URLSearchParams({ data: query });

  for (const endpoint of OVERPASS_ENDPOINTS) {
    const response = await fetch(endpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
        Accept: "application/json,text/plain,*/*",
        "User-Agent": "osm-climbing-rss/1.0 (+https://github.com/)",
      },
      body,
    });

    if (!response.ok) {
      errors.push(`${endpoint} -> ${response.status}`);
      continue;
    }

    const payload = (await response.json()) as OverpassResponse;
    return payload.elements ?? [];
  }

  throw new Error(`Overpass request failed for all endpoints: ${errors.join("; ")}`);
}

function elementCategory(element: OverpassElement): "Added" | "Modified" {
  return element.version === 1 ? "Added" : "Modified";
}

function buildRss(elements: OverpassElement[], generatedAt: Date): string {
  const sorted = [...elements].sort((a, b) => Date.parse(b.timestamp) - Date.parse(a.timestamp));
  const items = sorted
    .map((element) => {
      const title = `${elementCategory(element)} climbing ${element.type} ${element.id}`;
      const link = objectLink(element);
      const name = element.tags?.name ? `Name: ${element.tags.name}<br/>` : "";
      const description = `${name}Coordinates: ${elementCoordinates(element)}<br/>Last change: ${element.timestamp}<br/>Version: ${element.version}<br/>Changeset: ${element.changeset}<br/>Editor: ${element.user ?? "unknown"}`;
      const guid = `${link}?v=${element.version}&ts=${encodeURIComponent(element.timestamp)}`;
      const pubDate = new Date(element.timestamp).toUTCString();
      return [
        "    <item>",
        `      <title>${xmlEscape(title)}</title>`,
        `      <link>${xmlEscape(link)}</link>`,
        `      <guid isPermaLink="false">${xmlEscape(guid)}</guid>`,
        `      <pubDate>${xmlEscape(pubDate)}</pubDate>`,
        `      <description>${xmlEscape(description)}</description>`,
        "    </item>",
      ].join("\n");
    })
    .join("\n");

  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">',
    "  <channel>",
    "    <title>Quebec Climbing OSM Updates (last 7 days)</title>",
    "    <description>Added or modified OpenStreetMap elements with sport=climbing in Quebec, Canada.</description>",
    `    <link>${xmlEscape(SITE_URL || "https://www.openstreetmap.org")}</link>`,
    FEED_URL ? `    <atom:link href="${xmlEscape(FEED_URL)}" rel="self" type="application/rss+xml" />` : "",
    "    <language>en-ca</language>",
    `    <lastBuildDate>${generatedAt.toUTCString()}</lastBuildDate>`,
    `    <generator>${xmlEscape("bun + overpass")}</generator>`,
    items,
    "  </channel>",
    "</rss>",
  ]
    .filter(Boolean)
    .join("\n");
}

function buildIssueLink(): string {
  if (!GITHUB_REPOSITORY) {
    return "https://github.com/issues/new";
  }

  return `https://github.com/${GITHUB_REPOSITORY}/issues/new?title=Region%20request%3A%20Climbing%20RSS&body=Please%20add%20this%20region%3A%20`;
}

function buildWelcomePage(feedPath: string): string {
  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>OSM Climbing RSS</title>
  </head>
  <body>
    <h1>Welcome to OSM Climbing RSS</h1>
    <p>This feed tracks OpenStreetMap elements with <code>sport=climbing</code> that were updated in the last 7 days in Quebec, Canada.</p>
    <ul>
      <li><a href="${xmlEscape(feedPath)}">RSS feed</a></li>
      <li><a href="${xmlEscape(buildIssueLink())}">Ask for more regions</a></li>
    </ul>
  </body>
</html>
`;
}

async function main(): Promise<void> {
  const generatedAt = new Date();
  const elements = await fetchClimbingElements();
  const rss = buildRss(elements, generatedAt);
  await mkdir(OUTPUT_DIR, { recursive: true });
  await Bun.write(`${OUTPUT_DIR}/feed.xml`, rss);
  await Bun.write(`${OUTPUT_DIR}/index.html`, buildWelcomePage(FEED_URL || "./feed.xml"));
  await Bun.write(`${OUTPUT_DIR}/.nojekyll`, "");
  console.log(`Wrote ${OUTPUT_DIR}/feed.xml (${elements.length} items) and ${OUTPUT_DIR}/index.html`);
}

await main();
