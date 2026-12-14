/**
 * Public builders for creating rolls in code, without notation.
 *
 * For supported notation they can produce the same nodes as the parser, e.g.
 * `pool(4, 6, { modifiers: [keep("h", 3)] })` equals `parse("4d6kh3")`.
 *
 * Numbers are accepted anywhere an expression is expected, and `pool()` accepts a number of sides
 * (`standard`), an expression for computed sides, or a `DieNode` for any registered die
 * (`die("fib")`, `die("range", -2, 3)`).
 *
 * Builders validate direct inputs at runtime, e.g. `keep("h", 0)` and `compare(">=", NaN)` throw
 * `ValidationError`. Supplied nodes are checked by discriminator, not recursively validated or
 * copied. Quantity, die arguments, function arity and registry availability are checked when
 * evaluated where applicable; constructing a node does not guarantee it can be rolled or parsed.
 */
import { ValidationError } from "../errors/ValidationError.js";
import {
  createBinary,
  createComparePoint,
  createComparison,
  createConditional,
  createComputedDrop,
  createComputedKeep,
  createCriticalFailure,
  createCriticalSuccess,
  createDescription,
  createDie,
  createDrop,
  createExplode,
  createExplodeMatchingBatch,
  createFunction,
  createGroup,
  createKeep,
  createMap,
  createMax,
  createMin,
  createNumber,
  createParen,
  createPool,
  createReference,
  createReRoll,
  createSort,
  createTarget,
  createUnary,
  createUnique,
} from "./factory.js";
import {
  BINARY_OPERATORS,
  COMPARE_OPERATORS,
  MATH_FUNCTION_NAMES,
} from "./nodes.js";
import type {
  BinaryNode,
  BinaryOperator,
  ConditionalNode,
  ComparisonNode,
  ComparePoint,
  CompareOperator,
  CriticalFailureNode,
  CriticalSuccessNode,
  ComputedDropNode,
  ComputedKeepNode,
  DescriptionNode,
  DieNode,
  DropNode,
  ExplodeMatchingBatchNode,
  ExplodeNode,
  ExpressionNode,
  FunctionNode,
  GroupNode,
  KeepNode,
  MapNode,
  MatchSize,
  MathFunctionName,
  MaxNode,
  MinNode,
  ModifierNode,
  NumberNode,
  ParenNode,
  PoolEnd,
  PoolNode,
  ReRollNode,
  ReferenceNamespace,
  ReferenceNode,
  SortDirection,
  SortNode,
  TargetNode,
  TargetRule,
  UnaryNode,
  UniqueNode,
} from "./nodes.js";
import { isPositiveSafeInteger } from "./validation.js";

/** A number or an expression node. */
export type ExpressionInput = number | ExpressionNode;

/**
 * The die of a pool: a number of sides or an expression (a `standard` die, e.g. `6` or
 * `paren(binary("+", 2, 3))`), or a `DieNode` from `die()`.
 */
export type DieInput = ExpressionInput | DieNode;

/** Options shared by pools and groups. */
export interface ModifiableOptions {
  /** Repeated names use the last node at the first position; keep and drop are keyed by end. */
  modifiers?: readonly ModifierNode[];
  /** Text is trimmed and must be nonempty; a string is stored as an `inline` description. */
  description?: string | DescriptionNode;
}

/* ------------------------------------------------------------------------------------------------
 * Expressions
 * --------------------------------------------------------------------------------------------- */

/** A literal number. */
export function num(value: number): NumberNode {
  return createNumber(finite(value, "A number"));
}

/**
 * A reference to a die factory, e.g. `die("percentile")` for `d%`, or `die("range", -2, 3)`.
 * Register custom names in the die registry used by the evaluator before rolling. Registration is
 * not checked here; valid literal `range` and `face` dice use brace notation, while custom names
 * and unsupported arguments have display-only notation.
 */
export function die(name: string, ...args: ExpressionInput[]): DieNode {
  if (typeof name !== "string" || name === "") {
    throw new ValidationError("A die needs a name");
  }

  return createDie(name, args.map(expression));
}

/** A pool of dice, e.g. `pool(4, 6)` for `4d6`, or `pool(2, die("fib"))`. */
export function pool(
  qty: ExpressionInput,
  die: DieInput,
  options: ModifiableOptions = {},
): PoolNode {
  const dieNode = isNode(die, "die")
    ? die
    : createDie("standard", [expression(die)]);

  return createPool(
    expression(qty),
    dieNode,
    modifierList(options.modifiers),
    description(options.description),
  );
}

/** A roll group, e.g. `group([pool(4, 6), pool(2, 8)])` for `{4d6, 2d8}`. */
export function group(
  expressions: readonly ExpressionInput[],
  options: ModifiableOptions = {},
): GroupNode {
  if (!Array.isArray(expressions) || expressions.length === 0) {
    throw new ValidationError("A group needs at least one expression");
  }

  return createGroup(
    expressions.map(expression),
    modifierList(options.modifiers),
    description(options.description),
  );
}

/** A binary operation, e.g. `binary("+", pool(2, 6), 3)` for `2d6+3`. */
export function binary(
  op: BinaryOperator,
  left: ExpressionInput,
  right: ExpressionInput,
): BinaryNode {
  return createBinary(
    oneOf(op, BINARY_OPERATORS, "binary operator"),
    expression(left),
    expression(right),
  );
}

/** A numeric comparison, e.g. `comparison(">=", pool(2, 6), 8)`. */
export function comparison(
  op: CompareOperator,
  left: ExpressionInput,
  right: ExpressionInput,
): ComparisonNode {
  return createComparison(
    oneOf(op, COMPARE_OPERATORS, "comparison operator"),
    expression(left),
    expression(right),
  );
}

/** A unary minus. */
export function negate(operand: ExpressionInput): UnaryNode {
  return createUnary(expression(operand));
}

/** A parenthesised expression. */
export function paren(expressionInput: ExpressionInput): ParenNode {
  return createParen(expression(expressionInput));
}

/** A maths function call, e.g. `fn("floor", binary("/", pool(2, 6), 2))`. Arity is checked at evaluation. */
export function fn(
  name: MathFunctionName,
  ...args: ExpressionInput[]
): FunctionNode {
  return createFunction(
    oneOf(name, MATH_FUNCTION_NAMES, "maths function"),
    args.map(expression),
  );
}

/** A conditional expression, using `null` for the shorthand's omitted true branch. */
export function conditional(
  condition: ExpressionInput,
  trueBranch: ExpressionInput | null,
  falseBranch: ExpressionInput,
): ConditionalNode {
  return createConditional(
    expression(condition),
    trueBranch === null ? null : expression(trueBranch),
    expression(falseBranch),
  );
}

/** A convenience builder for the system binding `condition`. */
export function conditionReference(): ReferenceNode {
  return reference("system", "condition");
}

/** A caller-data or system reference, e.g. `reference("data", "character", "level")`. */
export function reference(
  namespace: ReferenceNamespace,
  ...path: string[]
): ReferenceNode {
  const validNamespace = oneOf(
    namespace,
    ["system", "data"] as const,
    "reference namespace",
  );

  if (
    path.length === 0 ||
    !path.every((segment) => /^[A-Za-z_][A-Za-z0-9_]*$/.test(segment))
  ) {
    throw new ValidationError(
      "A reference must contain one or more valid identifier segments",
    );
  }

  return createReference(validNamespace, path);
}

/* ------------------------------------------------------------------------------------------------
 * Compare points
 * --------------------------------------------------------------------------------------------- */

/** A compare point, e.g. `compare(">=", 8)`. */
export function compare(
  operator: CompareOperator,
  value: number,
): ComparePoint {
  return createComparePoint(
    oneOf(operator, COMPARE_OPERATORS, "compare operator"),
    finite(value, "A compare point value"),
  );
}

/* ------------------------------------------------------------------------------------------------
 * Modifiers
 * --------------------------------------------------------------------------------------------- */

/**
 * Explodes rolls meeting the compare point, which defaults to the die's maximum.
 * Use `matchSize` to require complete equal-valued sets within each generation.
 * A positive safe-integer `limit` bounds additional generations per initial die, or
 * across the pool with matching, and is capped by the context's `maxIterations`.
 * The positive safe-integer `amount` defaults to one child per triggering die.
 */
export function explode(
  options: {
    compound?: boolean;
    penetrate?: boolean;
    comparePoint?: ComparePoint;
    limit?: number;
    amount?: number;
    matchSize?: MatchSize;
  } = {},
): ExplodeNode {
  return createExplode(
    options.compound ?? false,
    options.penetrate ?? false,
    optionalComparePoint(options.comparePoint),
    options.limit,
    options.amount,
    options.matchSize,
  );
}

/** Explodes complete pool batches whose dice all match; an optional failure comparison stops `!m`. */
export function explodeMatchingBatch(
  options: {
    comparePoint?: ComparePoint;
    failureComparePoint?: ComparePoint;
    limit?: number;
  } = {},
): ExplodeMatchingBatchNode {
  return createExplodeMatchingBatch(
    optionalComparePoint(options.comparePoint),
    options.limit,
    optionalComparePoint(options.failureComparePoint),
  );
}

/**
 * Builds a target block beginning with a success rule. Later rules claim items first.
 * Amounts are positive safe integers per claimed item and default to 1. For example, a rule with
 * `amount: 2, matchSize: 2` scores two per item in a complete pair of included items.
 * In `5d10>=6=10:2#=10:3#3`, the last rule claims complete triples first.
 * If all five dice roll 10, the two remaining dice form one set under the bare `#` rule.
 */
export function target(rules: readonly TargetRule[]): TargetNode;
/** Count successes and optional failures using unweighted compare points. */
export function target(
  success: ComparePoint,
  failure?: ComparePoint,
): TargetNode;
export function target(
  success: ComparePoint | readonly TargetRule[],
  failure?: ComparePoint,
): TargetNode {
  if (!Array.isArray(success)) {
    return createTarget(
      comparePoint(success as ComparePoint),
      optionalComparePoint(failure),
    );
  }

  if (failure !== undefined || success.length === 0) {
    throw new ValidationError(
      "A target needs a success rule and no second argument",
    );
  }

  const rules = success.map((rule: TargetRule, index: number): TargetRule => {
    if (
      (index === 0 && rule?.kind !== "success") ||
      (rule?.kind !== "success" && rule?.kind !== "failure")
    ) {
      throw new ValidationError(
        "A target block must start with a success and contain only success or failure rules",
      );
    }

    if (
      rule.amount !== undefined &&
      !isPositiveSafeInteger(rule.amount)
    ) {
      throw new ValidationError(
        "A target amount must be a positive safe integer",
      );
    }

    return {
      kind: rule.kind,
      comparePoint: comparePoint(rule.comparePoint),
      ...(rule.amount !== undefined && { amount: rule.amount }),
      ...(rule.matchSize !== undefined && { matchSize: rule.matchSize }),
    };
  });

  return createTarget(rules);
}

/** Drop `qty` highest (`h`) or lowest (`l`) items; quantity defaults to 1. */
export function drop(end: PoolEnd, qty?: number): DropNode;
export function drop(end: PoolEnd, qty: ExpressionNode): ComputedDropNode;
export function drop(
  end: PoolEnd,
  qty: number | ExpressionNode = 1,
): DropNode | ComputedDropNode {
  const validEnd = poolEnd(end);

  return typeof qty === "number"
    ? createDrop(validEnd, positiveInteger(qty))
    : createComputedDrop(validEnd, expression(qty));
}

/** Keep `qty` highest (`h`) or lowest (`l`) items; quantity defaults to 1. */
export function keep(end: PoolEnd, qty?: number): KeepNode;
export function keep(end: PoolEnd, qty: ExpressionNode): ComputedKeepNode;
export function keep(
  end: PoolEnd,
  qty: number | ExpressionNode = 1,
): KeepNode | ComputedKeepNode {
  const validEnd = poolEnd(end);

  return typeof qty === "number"
    ? createKeep(validEnd, positiveInteger(qty))
    : createComputedKeep(validEnd, expression(qty));
}

/** Map each die or group member through an expression. */
export function map(expressionInput: ExpressionInput): MapNode {
  return createMap(expression(expressionInput));
}

/**
 * Re-roll matching dice. `once` is the `ro` alias; numeric `limit: 1` has the same budget but
 * retains `r1` notation. Limits count generations per die unless matching is enabled.
 * `amount` is the positive safe-integer number of replacement dice generated per match and defaults
 * to 1. Set `matchSize` to a number for complete sets or `"any"` for all repeats of
 * each eligible value. The compare point defaults to the die minimum. With matching,
 * limits count shared replacement generations up to the context cap. Only new dice
 * can match again, so duplicates can remain. Each child inherits its parent's matching memberships.
 */
export function reRoll(
  options: {
    once?: boolean;
    comparePoint?: ComparePoint;
    limit?: number;
    amount?: number;
    matchSize?: MatchSize;
  } = {},
): ReRollNode {
  return createReRoll(
    options.once ?? false,
    optionalComparePoint(options.comparePoint),
    options.limit,
    options.amount,
    options.matchSize,
  );
}

/**
 * Re-roll duplicate dice. `once` is the `uo` alias; numeric `limit: 1` has the same budget but
 * retains `u1` notation. Limits count additional rolls per die and cannot exceed the context cap.
 */
export function unique(
  options: {
    once?: boolean;
    comparePoint?: ComparePoint;
    limit?: number;
  } = {},
): UniqueNode {
  return createUnique(
    options.once ?? false,
    optionalComparePoint(options.comparePoint),
    options.limit,
  );
}

/**
 * Builds a critical success modifier with a compare point that defaults to the die's maximum.
 * An optional `matchSize` restricts the flag to equal-valued included dice in
 * complete sets, with `"any"` (bare `#`) grouping all occurrences when at least two match.
 */
export function criticalSuccess(
  comparePoint?: ComparePoint,
  matchSize?: MatchSize,
): CriticalSuccessNode {
  return createCriticalSuccess(optionalComparePoint(comparePoint), matchSize);
}

/**
 * Builds a critical failure modifier with a compare point that defaults to the die's minimum.
 * An optional `matchSize` restricts the flag to equal-valued included dice in
 * complete sets, with `"any"` (bare `#`) grouping all occurrences when at least two match.
 */
export function criticalFailure(
  comparePoint?: ComparePoint,
  matchSize?: MatchSize,
): CriticalFailureNode {
  return createCriticalFailure(optionalComparePoint(comparePoint), matchSize);
}

/** Sort ascending (`a`, the default) or descending (`d`). */
export function sort(direction: SortDirection = "a"): SortNode {
  return createSort(oneOf(direction, ["a", "d"] as const, "sort direction"));
}

/** Cap die values at `value` with the built-in handler. */
export function max(value: number): MaxNode {
  return createMax(finite(value, "A max value"));
}

/** Raise die values to at least `value` with the built-in handler. */
export function min(value: number): MinNode {
  return createMin(finite(value, "A min value"));
}

/* ------------------------------------------------------------------------------------------------
 * Validation
 * --------------------------------------------------------------------------------------------- */

const EXPRESSION_TYPES: ReadonlySet<string> = new Set<ExpressionNode["type"]>([
  "number",
  "pool",
  "group",
  "binary",
  "comparison",
  "unary",
  "paren",
  "function",
  "conditional",
  "reference",
]);

function isNode<T extends string>(
  value: unknown,
  type: T,
): value is { readonly type: T } {
  return (
    typeof value === "object" &&
    value !== null &&
    (value as { type?: unknown }).type === type
  );
}

function expression(input: ExpressionInput): ExpressionNode {
  if (typeof input === "number") {
    return num(input);
  }

  const type: unknown =
    typeof input === "object" && input !== null ? input.type : undefined;

  if (typeof type !== "string" || !EXPRESSION_TYPES.has(type)) {
    throw new ValidationError(
      `Expected a number or an expression node, got: ${JSON.stringify(input) ?? typeof input}`,
    );
  }

  return input;
}

function finite(value: number, label: string): number {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    throw new ValidationError(`${label} must be finite: ${String(value)}`);
  }

  return value;
}

function positiveInteger(value: number): number {
  if (!Number.isSafeInteger(value) || value < 1) {
    throw new ValidationError(
      `A modifier quantity must be a positive integer: ${String(value)}`,
    );
  }

  return value;
}

function oneOf<T extends string>(
  value: T,
  allowed: readonly T[],
  label: string,
): T {
  if (!allowed.includes(value)) {
    throw new ValidationError(`Unknown ${label}: ${String(value)}`);
  }

  return value;
}

function poolEnd(end: PoolEnd): PoolEnd {
  return oneOf(end, ["h", "l"] as const, "pool end");
}

function comparePoint(point: ComparePoint): ComparePoint {
  if (typeof point !== "object" || point === null) {
    throw new ValidationError(`Expected a compare point: ${String(point)}`);
  }

  return compare(point.operator, point.value);
}

function optionalComparePoint(
  point: ComparePoint | undefined,
): ComparePoint | undefined {
  return point === undefined ? undefined : comparePoint(point);
}

function modifierList(
  modifiers: readonly ModifierNode[] = [],
): readonly ModifierNode[] {
  const input: unknown = modifiers;

  if (
    !Array.isArray(input) ||
    !input.every((modifier: unknown) => isNode(modifier, "modifier"))
  ) {
    throw new ValidationError("Modifiers must be a list of modifier nodes");
  }

  return modifiers;
}

function description(
  input: string | DescriptionNode | undefined,
): DescriptionNode | undefined {
  if (input === undefined) {
    return undefined;
  }

  const text = typeof input === "string" ? input : input?.text;
  const style = typeof input === "string" ? "inline" : input?.style;

  if (typeof text !== "string" || text.trim() === "") {
    throw new ValidationError("Description text cannot be empty");
  }

  return createDescription(
    text.trim(),
    oneOf(style, ["inline", "block"] as const, "description style"),
  );
}
