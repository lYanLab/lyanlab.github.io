import fs from "node:fs";
import path from "node:path";
import { defineConfig } from "vite";
import { site } from "./site.config.js";

const root = path.resolve("src");
const partialsDir = path.join(root, "partials");

function escapeText(value) {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
}

function readPartial(name) {
  const file = path.join(partialsDir, name.replace(/^partials\//, ""));
  if (!fs.existsSync(file)) {
    throw new Error(`Missing partial: ${name}`);
  }
  return fs.readFileSync(file, "utf8");
}

function applyFlags(html, flags) {
  let out = html;
  for (const [name, on] of Object.entries(flags)) {
    const re = new RegExp(`<!-- @if ${name} -->([\\s\\S]*?)<!-- @endif -->`, "g");
    out = out.replace(re, on ? "$1" : "");
  }
  return out;
}

function expand(html, opts, depth = 0) {
  if (depth > 12) throw new Error("Include depth exceeded");
  const includeRe = /<!-- @include\s+(\S+)\s*([\s\S]*?)-->/g;
  if (!includeRe.test(html)) return html;
  includeRe.lastIndex = 0;
  const next = html.replace(includeRe, (_, name, argstr) => {
    const attrs = {};
    for (const match of argstr.matchAll(/([\w-]+)="([^"]*)"/g)) {
      attrs[match[1]] = match[2];
    }
    let partial = readPartial(name);
    const page = attrs.page || "";
    partial = partial.replaceAll("{{navClass}}", page === "home" ? "" : "solid");
    partial = partial.replaceAll("{{contactHref}}", page === "home" ? "#contact" : "/#contact");
    for (const key of ["mentoring", "ndmind", "ethereal", "work"]) {
      const current = page === key ? ' aria-current="page"' : "";
      partial = partial.replaceAll(`{{${key}Current}}`, current);
    }
    for (const [key, value] of Object.entries(attrs)) {
      partial = partial.replaceAll(`{{${key}}}`, escapeText(value));
    }
    partial = partial.replaceAll("{{SITE_URL}}", opts.url);
    partial = partial.replaceAll("{{KOFI_URL}}", opts.kofiUrl || "");
    partial = partial.replaceAll("{{WALLET}}", opts.walletAddress || "");
    return partial;
  });
  return expand(next, opts, depth + 1);
}

function htmlIncludes(opts) {
  const flags = {
    review: opts.review,
    support: opts.supportLive,
    video: opts.videoLive,
    email: opts.emailLive,
    form: opts.formLive,
  };
  return {
    name: "html-includes",
    transformIndexHtml: {
      order: "pre",
      handler(html) {
        let out = expand(html, opts);
        out = applyFlags(out, flags);
        out = out.replaceAll("{{SITE_URL}}", opts.url);
        out = out.replaceAll("{{KOFI_URL}}", opts.kofiUrl || "");
        out = out.replaceAll("{{WALLET}}", opts.walletAddress || "");
        return out;
      },
    },
    configurePreviewServer(server) {
      return () => {
        server.middlewares.use((req, _res, next) => {
          const raw = req.url || "/";
          const pathname = raw.split("?")[0];
          if (
            pathname.startsWith("/assets") ||
            pathname.startsWith("/media") ||
            pathname.startsWith("/fonts") ||
            pathname.includes(".")
          ) {
            return next();
          }
          const known = new Set([
            "/",
            "/mentoring",
            "/mentoring/",
            "/ndmind",
            "/ndmind/",
            "/ethereal-realm",
            "/ethereal-realm/",
            "/work",
            "/work/",
            "/404.html",
          ]);
          if (opts.supportLive) {
            known.add("/support");
            known.add("/support/");
          }
          if (!known.has(pathname)) req.url = "/404.html";
          next();
        });
      };
    },
  };
}

export default defineConfig(({ mode }) => {
  const review = mode === "review";
  const input = {
    main: path.resolve("src/index.html"),
    mentoring: path.resolve("src/mentoring/index.html"),
    ndmind: path.resolve("src/ndmind/index.html"),
    ethereal: path.resolve("src/ethereal-realm/index.html"),
    work: path.resolve("src/work/index.html"),
    notfound: path.resolve("src/404.html"),
  };
  if (site.supportLive) {
    input.support = path.resolve("src/support/index.html");
  }
  return {
    root,
    publicDir: path.resolve("public"),
    base: "/",
    appType: "mpa",
    plugins: [htmlIncludes({ ...site, review })],
    build: {
      outDir: path.resolve(review ? "dist-review" : "dist"),
      emptyOutDir: true,
      sourcemap: false,
      assetsInlineLimit: 0,
      rollupOptions: {
        input,
        output: {
          manualChunks(id) {
            if (id.includes("node_modules/three")) return "effects-vendor";
            if (id.includes(`${path.sep}js${path.sep}effects${path.sep}`)) return "effects";
          },
        },
      },
    },
    preview: {
      host: "127.0.0.1",
      port: 4173,
      strictPort: true,
    },
  };
});
