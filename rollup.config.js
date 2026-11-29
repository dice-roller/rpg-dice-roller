import commonjs from "@rollup/plugin-commonjs";
import license from "rollup-plugin-license";
import { nodeResolve } from "@rollup/plugin-node-resolve";
import terser from "@rollup/plugin-terser";
import typescript from "@rollup/plugin-typescript";

const inputPath = "src/index.ts";
const outputPath = (format, minify = false) =>
  `dist/${format}/bundle${minify ? ".min" : ""}.js`;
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

export default [
  // ESM: runtime dependencies stay external, so consumers' bundlers can dedupe and tree-shake them
  {
    input: inputPath,
    output: {
      file: outputPath("esm"),
      format: "esm",
    },
    plugins: plugins(),
    external: [/^pure-rand(\/.*)?$/],
  },
  {
    input: inputPath,
    output: {
      file: outputPath("umd", true),
      format: "umd",
      name: packageName,
      exports: "named",
    },
    plugins: plugins(true),
  },
];
