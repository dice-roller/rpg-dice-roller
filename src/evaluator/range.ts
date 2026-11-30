import type { ExpressionNode } from "../ast/nodes.js";
import type { ExpressionResult, PoolResult } from "../results/types.js";
import {
  applyPoolModifierModel,
  clampDieValue,
  dieDistribution,
  distributionRange,
  poolKeepDropModel,
  poolModifierModel,
  retainedSumStatistics,
} from "./distribution.js";

/** An interval whose endpoints are attainable outcomes. */
export interface ResultRange {
  readonly min: number;
  readonly max: number;
}

/** Calculates exact extrema from an existing result tree without rolling dice. */
export function rangeResult(result: ExpressionResult): ResultRange | undefined {
  switch (result.type) {
    case "number":
    case "reference":
      return exactRange(result.value);
    case "pool":
      return poolRange(result);
    case "group": {
      if (result.node.modifiers.length > 0) {
        return undefined;
      }

      return sumRanges(result.members.map(({ result }) => rangeResult(result)));
    }
    case "binary": {
      const left = rangeResult(result.left);
      const right = rangeResult(result.right);

      if (left === undefined || right === undefined) {
        return undefined;
      }

      switch (result.node.op) {
        case "+":
          return finiteRange(left.min + right.min, left.max + right.max);
        case "-":
          return finiteRange(left.min - right.max, left.max - right.min);
        case "*": {
          const products = [
            left.min * right.min,
            left.min * right.max,
            left.max * right.min,
            left.max * right.max,
          ];

          return finiteRange(Math.min(...products), Math.max(...products));
        }
        case "/": {
          if (right.min <= 0 && right.max >= 0) {
            return undefined;
          }

          const quotients = [
            left.min / right.min,
            left.min / right.max,
            left.max / right.min,
            left.max / right.max,
          ];

          return finiteRange(Math.min(...quotients), Math.max(...quotients));
        }
        default:
          return undefined;
      }
    }
    case "unary": {
      const operand = rangeResult(result.operand);

      return operand === undefined
        ? undefined
        : finiteRange(-operand.max, -operand.min);
    }
    case "paren":
      return rangeResult(result.inner);
    case "comparison":
    case "function":
    case "conditional":
      return undefined;
  }
}

function poolRange(result: PoolResult): ResultRange | undefined {
  const keepDropModel = poolKeepDropModel(result);

  if (keepDropModel !== undefined) {
    return keepDropRange(result, keepDropModel);
  }

  const modifierModel = poolModifierModel(result.node.modifiers);

  if (modifierModel === undefined) {
    return undefined;
  }

  const quantity = isDeterministicNode(result.node.qty)
    ? deterministicValue(result.qty)
    : undefined;

  if (
    quantity === undefined ||
    !Number.isSafeInteger(quantity) ||
    quantity < 0
  ) {
    return undefined;
  }

  if (quantity === 0) {
    return exactRange(0);
  }

  const dieRange = modeledDieRange(result);

  if (dieRange === undefined) {
    return undefined;
  }

  if (modifierModel.target !== undefined) {
    const distribution = dieDistribution(result);
    const modified =
      distribution === undefined
        ? undefined
        : applyPoolModifierModel(distribution, modifierModel);
    const targetRange =
      modified === undefined ? undefined : distributionRange(modified);

    return targetRange === undefined
      ? undefined
      : finiteRange(quantity * targetRange.min, quantity * targetRange.max);
  }

  return finiteRange(
    quantity * clampDieValue(dieRange.min, modifierModel),
    quantity * clampDieValue(dieRange.max, modifierModel),
  );
}

function keepDropRange(
  result: PoolResult,
  model: NonNullable<ReturnType<typeof poolKeepDropModel>>,
): ResultRange | undefined {
  if (model.retainedCount === 0) {
    return exactRange(0);
  }

  if (model.retainedCount === model.quantity) {
    const dieRange = modeledDieRange(result);

    return dieRange === undefined
      ? undefined
      : finiteRange(
          model.quantity * dieRange.min,
          model.quantity * dieRange.max,
        );
  }

  const distribution = dieDistribution(result);
  const statistics =
    distribution === undefined
      ? undefined
      : retainedSumStatistics(
          distribution,
          model.quantity,
          model.retainedCount,
          model.retainedEnd,
        );

  return statistics === undefined
    ? undefined
    : { min: statistics.min, max: statistics.max };
}

function modeledDieRange(result: PoolResult): ResultRange | undefined {
  if (result.dieArgs.length !== result.node.die.args.length) {
    return undefined;
  }

  const args = result.dieArgs.map((argument, index) =>
    isDeterministicNode(result.node.die.args[index])
      ? deterministicValue(argument)
      : undefined,
  );

  if (args.some((value) => value === undefined)) {
    return undefined;
  }

  const values = args as number[];

  switch (result.node.die.name) {
    case "standard":
      return values.length === 1 &&
        Number.isSafeInteger(values[0]) &&
        values[0] > 0
        ? finiteRange(1, values[0])
        : undefined;
    case "percentile":
      return values.length === 0 ? finiteRange(1, 100) : undefined;
    case "fudge": {
      const nonBlanks = values[0] ?? 2;

      return values.length <= 1 && (nonBlanks === 1 || nonBlanks === 2)
        ? finiteRange(-1, 1)
        : undefined;
    }
    case "range":
      return values.length === 2 &&
        Number.isSafeInteger(values[0]) &&
        Number.isSafeInteger(values[1]) &&
        values[0] <= values[1]
        ? finiteRange(values[0], values[1])
        : undefined;
    case "face": {
      if (values.length === 0) {
        return undefined;
      }

      let min = values[0];
      let max = values[0];

      for (const value of values.slice(1)) {
        min = Math.min(min, value);
        max = Math.max(max, value);
      }

      return finiteRange(min, max);
    }
    default:
      return finiteRange(result.die.min, result.die.max);
  }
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

function deterministicValue(result: ExpressionResult): number | undefined {
  switch (result.type) {
    case "number":
      return finiteValue(result.value);
    case "reference":
      return result.node.namespace === "data"
        ? finiteValue(result.value)
        : undefined;
    case "pool":
    case "conditional":
      return undefined;
    case "group":
      return result.node.modifiers.length === 0 &&
        result.members.every(
          ({ result: member }) => deterministicValue(member) !== undefined,
        )
        ? finiteValue(result.value)
        : undefined;
    case "binary":
      return deterministicValue(result.left) !== undefined &&
        deterministicValue(result.right) !== undefined
        ? finiteValue(result.value)
        : undefined;
    case "comparison":
      return deterministicValue(result.left) !== undefined &&
        deterministicValue(result.right) !== undefined
        ? finiteValue(result.value)
        : undefined;
    case "unary":
      return deterministicValue(result.operand) === undefined
        ? undefined
        : finiteValue(result.value);
    case "paren":
      return deterministicValue(result.inner) === undefined
        ? undefined
        : finiteValue(result.value);
    case "function":
      return result.args.every(
        (argument) => deterministicValue(argument) !== undefined,
      )
        ? finiteValue(result.value)
        : undefined;
  }
}

function sumRanges(
  ranges: readonly (ResultRange | undefined)[],
): ResultRange | undefined {
  let min = 0;
  let max = 0;

  for (const range of ranges) {
    if (range === undefined) {
      return undefined;
    }

    min += range.min;
    max += range.max;
  }

  return finiteRange(min, max);
}

function exactRange(value: number): ResultRange | undefined {
  return finiteRange(value, value);
}

function finiteRange(min: number, max: number): ResultRange | undefined {
  return Number.isFinite(min) && Number.isFinite(max) && min <= max
    ? { min, max }
    : undefined;
}

function finiteValue(value: number): number | undefined {
  return Number.isFinite(value) ? value : undefined;
}
