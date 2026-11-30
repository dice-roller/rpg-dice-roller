import commonjs from "@rollup/plugin-commonjs";
import license from "rollup-plugin-license";
import { nodeResolve } from "@rollup/plugin-node-resolve";
import terser from "@rollup/plugin-terser";
import typescript from "@rollup/plugin-typescript";
import { visualizer } from "rollup-plugin-visualizer";
import { minify as minifyJavaScript } from "terser";

const analyze = process.env.ANALYZE === "true";
const reportDir = "bundle-analysis";
const inputPath = "src/index.ts";
const outputDirectory = (format) => `${analyze ? reportDir : "dist"}/${format}`;
const outputPath = (format, minify = false) =>
  `${outputDirectory(format)}/bundle${minify ? ".min" : ""}.js`;
const packageName = "rpgDiceRoller";

// The ESM entry point carries the full banner. Its internal modules are
// distributed together with the package's LICENSE file.
const licenseBanner = (entryOnly = false) => {
  const plugin = license({
    banner: {
      content: {
        file: "./banner.txt",
      },
    },
  });

  if (!entryOnly) return plugin;

  return {
    ...plugin,
    renderChunk(code, chunk, options) {
      return chunk.isEntry
        ? plugin.renderChunk.call(this, code, chunk, options)
        : null;
    },
  };
};

/**
 * Returns the list of common plugins.
 *
 * @param {boolean} [minify=false]
 */
const plugins = (minify = false) => [
  // compile TypeScript (type errors fail the build)
  typescript({
    tsconfig: "./tsconfig.json",
    include: ["src/**/*.ts"],
    exclude: ["tests/**"],
    noEmitOnError: true,
    removeComments: true,
    sourceMap: analyze && minify,
  }),
  // resolve third party library imports
  nodeResolve(),
  // handle commonJS modules
  commonjs(),
  // minify the bundle
  minify ? terser({ ecma: 2022, toplevel: true, keep_classnames: true }) : null,
  licenseBanner(!minify),
];

// Generate reports only when explicitly requested. Use source maps for UMD
// attribution, and per-module compression estimates for the unminified ESM.
// Analysis builds stay out of dist.
const reports = (format) =>
  analyze
    ? [
        visualizer({
          filename: `${reportDir}/stats-${format}.html`,
          title: `RPG Dice Roller – ${format.toUpperCase()}`,
          template: "treemap",
          gzipSize: format === "esm",
          brotliSize: format === "esm",
          sourcemap: format === "umd",
        }),
        visualizer({
          filename: `${reportDir}/stats-${format}.json`,
          template: "raw-data",
          gzipSize: format === "esm",
          brotliSize: format === "esm",
          sourcemap: format === "umd",
        }),
      ]
    : [];

// The generated Peggy parser is large and not intended for manual debugging.
// Keep the handwritten ESM code readable and let Rollup handle the module imports.
const minifyGrammar = () => ({
  name: "minify-generated-grammar",
  async transform(code, id) {
    if (!id.endsWith("/src/parser/generated/grammar.js")) {
      return null;
    }

    const result = await minifyJavaScript(code, {
      module: true,
      keep_classnames: true,
      compress: { passes: 3 },
      sourceMap: { asObject: true },
    });

    return { code: result.code, map: result.map };
  },
});

export default [
  // ESM: retain module boundaries for consumer tree-shaking and keep dependencies external.
  {
    input: inputPath,
    output: {
      dir: outputDirectory("esm"),
      format: "esm",
      preserveModules: true,
      preserveModulesRoot: "src",
      entryFileNames: (chunk) => (chunk.isEntry ? "bundle.js" : "[name].js"),
    },
    plugins: [minifyGrammar(), ...plugins(), ...reports("esm")],
    external: [/^pure-rand(\/.*)?$/],
  },
  {
    input: inputPath,
    output: {
      file: outputPath("umd", true),
      format: "umd",
      sourcemap: analyze,
      name: packageName,
      exports: "named",
    },
    plugins: [...plugins(true), ...reports("umd")],
  },
];
