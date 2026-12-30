/**
 * The product's name, in one place (#9, #30). All copy and AI prompts under src read the name from here, so a
 * rename starts with this file. Use BRAND.name in new copy; don't type the name. It was "Lookout" until 0.8.0.
 * Saved "closed" notes keep the old name, and linkState matches both. Static files (public/, extension/, docs)
 * say the name directly. The web address, cookie, storage keys and server paths still say lookout on purpose.
 */
export const BRAND = {
  name: "Refd",
  tagline: "a search agent that reads the postings for you",
  maker: { name: "Eric Devlin", url: "https://ericdevlin.co" },
  repo: "https://github.com/ericseandevlin/refd",
} as const;

/** "Page · Refd", the title format every public page uses. */
export const pageTitle = (page: string) => `${page} · ${BRAND.name}`;
