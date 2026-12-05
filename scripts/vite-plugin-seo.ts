// Makes the site readable without JavaScript, for search engines and link previews.
//
// - Fills the %SITE_…% placeholders in index.html from site.config.ts and adds JSON-LD.
// - On build, prerenders the current and upcoming notices into <div id="root"> from the
//   compiled data (public/data/impacts.json, written by `npm run data` just before). React's
//   createRoot replaces that markup when the app mounts, so the app itself is unchanged.
// - On build, writes robots.txt and sitemap.xml into dist.
//
// Every daily data commit redeploys the site, so the prerendered list stays current.
import { readFileSync } from "node:fs"
import { join } from "node:path"
import type { Plugin } from "vite"

import { SITE_DESCRIPTION, SITE_NAME, SITE_TITLE, SITE_URL } from "../site.config.ts"
import type { ImpactFile } from "../src/types.ts"

type Notice = ImpactFile["impacts"][number]

const TZ = "America/New_York"
// The app's status colours (src/lib/impacts.ts).
const COLORS = { active: "#e5484d", upcoming: "#3e63dd" }

const esc = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;")

const PLACEHOLDERS: Record<string, string> = {
  SITE_URL,
  SITE_NAME,
  SITE_TITLE,
  SITE_DESCRIPTION,
}

export default function seo(): Plugin {
  let publicDir = ""
  let data: ImpactFile | null = null
  const load = () => {
    if (data) return data
    const file = join(publicDir, "data/impacts.json")
    try {
      data = JSON.parse(readFileSync(file, "utf8")) as ImpactFile
    } catch (e) {
      throw new Error(`seo: can't read ${file}; run \`npm run data\` first (${(e as Error).message})`)
    }
    return data
  }

  return {
    name: "seo",
    configResolved(config) {
      publicDir = config.publicDir
    },
    transformIndexHtml: {
      order: "pre",
      handler(html, ctx) {
        html = html.replace(/%(SITE_[A-Z_]+)%/g, (m, key: string) => (key in PLACEHOLDERS ? esc(PLACEHOLDERS[key]) : m))
        const jsonLd = JSON.stringify({
          "@context": "https://schema.org",
          "@type": "WebSite",
          name: SITE_NAME,
          url: `${SITE_URL}/`,
          description: SITE_DESCRIPTION,
          inLanguage: "en-US",
        }).replace(/</g, "\\u003c")
        const tags = [{ tag: "script", attrs: { type: "application/ld+json" }, children: jsonLd, injectTo: "head" as const }]
        if (ctx.server) return { html, tags }

        const root = '<div id="root"></div>'
        if (!html.includes(root)) throw new Error(`seo: index.html has no ${root} to prerender into`)
        return {
          html: html.replace(root, `<div id="root">${prerender(load(), Date.now())}</div>`),
          tags: [
            ...tags,
            { tag: "style", children: STYLE, injectTo: "head" as const },
            // Without JavaScript the theme script can't add .dark, so follow the system setting.
            { tag: "noscript", children: `<style>${NOSCRIPT_DARK}</style>`, injectTo: "head" as const },
          ],
        }
      },
    },
    generateBundle() {
      const d = load()
      this.emitFile({
        type: "asset",
        fileName: "robots.txt",
        source: `User-agent: *\nAllow: /\n\nSitemap: ${SITE_URL}/sitemap.xml\n`,
      })
      // lastmod: when the notices last changed (not the daily check that found nothing new).
      this.emitFile({
        type: "asset",
        fileName: "sitemap.xml",
        source: [
          '<?xml version="1.0" encoding="UTF-8"?>',
          '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
          `  <url><loc>${esc(SITE_URL)}/</loc><lastmod>${d.fetchedAt}</lastmod></url>`,
          "</urlset>",
          "",
        ].join("\n"),
      })
    },
  }
}

const fullFmt = new Intl.DateTimeFormat("en-US", {
  timeZone: TZ,
  weekday: "short",
  month: "short",
  day: "numeric",
  year: "numeric",
  hour: "numeric",
  minute: "2-digit",
})
const shortFmt = new Intl.DateTimeFormat("en-US", {
  timeZone: TZ,
  weekday: "short",
  month: "short",
  day: "numeric",
  hour: "numeric",
  minute: "2-digit",
})
const dayKey = new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit" })
const timeFmt = new Intl.DateTimeFormat("en-US", { timeZone: TZ, hour: "numeric", minute: "2-digit" })
const yearFmt = new Intl.DateTimeFormat("en-US", { timeZone: TZ, year: "numeric" })

const time = (iso: string, text: string) => `<time datetime="${esc(iso)}">${esc(text)}</time>`

/** "Fri, Dec 11, 2026, 6:00 AM – 4:00 PM ET", in Eastern time. */
function dateRange(start: string, end: string | null) {
  const s = new Date(start)
  if (!end) return `From ${time(start, fullFmt.format(s))} ET · no end date posted`
  const e = new Date(end)
  const endText = dayKey.format(s) === dayKey.format(e) ? timeFmt.format(e) : fullFmt.format(e)
  return `${time(start, fullFmt.format(s))} – ${time(end, endText)} ET`
}

function status(n: Notice, now: number) {
  if (n.resolved) return "resolved"
  if (now < Date.parse(n.start)) return "upcoming"
  if (n.end && now > Date.parse(n.end)) return "ended"
  return "active"
}

function item(n: Notice, color: string, active: boolean) {
  const flag = active && n.notice !== "planned" ? ` <span class="pre-flag">${n.notice === "emergency" ? "Emergency" : "Unplanned"}</span>` : ""
  const places = n.places.map((p) => p.label).join(", ")
  return `<li class="pre-item"><span class="pre-dot" style="background:${color}"></span><div>
<h3>${esc(n.title)}${flag}</h3>
<p class="pre-place">${esc(places)}</p>
<p class="pre-when">${dateRange(n.start, n.end)}</p>
</div></li>`
}

function section(id: string, title: string, notices: Notice[], color: string, active: boolean, empty: string) {
  const body = notices.length
    ? `<ul>\n${notices.map((n) => item(n, color, active)).join("\n")}\n</ul>`
    : `<p class="pre-empty">${empty}</p>`
  return `<section aria-labelledby="${id}"><h2 id="${id}">${title} <span>${notices.length}</span></h2>\n${body}\n</section>`
}

function prerender(d: ImpactFile, now: number) {
  const active = d.impacts.filter((n) => status(n, now) === "active").sort((a, b) => Date.parse(b.start) - Date.parse(a.start))
  const upcoming = d.impacts.filter((n) => status(n, now) === "upcoming").sort((a, b) => Date.parse(a.start) - Date.parse(b.start))
  const checked = new Date(d.checkedAt)
  const checkedText = (yearFmt.format(checked) === yearFmt.format(now) ? shortFmt : fullFmt).format(checked)
  const source = esc(d.source)
  return `<div class="pre">
<div class="pre-side">
<header class="pre-head">
<h1><span class="pre-mark" aria-hidden="true">${MARK}</span>${esc(SITE_NAME)}</h1>
<p>Unofficial · Outages and closures at UMD College Park · Checked ${time(d.checkedAt, checkedText)}</p>
</header>
<p class="pre-intro">An unofficial list of the service outages, road closures and elevator work on the University of Maryland, College Park campus that are in effect or coming up, as posted on <a href="${source}">Facilities Management's service impacts page</a> at the last check. Times are Eastern.</p>
${section("pre-now", "In effect", active, COLORS.active, true, "No service impacts are in effect right now.")}
${section("pre-upcoming", "Upcoming", upcoming, COLORS.upcoming, false, "Nothing scheduled yet.")}
<footer class="pre-foot">${esc(SITE_NAME)} is unofficial and not affiliated with the University of Maryland. Parsed daily from <a href="${source}">Facilities Management's notices</a>; locations are best-effort.</footer>
</div>
<div class="pre-map"><noscript><p>The interactive map needs JavaScript. The notices are listed on the left.</p></noscript></div>
</div>`
}

// The app's header mark (lucide's triangle-alert).
const MARK =
  '<svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3"/><path d="M12 9v4"/><path d="M12 17h.01"/></svg>'

// Mirrors the app's sidebar (sizes and colours from src/index.css) so the switch to the app is
// quiet. Only the prerendered markup uses these classes, and it's gone once React mounts.
const STYLE = `
.pre{display:flex;height:100dvh;background:var(--background);color:var(--foreground)}
.pre-side{display:flex;flex-direction:column;width:400px;flex-shrink:0;overflow-y:auto;border-right:1px solid var(--border)}
.pre-map{flex:1;display:flex;align-items:center;justify-content:center;background:var(--muted);color:var(--muted-foreground);font-size:14px;padding:24px;text-align:center}
.pre-head{padding:16px 16px 12px}
.pre-head h1{display:flex;align-items:center;gap:8px;font-size:16px;line-height:1.5;font-weight:600;letter-spacing:-0.025em}
.pre-mark{display:flex;align-items:center;justify-content:center;width:24px;height:24px;border-radius:6px;background:var(--foreground);color:var(--background)}
.pre-head p{margin-top:4px;font-size:12px;line-height:1.35;color:var(--muted-foreground)}
.pre-intro{padding:0 16px 12px;font-size:13px;line-height:1.5;color:var(--muted-foreground)}
.pre a{color:inherit;text-decoration:underline;text-underline-offset:2px}
.pre a:hover{color:var(--foreground)}
.pre section{border-top:1px solid var(--border);padding:12px 8px 4px}
.pre h2{padding:0 10px 4px;font-size:12px;font-weight:500;color:var(--muted-foreground);text-transform:uppercase;letter-spacing:0.04em}
.pre h2 span{margin-left:4px;font-variant-numeric:tabular-nums}
.pre-item{display:flex;gap:12px;padding:10px}
.pre-dot{width:10px;height:10px;margin-top:5px;flex-shrink:0;border-radius:9999px}
.pre-item h3{font-size:14px;line-height:1.375;font-weight:500}
.pre-flag{margin-left:4px;font-size:11px;font-weight:500;color:var(--destructive);white-space:nowrap}
.pre-place{margin-top:2px;font-size:13px;line-height:1.35;color:color-mix(in oklab,var(--foreground) 75%,transparent)}
.pre-when{margin-top:2px;font-size:12px;line-height:1.35;color:var(--muted-foreground);font-variant-numeric:tabular-nums}
.pre-empty{padding:16px 10px;font-size:14px;color:var(--muted-foreground)}
.pre-foot{margin-top:auto;border-top:1px solid var(--border);padding:10px 16px;font-size:11px;line-height:1.625;color:var(--muted-foreground)}
@media (max-width:767px){
.pre{display:block;height:auto;min-height:100dvh}
.pre-side{width:auto;overflow:visible;border-right:0}
.pre-map{display:none}
}
`

// src/index.css's .dark colours, for the prerendered page only when JavaScript is off. `html:root`
// outranks the stylesheet's `:root`, which loads after this.
const NOSCRIPT_DARK = `@media (prefers-color-scheme:dark){html:root{--background:oklch(0.145 0 0);--foreground:oklch(0.985 0 0);--muted:oklch(0.269 0 0);--muted-foreground:oklch(0.708 0 0);--border:oklch(1 0 0 / 10%);--destructive:oklch(0.704 0.191 22.216)}}`
