// Frontz: its page and client (src/frontz) on OpenFront's engine (packages).
import { execFileSync } from "child_process";
import fs from "fs";
import os from "os";
import path from "path";
import { fileURLToPath } from "url";
import type { Plugin } from "vite";
import { defineConfig } from "vitest/config";

const root = path.dirname(fileURLToPath(import.meta.url));
const outDir = path.join(root, "dist");

/**
 * The whole project. The licence (AGPL) wants every player to be able to get
 * this source, so each build carries its own.
 */
const SOURCE = [
  ".gitignore",
  ".node-version",
  ".npmrc",
  ".oxfmtrc.json",
  ".oxlintrc.json",
  "LICENSE",
  "LICENSE-ASSETS",
  "LICENSING.md",
  "README.md",
  "map-generator",
  "package-lock.json",
  "package.json",
  "packages",
  "resources",
  "scripts",
  "src",
  "tests",
  "tsconfig.base.json",
  "tsconfig.json",
  "vite.config.ts",
  "wrangler.jsonc",
];

function packSource() {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "frontz-"));
  const skip =
    /^(node_modules|dist|build|coverage|\.DS_Store|\.env.*|.*\.log)$/;
  for (const f of SOURCE)
    fs.cpSync(path.join(root, f), path.join(tmp, "frontz-source", f), {
      recursive: true,
      filter: (from) => !skip.test(path.basename(from)),
    });
  execFileSync("tar", [
    "-czf",
    path.join(outDir, "frontz-source.tar.gz"),
    "-C",
    tmp,
    "frontz-source",
  ]);
  fs.rmSync(tmp, { recursive: true });
}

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
        packSource();
      },
    },
  ],
}));
