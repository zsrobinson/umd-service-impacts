// The site's public identity, used for index.html's head tags, robots.txt, sitemap.xml and the
// prerendered page (scripts/vite-plugin-seo.ts), and the app's header (src/App.tsx). Moving to
// another domain is a change to SITE_URL alone.

/** Where the site is served, without a trailing slash. */
export const SITE_URL = "https://terpoutages.zsrobinson.com"

export const SITE_NAME = "Terp Outages"

/** The <title>: the words people search for, under ~65 characters. */
export const SITE_TITLE = "Terp Outages: UMD Outages, Road Closures & Elevator Work"

export const SITE_DESCRIPTION =
  "Unofficial map of current and upcoming service outages, road closures and elevator work on the University of Maryland, College Park campus, from Facilities Management's notices."
