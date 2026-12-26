// Frontz: its page and client (src/frontz) on OpenFront's engine (packages).
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import type { Plugin } from "vite";
import { defineConfig } from "vitest/config";

const root = path.dirname(fileURLToPath(import.meta.url));
const outDir = path.join(root, "dist");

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
    this.emitFile({
      type: "asset",
      fileName: "licences.txt",
      source:
        [read("README.md"), read("LICENSE"), ...notices].join(
          `\n\n${"=".repeat(72)}\n\n`,
        ) + "\n",
    });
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

export default defineConfig(({ command }) => ({
  root: path.join(root, "src/frontz"),
  publicDir: command === "serve" ? path.join(root, "resources") : false,
  resolve: {
    tsconfigPaths: true,
    alias: { resources: path.join(root, "resources") },
  },
  server: { port: 9100, fs: { allow: [root] } },
  define: {
    // Friends can only play on the same build. The later one is the newer.
    __VERSION__: String(Date.now()),
    __ASSET_MANIFEST__: "{}",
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
    {
      name: "frontz-maps",
      apply: "build",
      closeBundle() {
        fs.cpSync(
          path.join(root, "resources/frontz"),
          path.join(outDir, "frontz"),
          { recursive: true },
        );
        for (const m of fs
          .readdirSync(path.join(root, "resources/maps"))
          .filter((m) => m.startsWith("frontz"))) {
          fs.cpSync(
            path.join(root, "resources/maps", m),
            path.join(outDir, "maps", m),
            { recursive: true },
          );
        }
      },
    },
  ],
}));
