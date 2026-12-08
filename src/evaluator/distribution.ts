import type {
  ExpressionNode,
  ModifierNode,
  PoolEnd,
  TargetNode,
} from "../ast/nodes.js";
import type { PoolResult } from "../results/types.js";

const MAX_DISTRIBUTION_VALUES = 10_000;
const MAX_ORDER_STATISTIC_WORK = 250_000;

export interface WeightedValue {
  readonly value: number;
  readonly weight: number;
}

export interface DieDistribution {
  readonly values: readonly WeightedValue[];
  readonly totalWeight: number;
}

export interface PoolModifierModel {
  readonly minimum?: number;
  readonly maximum?: number;
  readonly target?: TargetNode;
}

export interface PoolKeepDropModel {
  readonly quantity: number;
  readonly retainedCount: number;
  readonly retainedEnd: PoolEnd;
}

export interface RetainedSumStatistics {
  readonly min: number;
  readonly max: number;
  readonly average: number;
}

/** Returns the default built-in die distribution when its source arguments are deterministic. */
export function dieDistribution(
  result: PoolResult,
): DieDistribution | undefined {
  if (result.dieArgs.length !== result.node.die.args.length) {
    return undefined;
  }

  const args = result.dieArgs.map((argument, index) =>
    isDeterministicNode(result.node.die.args[index]) &&
    Number.isFinite(argument.value)
      ? argument.value
      : undefined,
  );

  if (args.some((value) => value === undefined)) {
    return undefined;
  }

  const values = args as number[];
  let faces: number[];

  switch (result.node.die.name) {
    case "standard": {
      const sides = values[0];

      if (
        values.length !== 1 ||
        !Number.isSafeInteger(sides) ||
        sides <= 0 ||
        sides > MAX_DISTRIBUTION_VALUES
      ) {
        return undefined;
      }

      faces = Array.from({ length: sides }, (_, index) => index + 1);
      break;
    }
    case "percentile":
      if (values.length !== 0) {
        return undefined;
      }

      faces = Array.from({ length: 100 }, (_, index) => index + 1);
      break;
    case "fudge": {
      const nonBlanks = values[0] ?? 2;

      if (values.length > 1 || (nonBlanks !== 1 && nonBlanks !== 2)) {
        return undefined;
      }

      faces = nonBlanks === 1 ? [-1, 0, 0, 0, 0, 1] : [-1, 0, 1];
      break;
    }
    case "range": {
      const min = values[0];
      const max = values[1];
      const length = max - min + 1;

      if (
        values.length !== 2 ||
        !Number.isSafeInteger(min) ||
        !Number.isSafeInteger(max) ||
        min > max ||
        length > MAX_DISTRIBUTION_VALUES
      ) {
        return undefined;
      }

      faces = Array.from({ length }, (_, index) => min + index);
      break;
    }
    case "face":
      if (values.length === 0 || values.length > MAX_DISTRIBUTION_VALUES) {
        return undefined;
      }

      faces = values;
      break;
    default:
      return undefined;
  }

  return distributionFromValues(faces);
}

/** Recognizes one deterministic keep or drop modifier on a standalone pool. */
export function poolKeepDropModel(
  result: PoolResult,
): PoolKeepDropModel | undefined {
  if (
    result.node.modifiers.length !== 1 ||
    !isDeterministicNode(result.node.qty) ||
    !Number.isSafeInteger(result.qty.value) ||
    result.qty.value < 0
  ) {
    return undefined;
  }

  const modifier = result.node.modifiers[0];

  if (
    (modifier.name !== "keep" && modifier.name !== "drop") ||
    (modifier.end !== "h" && modifier.end !== "l")
  ) {
    return undefined;
  }

  let modifierQuantity: number;

  if (typeof modifier.qty === "number") {
    modifierQuantity = modifier.qty;
  } else {
    if (!isDeterministicNode(modifier.qty)) {
      return undefined;
    }

    const modifierIndex = result.node.modifiers.indexOf(modifier);
    const argument = result.modifierArguments?.find(
      ({ modifierIndex: index }) => index === modifierIndex,
    );

    if (argument === undefined) {
      return undefined;
    }

    modifierQuantity = argument.result.value;
  }

  if (!Number.isSafeInteger(modifierQuantity) || modifierQuantity < 0) {
    return undefined;
  }

  const quantity = result.qty.value;
  const retainedCount =
    modifier.name === "keep"
      ? Math.min(modifierQuantity, quantity)
      : Math.max(quantity - modifierQuantity, 0);

  return {
    quantity,
    retainedCount,
    retainedEnd:
      modifier.name === "keep"
        ? modifier.end
        : modifier.end === "h"
          ? "l"
          : "h",
  };
}

/** Calculates expected retained sums and their attainable extrema without enumerating rolls. */
export function retainedSumStatistics(
  distribution: DieDistribution,
  quantity: number,
  retainedCount: number,
  retainedEnd: PoolEnd,
): RetainedSumStatistics | undefined {
  if (
    !Number.isSafeInteger(quantity) ||
    quantity < 0 ||
    !Number.isSafeInteger(retainedCount) ||
    retainedCount < 0 ||
    retainedCount > quantity ||
    distribution.values.length === 0 ||
    distribution.totalWeight <= 0 ||
    !Number.isFinite(distribution.totalWeight) ||
    (distribution.values.length - 1) * quantity > MAX_ORDER_STATISTIC_WORK
  ) {
    return undefined;
  }

  if (retainedCount === 0) {
    return { min: 0, max: 0, average: 0 };
  }

  const lowest = distribution.values[0].value;
  const highest = distribution.values[distribution.values.length - 1].value;
  const min = retainedCount * lowest;
  const max = retainedCount * highest;
  let average: number;

  if (retainedEnd === "h") {
    average = retainedCount * lowest;
    let tailWeight = 0;

    for (let index = distribution.values.length - 1; index > 0; index--) {
      const current = distribution.values[index];
      const previous = distribution.values[index - 1];
      tailWeight += current.weight;
      const expectedCount = expectedCappedBinomial(
        quantity,
        retainedCount,
        tailWeight / distribution.totalWeight,
      );

      if (expectedCount === undefined) {
        return undefined;
      }

      average += (current.value - previous.value) * expectedCount;
    }
  } else {
    average = retainedCount * highest;
    let headWeight = 0;

    for (let index = 0; index < distribution.values.length - 1; index++) {
      const current = distribution.values[index];
      const next = distribution.values[index + 1];
      headWeight += current.weight;
      const expectedCount = expectedCappedBinomial(
        quantity,
        retainedCount,
        headWeight / distribution.totalWeight,
      );

      if (expectedCount === undefined) {
        return undefined;
      }

      average -= (next.value - current.value) * expectedCount;
    }
  }

  return Number.isFinite(min) &&
    Number.isFinite(max) &&
    Number.isFinite(average)
    ? { min, max, average }
    : undefined;
}

/** Recognizes only modifiers whose built-in behavior is straightforward to model. */
export function poolModifierModel(
  modifiers: readonly ModifierNode[],
): PoolModifierModel | undefined {
  const names = new Set<string>();
  let minimum: number | undefined;
  let maximum: number | undefined;
  let target: TargetNode | undefined;

  for (const modifier of modifiers) {
    if (names.has(modifier.name)) {
      return undefined;
    }

    names.add(modifier.name);

    switch (modifier.name) {
      case "min":
        if (!Number.isFinite(modifier.value)) {
          return undefined;
        }

        minimum = modifier.value;
        break;
      case "max":
        if (!Number.isFinite(modifier.value)) {
          return undefined;
        }

        maximum = modifier.value;
        break;
      case "target":
        // Matching targets depend on the joint outcomes of the pool.
        if (modifier.rules.some(({ matchSize }) => matchSize !== undefined)) {
          return undefined;
        }
        if (!modifier.rules.every(isValidTargetRule)) {
          return undefined;
        }

        target = modifier;
        break;
      case "critical-success":
      case "critical-failure":
      case "sort":
        break;
      default:
        return undefined;
    }
  }

  return { minimum, maximum, target };
}

/** Applies min, max and target scoring in built-in execution order. */
export function applyPoolModifierModel(
  distribution: DieDistribution,
  model: PoolModifierModel,
): DieDistribution | undefined {
  const values: WeightedValue[] = [];

  for (const { value, weight } of distribution.values) {
    let score = clampDieValue(value, model);

    if (model.target) {
      const targetScore = scoreForTarget(model.target, score);

      if (targetScore === undefined) {
        return undefined;
      }

      score = targetScore;
    }

    values.push({ value: score, weight });
  }

  return distributionFromWeightedValues(values);
}

export function clampDieValue(value: number, model: PoolModifierModel): number {
  let clamped = value;

  if (model.minimum !== undefined && clamped < model.minimum) {
    clamped = model.minimum;
  }

  if (model.maximum !== undefined && clamped > model.maximum) {
    clamped = model.maximum;
  }

  return clamped;
}

export function distributionAverage(
  distribution: DieDistribution,
): number | undefined {
  const scale = Math.max(
    ...distribution.values.map(({ value }) => Math.abs(value)),
  );

  if (scale === 0) {
    return 0;
  }

  const normalized = distribution.values.reduce(
    (sum, { value, weight }) =>
      sum + (value / scale) * (weight / distribution.totalWeight),
    0,
  );
  const average = normalized * scale;

  return Number.isFinite(average) ? average : undefined;
}

export function distributionRange(
  distribution: DieDistribution,
): { readonly min: number; readonly max: number } | undefined {
  if (distribution.values.length === 0) {
    return undefined;
  }

  let min = distribution.values[0].value;
  let max = min;

  for (const { value } of distribution.values.slice(1)) {
    min = Math.min(min, value);
    max = Math.max(max, value);
  }

  return Number.isFinite(min) && Number.isFinite(max)
    ? { min, max }
    : undefined;
}

function scoreForTarget(target: TargetNode, value: number): number | undefined {
  let contribution = 0;

  for (const rule of target.rules) {
    const { operator, value: compareValue } = rule.comparePoint;
    let matches: boolean;

    switch (operator) {
      case "=":
        matches = value === compareValue;
        break;
      case "!=":
      case "<>":
        matches = value !== compareValue;
        break;
      case "<":
        matches = value < compareValue;
        break;
      case ">":
        matches = value > compareValue;
        break;
      case "<=":
        matches = value <= compareValue;
        break;
      case ">=":
        matches = value >= compareValue;
        break;
      default:
        return undefined;
    }

    if (matches) {
      contribution = (rule.kind === "success" ? 1 : -1) * (rule.amount ?? 1);
    }
  }

  return contribution;
}

function isValidTargetRule(rule: TargetNode["rules"][number]): boolean {
  return (
    (rule.kind === "success" || rule.kind === "failure") &&
    Number.isFinite(rule.comparePoint.value) &&
    ["=", "!=", "<>", "<", ">", "<=", ">="].includes(
      rule.comparePoint.operator,
    ) &&
    (rule.amount === undefined ||
      (Number.isInteger(rule.amount) && rule.amount >= 1 && rule.amount <= 10))
  );
}

function distributionFromValues(values: readonly number[]): DieDistribution {
  return distributionFromWeightedValues(
    values.map((value) => ({ value, weight: 1 })),
  );
}

function distributionFromWeightedValues(
  values: readonly WeightedValue[],
): DieDistribution {
  const weights = new Map<number, number>();
  let totalWeight = 0;

  for (const { value, weight } of values) {
    weights.set(value, (weights.get(value) ?? 0) + weight);
    totalWeight += weight;
  }

  return {
    values: [...weights]
      .map(([value, weight]) => ({ value, weight }))
      .sort((left, right) => left.value - right.value),
    totalWeight,
  };
}

function expectedCappedBinomial(
  quantity: number,
  cap: number,
  probability: number,
): number | undefined {
  if (cap === 0 || probability <= 0) {
    return 0;
  }

  if (probability >= 1) {
    return cap;
  }

  if (cap >= quantity) {
    return quantity * probability;
  }

  const mode = Math.min(quantity, Math.floor((quantity + 1) * probability));
  const modeProbability = Math.exp(
    logBinomialCoefficient(quantity, mode) +
      mode * Math.log(probability) +
      (quantity - mode) * Math.log1p(-probability),
  );
  const probabilities = Array.from({ length: quantity + 1 }, () => 0);
  probabilities[mode] = modeProbability;

  for (let value = mode; value > 0; value--) {
    probabilities[value - 1] =
      probabilities[value] *
      (value / (quantity - value + 1)) *
      ((1 - probability) / probability);
  }

  for (let value = mode; value < quantity; value++) {
    probabilities[value + 1] =
      probabilities[value] *
      ((quantity - value) / (value + 1)) *
      (probability / (1 - probability));
  }

  let totalProbability = 0;
  let expectedValue = 0;

  for (let value = 0; value <= quantity; value++) {
    totalProbability += probabilities[value];
    expectedValue += Math.min(cap, value) * probabilities[value];
  }

  const average = expectedValue / totalProbability;

  return Number.isFinite(average) ? average : undefined;
}

function logBinomialCoefficient(quantity: number, selected: number): number {
  const terms = Math.min(selected, quantity - selected);
  let result = 0;

  for (let index = 1; index <= terms; index++) {
    result += Math.log(quantity - terms + index) - Math.log(index);
  }

  return result;
}

function isDeterministicNode(node: ExpressionNode): boolean {
  switch (node.type) {
    case "number":
      return true;
    case "reference":
      return node.namespace === "data";
    case "pool":
    case "conditional":
      return false;
    case "group":
      return (
        node.modifiers.length === 0 &&
        node.expressions.every(isDeterministicNode)
      );
    case "binary":
    case "comparison":
      return isDeterministicNode(node.left) && isDeterministicNode(node.right);
    case "unary":
      return isDeterministicNode(node.operand);
    case "paren":
      return isDeterministicNode(node.expression);
    case "function":
      return node.args.every(isDeterministicNode);
  }
}
