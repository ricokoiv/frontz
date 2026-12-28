// Frontz: its page and client (src/frontz) on OpenFront's engine (packages).
import { createHash } from "crypto";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import { loadEnv, type Plugin } from "vite";
import { defineConfig } from "vitest/config";

const root = path.dirname(fileURLToPath(import.meta.url));
const outDir = path.join(root, "dist");
/** Friends can only play on the same build. The later one is the newer. */
const version = String(Date.now());

/**
 * The maps, by the path the code asks for. Each one's address holds a hash of
 * what's in it: browsers keep it for good, and a changed map gets a new one.
 */
const maps = (() => {
  const resources = path.join(root, "resources");
  const files = fs.globSync(["frontz/*/*", "maps/frontz*/*"], {
    cwd: resources,
  });
  return Object.fromEntries(
    files.sort().map((f) => {
      const { dir, name, ext } = path.posix.parse(f);
      const hash = createHash("sha256")
        .update(fs.readFileSync(path.join(resources, f)))
        .digest("hex")
        .slice(0, 10);
      return [f, `/assets/${dir}/${name}.${hash}${ext}`];
    }),
  );
})();

/** The notices of everything that ends up in the build. */
const licences: Plugin = {
  name: "frontz-licences",
  apply: "build",
  generateBundle() {
    const packages = new Set<string>();
    for (const id of this.getModuleIds()) {
      const m = /^(.*node_modules\/(?:@[^/]+\/)?[^/]+)\//.exec(id);
      if (m !== null) packages.add(m[1].replace(/^\0/, ""));
    }
    // Only its font files and CSS are used, which the module graph leaves out.
    packages.add(
      path.join(root, "node_modules/@fontsource-variable/mona-sans"),
    );
    const notices = [...packages].sort().map((dir) => {
      const { name, version } = JSON.parse(
        fs.readFileSync(path.join(dir, "package.json"), "utf8"),
      );
      const file = fs.readdirSync(dir).find((f) => /^licen[cs]e/i.test(f));
      if (file === undefined) this.error(`${name} has no licence file`);
      return `${name} ${version}\n\n${fs.readFileSync(path.join(dir, file), "utf8").trim()}`;
    });
    const read = (f: string) =>
      fs.readFileSync(path.join(root, f), "utf8").trim();
    // Their drawings are copied into the code, so they aren't among the packages.
    notices.push(
      `Keyline Icons\n\n${read("src/frontz/LICENSE.keyline-icons")}`,
      `Lucide\n\n${read("src/frontz/LICENSE.lucide")}`,
    );
    this.emitFile({
      type: "asset",
      fileName: "licences.txt",
      source:
        [
          read("README.md"),
          read("LICENSE"),
          // Holds the MIT notice of OpenFront's older code.
          read("LICENSING.md"),
          ...notices,
        ].join(`\n\n${"=".repeat(72)}\n\n`) + "\n",
    });
    // Without this, Cloudflare Pages answers for a missing file with the game's
    // page, which a tab from before a release would take for its map.
    this.emitFile({
      type: "asset",
      fileName: "404.html",
      source: `<!doctype html><meta charset="utf-8"><title>Frontz</title><p>Nothing here. <a href="/">Play Frontz</a>\n`,
    });
    // An open tab asks for it, to see whether there has been a release since.
    this.emitFile({ type: "asset", fileName: "version.txt", source: version });
    // Read by Cloudflare Pages and Netlify. Others ignore it.
    this.emitFile({
      type: "asset",
      fileName: "_headers",
      source: `/*
  X-Content-Type-Options: nosniff
  X-Frame-Options: DENY
  Referrer-Policy: no-referrer
/assets/*
  Cache-Control: public, max-age=31536000, immutable
/licences.txt
  Content-Type: text/plain; charset=utf-8
`,
    });
  },
};

/**
 * Umami counts visits and matches, without cookies. Whose Umami is up to
 * whoever builds it: without UMAMI_ID, nothing is counted.
 */
const analytics: Plugin = {
  name: "frontz-analytics",
  apply: "build",
  transformIndexHtml() {
    const id = loadEnv("production", root, "UMAMI_").UMAMI_ID;
    if (!id) {
      console.warn("No UMAMI_ID: this build has no analytics.");
      return [];
    }
    return [
      {
        tag: "script",
        attrs: {
          defer: true,
          src: "https://cloud.umami.is/script.js",
          "data-website-id": id,
          "data-domains": "frontz.mish.ee",
          // An invite is in the address after the #.
          "data-exclude-hash": "true",
          // When this version was built, in UTC.
          "data-tag": new Date(Number(version))
            .toISOString()
            .slice(0, 16)
            .replace("T", " "),
        },
        injectTo: "head",
      },
    ];
  },
};

export default defineConfig(({ command }) => ({
  root: path.join(root, "src/frontz"),
  publicDir: command === "serve" ? path.join(root, "resources") : false,
  resolve: {
    tsconfigPaths: true,
    alias: { resources: path.join(root, "resources") },
  },
  server: { port: 9100, fs: { allow: [root] } },
  define: {
    __VERSION__: version,
    "globalThis.__ASSET_MANIFEST__": JSON.stringify(
      command === "build" ? maps : {},
    ),
    __LANG_COVERAGE__: "{}",
    "process.env.GAME_ENV": JSON.stringify(
      command === "serve" ? "dev" : "prod",
    ),
    "process.env.WEBSOCKET_URL": '""',
    "process.env.API_DOMAIN": '""',
  },
  build: { outDir, emptyOutDir: true },
  test: { globals: true, include: ["tests/**/*.test.ts"] },
  plugins: [
    licences,
    analytics,
    {
      name: "frontz-maps",
      apply: "build",
      closeBundle() {
        for (const [from, to] of Object.entries(maps))
          fs.cpSync(path.join(root, "resources", from), path.join(outDir, to));
        // Link previews ask for it by this name.
        fs.cpSync(
          path.join(root, "resources/frontz/meta.jpg"),
          path.join(outDir, "frontz/meta.jpg"),
        );
      },
    },
  ],
}));
