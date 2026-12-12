/**
 * Node creators used by the grammar.
 *
 * Plain-data constructors that omit missing optional properties so nodes stay JSON round-trippable.
 * Modifier limits are validated here because factories are also used directly by the grammar.
 */
import {
  normalizeModifierAmount,
  normalizeModifierLimit,
  validateMatchSize,
} from "./validation.js";
import type {
  BinaryNode,
  BinaryOperator,
  ComparisonNode,
  ComputedDropNode,
  ComputedKeepNode,
  ConditionalNode,
  ComparePoint,
  CompareOperator,
  CriticalFailureNode,
  CriticalSuccessNode,
  DescriptionNode,
  DescriptionStyle,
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

/* ------------------------------------------------------------------------------------------------
 * Expressions
 * --------------------------------------------------------------------------------------------- */

export function createNumber(value: number): NumberNode {
  return { type: "number", value };
}

export function createPool(
  qty: ExpressionNode,
  die: DieNode,
  modifiers: readonly ModifierNode[] = [],
  description?: DescriptionNode,
): PoolNode {
  return {
    type: "pool",
    qty,
    die,
    modifiers: createModifiers(modifiers),
    ...(description && { description }),
  };
}

export function createDie(
  name: string,
  args: readonly ExpressionNode[] = [],
): DieNode {
  return { type: "die", name, args };
}

export function createGroup(
  expressions: readonly ExpressionNode[],
  modifiers: readonly ModifierNode[] = [],
  description?: DescriptionNode,
): GroupNode {
  return {
    type: "group",
    expressions,
    modifiers: createModifiers(modifiers),
    ...(description && { description }),
  };
}

export function createBinary(
  op: BinaryOperator,
  left: ExpressionNode,
  right: ExpressionNode,
): BinaryNode {
  return { type: "binary", op, left, right };
}

export function createComparison(
  op: CompareOperator,
  left: ExpressionNode,
  right: ExpressionNode,
): ComparisonNode {
  return { type: "comparison", op, left, right };
}

/**
 * Folds `head (op operand)*` into left-associative binary nodes: `a - b - c` -> `(a - b) - c`.
 */
export function createLeftAssociative(
  head: ExpressionNode,
  tail: readonly (readonly [BinaryOperator, ExpressionNode])[],
): ExpressionNode {
  return tail.reduce<ExpressionNode>(
    (left, [op, right]) => createBinary(op, left, right),
    head,
  );
}

export function createUnary(operand: ExpressionNode): UnaryNode {
  return { type: "unary", op: "-", operand };
}

export function createParen(expression: ExpressionNode): ParenNode {
  return { type: "paren", expression };
}

export function createFunction(
  name: MathFunctionName,
  args: readonly ExpressionNode[],
): FunctionNode {
  return { type: "function", name, args };
}

export function createConditional(
  condition: ExpressionNode,
  trueBranch: ExpressionNode | null,
  falseBranch: ExpressionNode,
): ConditionalNode {
  return { type: "conditional", condition, trueBranch, falseBranch };
}

export function createReference(
  namespace: ReferenceNamespace,
  path: readonly string[],
): ReferenceNode {
  return { type: "reference", namespace, path };
}

/* ------------------------------------------------------------------------------------------------
 * Compare points and descriptions
 * --------------------------------------------------------------------------------------------- */

export function createComparePoint(
  operator: CompareOperator,
  value: number,
): ComparePoint {
  return { operator, value };
}

export function createDescription(
  text: string,
  style: DescriptionStyle,
): DescriptionNode {
  return { text, style };
}

/* ------------------------------------------------------------------------------------------------
 * Modifiers
 * --------------------------------------------------------------------------------------------- */

/**
 * De-duplicates modifiers, as in v5: a repeated modifier replaces the earlier one (last wins), but
 * keeps the earlier one's position.
 *
 * Keep and drop are de-duplicated per end, so `4d10dh1dl2` keeps both (as v5's `drop-h` /
 * `drop-l`), while `4d10dl1dl2` only keeps `dl2`.
 */
export function createModifiers(
  modifiers: readonly ModifierNode[],
): ModifierNode[] {
  const byKey = new Map<string, ModifierNode>();

  for (const modifier of modifiers) {
    byKey.set(modifierKey(modifier), modifier);
  }

  return [...byKey.values()];
}

function modifierKey(modifier: ModifierNode): string {
  if (modifier.name === "keep" || modifier.name === "drop") {
    return `${modifier.name}-${modifier.end}`;
  }

  return modifier.name;
}

export function createExplode(
  compound: boolean,
  penetrate: boolean,
  comparePoint?: ComparePoint,
  limit?: number,
  amount?: number,
  matchSize?: MatchSize,
): ExplodeNode {
  const normalizedLimit = normalizeModifierLimit(limit);
  const normalizedAmount = normalizeModifierAmount(amount);
  if (matchSize !== undefined) {
    validateMatchSize(matchSize);
  }

  return {
    type: "modifier",
    name: "explode",
    compound,
    penetrate,
    ...(comparePoint && { comparePoint }),
    ...(normalizedLimit !== undefined && { limit: normalizedLimit }),
    ...(normalizedAmount !== undefined && { amount: normalizedAmount }),
    ...(matchSize !== undefined && { matchSize }),
  };
}

export function createExplodeMatchingBatch(
  comparePoint?: ComparePoint,
  limit?: number,
  failureComparePoint?: ComparePoint,
): ExplodeMatchingBatchNode {
  const normalizedLimit = normalizeModifierLimit(limit);

  return {
    type: "modifier",
    name: "explode-matching-batch",
    ...(comparePoint && { comparePoint }),
    ...(failureComparePoint && { failureComparePoint }),
    ...(normalizedLimit !== undefined && { limit: normalizedLimit }),
  };
}

export function createTarget(rules: readonly TargetRule[]): TargetNode;
export function createTarget(
  success: ComparePoint,
  failure?: ComparePoint,
): TargetNode;
export function createTarget(
  input: ComparePoint | readonly TargetRule[],
  failure?: ComparePoint,
): TargetNode {
  const rules: readonly TargetRule[] = Array.isArray(input)
    ? input
    : [
        { kind: "success", comparePoint: input as ComparePoint },
        ...(failure
          ? [{ kind: "failure" as const, comparePoint: failure }]
          : []),
      ];
  for (const { matchSize } of rules) {
    if (matchSize !== undefined) {
      validateMatchSize(matchSize);
    }
  }

  return {
    type: "modifier",
    name: "target",
    rules,
  };
}

export function createDrop(end: PoolEnd, qty: number): DropNode;
export function createDrop(end: PoolEnd, qty: ExpressionNode): ComputedDropNode;
export function createDrop(
  end: PoolEnd,
  qty: number | ExpressionNode,
): DropNode | ComputedDropNode {
  return typeof qty === "number"
    ? { type: "modifier", name: "drop", end, qty }
    : createComputedDrop(end, qty);
}

export function createComputedDrop(
  end: PoolEnd,
  qty: ExpressionNode,
): ComputedDropNode {
  return { type: "modifier", name: "drop", end, qty };
}

export function createKeep(end: PoolEnd, qty: number): KeepNode;
export function createKeep(end: PoolEnd, qty: ExpressionNode): ComputedKeepNode;
export function createKeep(
  end: PoolEnd,
  qty: number | ExpressionNode,
): KeepNode | ComputedKeepNode {
  return typeof qty === "number"
    ? { type: "modifier", name: "keep", end, qty }
    : createComputedKeep(end, qty);
}

export function createComputedKeep(
  end: PoolEnd,
  qty: ExpressionNode,
): ComputedKeepNode {
  return { type: "modifier", name: "keep", end, qty };
}

export function createReRoll(
  once: boolean,
  comparePoint?: ComparePoint,
  limit?: number,
  amount?: number,
  matchSize?: MatchSize,
): ReRollNode {
  const normalizedLimit = normalizeModifierLimit(limit, once);
  const normalizedAmount = normalizeModifierAmount(amount);

  if (matchSize !== undefined) {
    validateMatchSize(matchSize);
  }

  return {
    type: "modifier",
    name: "re-roll",
    once,
    ...(comparePoint && { comparePoint }),
    ...(normalizedLimit !== undefined && { limit: normalizedLimit }),
    ...(normalizedAmount !== undefined && { amount: normalizedAmount }),
    ...(matchSize !== undefined && { matchSize }),
  };
}

export function createUnique(
  once: boolean,
  comparePoint?: ComparePoint,
  limit?: number,
): UniqueNode {
  const normalizedLimit = normalizeModifierLimit(limit, once);

  return {
    type: "modifier",
    name: "unique",
    once,
    ...(comparePoint && { comparePoint }),
    ...(normalizedLimit !== undefined && { limit: normalizedLimit }),
  };
}

export function createCriticalSuccess(
  comparePoint?: ComparePoint,
  matchSize?: MatchSize,
): CriticalSuccessNode {
  if (matchSize !== undefined) {
    validateMatchSize(matchSize);
  }

  return {
    type: "modifier",
    name: "critical-success",
    ...(comparePoint && { comparePoint }),
    ...(matchSize !== undefined && { matchSize }),
  };
}

export function createCriticalFailure(
  comparePoint?: ComparePoint,
  matchSize?: MatchSize,
): CriticalFailureNode {
  if (matchSize !== undefined) {
    validateMatchSize(matchSize);
  }

  return {
    type: "modifier",
    name: "critical-failure",
    ...(comparePoint && { comparePoint }),
    ...(matchSize !== undefined && { matchSize }),
  };
}

export function createSort(direction: SortDirection): SortNode {
  return { type: "modifier", name: "sort", direction };
}

export function createMax(value: number): MaxNode {
  return { type: "modifier", name: "max", value };
}

export function createMin(value: number): MinNode {
  return { type: "modifier", name: "min", value };
}

export function createMap(expression: ExpressionNode): MapNode {
  return { type: "modifier", name: "map", expression };
}
