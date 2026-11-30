import commonjs from "@rollup/plugin-commonjs";
import license from "rollup-plugin-license";
import { nodeResolve } from "@rollup/plugin-node-resolve";
import terser from "@rollup/plugin-terser";
import typescript from "@rollup/plugin-typescript";
import { visualizer } from "rollup-plugin-visualizer";

const analyze = process.env.ANALYZE === "true";
const reportDir = "bundle-analysis";
const inputPath = "src/index.ts";
const outputPath = (format, minify = false) =>
  `${analyze ? reportDir : "dist"}/${format}/bundle${minify ? ".min" : ""}.js`;
const packageName = "rpgDiceRoller";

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
    sourceMap: analyze && minify,
  }),
  // resolve third party library imports
  nodeResolve(),
  // handle commonJS modules
  commonjs(),
  // minify the bundle
  minify ? terser({ keep_classnames: true }) : null,
  license({
    banner: {
      content: {
        file: "./banner.txt",
      },
    },
  }),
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

export default [
  // ESM: runtime dependencies stay external, so consumers' bundlers can dedupe and tree-shake them
  {
    input: inputPath,
    output: {
      file: outputPath("esm"),
      format: "esm",
    },
    plugins: [...plugins(), ...reports("esm")],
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
