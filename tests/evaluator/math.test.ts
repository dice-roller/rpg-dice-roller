import { EvaluationError } from "../../src/errors/EvaluationError.js";
import { functions, negate, operators } from "../../src/evaluator/math.js";

describe("math", () => {
  test.each([
    ["+", 2, 3, 5],
    ["-", 2, 3, -1],
    ["*", 2, 3, 6],
    ["/", 3, 2, 1.5],
    ["%", 5, -3, -1],
    ["%", -5, 3, 1],
    ["%", -5, -3, -2],
    ["%", 5, 3, 2],
    ["%", -6, 3, 0],
    ["%", 6, -3, 0],
    ["%", 5.5, -3, -0.5],
    ["%", -5.5, 3, 0.5],
    ["^", 2, 3, 8],
    ["^", -8, 2, 64],
    ["^", -2, Infinity, Infinity],
    ["^", -0.5, -Infinity, Infinity],
    ["%", 1e308, 1e-308, 1e308 % 1e-308],
    ["/", 1, 0, Infinity],
  ] as const)("operator %s with %p and %p = %p", (op, a, b, expected) => {
    expect(operators[op](a, b)).toBeCloseTo(expected);
  });

  test("negate", () => {
    expect(negate(2)).toBe(-2);
  });

  test.each([
    ["abs", [-2], 2],
    ["ceil", [(0.1 + 0.2) * 10], 4],
    ["cos", [0], 1],
    ["exp", [0], 1],
    ["floor", [-2.5], -3],
    ["log", [Math.E], 1],
    ["round", [-2.5], -2],
    ["floor", [2.9999999999999996], 2],
    ["trunc", [2.9999999999999996], 2],
    ["round", [2.4999999999999996], 2],
    ["round", [2.5], 3],
    ["sign", [-4], -1],
    ["sin", [0], 0],
    ["sqrt", [9], 3],
    ["tan", [0], 0],
    ["pow", [2, 10], 1024],
    ["max", [1, 5, 3], 5],
    ["min", [4, 2, 6], 2],
  ] as const)("%s(%p) = %d", (name, args, expected) => {
    expect(functions[name](...args)).toBeCloseTo(expected);
  });

  test("min and max compare without a tolerance", () => {
    expect(functions.min(1.0000000000001, 1)).toBe(1);
    expect(functions.max(1, 1.0000000000001)).toBe(1.0000000000001);
  });

  test("native rounding preserves signed zero", () => {
    expect(functions.round(-0.5)).toBe(-0);
    expect(functions.trunc(-0.5)).toBe(-0);
  });

  test.each([
    ["sqrt(-4)", () => functions.sqrt(-4)],
    ["log(-1)", () => functions.log(-1)],
    ["0/0", () => operators["/"](0, 0)],
    ["5%0", () => operators["%"](5, 0)],
    ["5%Infinity", () => operators["%"](5, Infinity)],
    ["Infinity%5", () => operators["%"](Infinity, 5)],
    ["pow(-8, 1/3)", () => functions.pow(-8, 1 / 3)],
    ["(-8)^(1/3)", () => operators["^"](-8, 1 / 3)],
  ])("%s has no real result", (_, calculate) => {
    expect(calculate).toThrow(EvaluationError);
  });
});
