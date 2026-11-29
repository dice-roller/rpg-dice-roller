/**
 * The maths used by the evaluator, operating on native JavaScript numbers.
 *
 * Operator precedence is handled by the grammar. Non-real results (NaN) throw an
 * EvaluationError, while positive and negative Infinity are valid results.
 */
import type { BinaryOperator, MathFunctionName } from "../ast/nodes.js";
import { EvaluationError } from "../errors/EvaluationError.js";

/** A maths function on plain numbers. */
export type NumberFn = (...args: number[]) => number;

/** Wraps a maths function, rejecting results that are not real numbers. */
function real(name: string, fn: NumberFn): NumberFn {
  return (...args) => {
    const value = fn(...args);

    if (Number.isNaN(value)) {
      const expression = `${name}(${args.join(", ")})`;
      throw new EvaluationError(`${expression} has no real result`);
    }

    return value;
  };
}

/**
 * Floored modulo: unlike JavaScript's remainder, a non-zero result has the
 * sign of the divisor. Zero and non-finite divisors are invalid.
 */
function mod(x: number, y: number): number {
  if (!Number.isFinite(x) || !Number.isFinite(y) || y === 0) {
    return NaN;
  }

  const remainder = x % y;

  if (remainder === 0) {
    return 0;
  }

  if (Math.sign(remainder) !== Math.sign(y)) {
    return remainder + y;
  }

  return remainder;
}

/** The binary operators. */
export const operators: Readonly<
  Record<BinaryOperator, (a: number, b: number) => number>
> = Object.freeze({
  "+": real("add", (a, b) => a + b),
  "-": real("subtract", (a, b) => a - b),
  "*": real("multiply", (a, b) => a * b),
  "/": real("divide", (a, b) => a / b),
  "%": real("mod", mod),
  "^": real("pow", Math.pow),
});

/** Unary minus. */
export const negate: (x: number) => number = real("unaryMinus", (x) => -x);

/** The maths functions. */
export const functions: Readonly<Record<MathFunctionName, NumberFn>> =
  Object.freeze({
    abs: real("abs", Math.abs),
    ceil: real("ceil", Math.ceil),
    cos: real("cos", Math.cos),
    exp: real("exp", Math.exp),
    floor: real("floor", Math.floor),
    log: real("log", Math.log),
    round: real("round", Math.round),
    sign: real("sign", Math.sign),
    sin: real("sin", Math.sin),
    sqrt: real("sqrt", Math.sqrt),
    tan: real("tan", Math.tan),
    pow: real("pow", Math.pow),
    max: real("max", Math.max),
    min: real("min", Math.min),
    trunc: real("fix", Math.trunc),
  });
