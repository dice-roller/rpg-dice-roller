import type { ExpressionNode } from "../ast/nodes.js";
import type { ExpressionResult, PoolResult } from "../results/types.js";
import {
  applyPoolModifierModel,
  clampDieValue,
  dieDistribution,
  distributionAverage,
  poolKeepDropModel,
  poolModifierModel,
  retainedSumStatistics,
} from "./distribution.js";

/** Calculates a supported expected value from an existing result tree without rolling dice. */
export function averageResult(result: ExpressionResult): number | undefined {
  switch (result.type) {
    case "number":
      return result.value;
    case "reference":
      return result.node.namespace === "data" ? result.value : undefined;
    case "conditional":
      return undefined;
    case "pool":
      return poolAverage(result);
    case "group": {
      if (result.node.modifiers.length > 0) {
        return undefined;
      }

      let total = 0;

      for (const member of result.members) {
        const average = averageResult(member.result);

        if (average === undefined) {
          return undefined;
        }

        total += average;

        if (Number.isNaN(total)) {
          return undefined;
        }
      }

      return total;
    }
    case "binary": {
      if (isDeterministicNode(result.node)) {
        return result.value;
      }

      const left = averageResult(result.left);
      const right = averageResult(result.right);

      if (left === undefined || right === undefined) {
        return undefined;
      }

      switch (result.node.op) {
        case "+":
          return notNaN(left + right);
        case "-":
          return notNaN(left - right);
        case "*":
          return notNaN(left * right);
        case "/":
          return isDeterministicNode(result.node.right) && right !== 0
            ? notNaN(left / right)
            : undefined;
        case "%":
        case "^":
          return undefined;
      }

      return undefined;
    }
    case "comparison":
      return isDeterministicNode(result.node) ? result.value : undefined;
    case "unary": {
      if (isDeterministicNode(result.node)) {
        return result.value;
      }

      const average = averageResult(result.operand);

      return average === undefined ? undefined : notNaN(-average);
    }
    case "paren":
      return averageResult(result.inner);
    case "function":
      return isDeterministicNode(result.node) ? result.value : undefined;
  }
}

function poolAverage(result: PoolResult): number | undefined {
  const keepDropModel = poolKeepDropModel(result);

  if (keepDropModel !== undefined) {
    return keepDropAverage(result, keepDropModel);
  }

  const modifierModel = poolModifierModel(result.node.modifiers);

  if (
    modifierModel === undefined ||
    !isDeterministicNode(result.node.qty) ||
    result.dieArgs.length !== result.node.die.args.length ||
    !result.node.die.args.every(isDeterministicNode)
  ) {
    return undefined;
  }

  const quantity = result.qty.value;

  if (!Number.isSafeInteger(quantity) || quantity < 0) {
    return undefined;
  }

  const arguments_ = result.dieArgs.map(({ value }) =>
    Number.isFinite(value) ? value : undefined,
  );

  if (arguments_.some((value) => value === undefined)) {
    return undefined;
  }

  const values = arguments_ as number[];
  const hasScoreModifiers =
    modifierModel.minimum !== undefined ||
    modifierModel.maximum !== undefined ||
    modifierModel.target !== undefined;
  let dieAverage: number | undefined;

  if (!hasScoreModifiers) {
    dieAverage = modeledDieAverage(result, values);
  } else {
    const distribution = dieDistribution(result);

    if (distribution !== undefined) {
      const modified = applyPoolModifierModel(distribution, modifierModel);

      dieAverage =
        modified === undefined ? undefined : distributionAverage(modified);
    } else if (
      modifierModel.target === undefined &&
      Number.isFinite(result.die.min) &&
      Number.isFinite(result.die.max) &&
      clampDieValue(result.die.min, modifierModel) === result.die.min &&
      clampDieValue(result.die.max, modifierModel) === result.die.max
    ) {
      dieAverage = result.die.average;
    }
  }

  return dieAverage === undefined ? undefined : notNaN(quantity * dieAverage);
}

function keepDropAverage(
  result: PoolResult,
  model: NonNullable<ReturnType<typeof poolKeepDropModel>>,
): number | undefined {
  if (
    result.dieArgs.length !== result.node.die.args.length ||
    !result.node.die.args.every(isDeterministicNode)
  ) {
    return undefined;
  }

  const arguments_ = result.dieArgs.map(({ value }) =>
    Number.isFinite(value) ? value : undefined,
  );

  if (arguments_.some((value) => value === undefined)) {
    return undefined;
  }

  if (model.retainedCount === 0) {
    return 0;
  }

  if (model.retainedCount === model.quantity) {
    const dieAverage = modeledDieAverage(result, arguments_ as number[]);

    return dieAverage === undefined
      ? undefined
      : notNaN(model.quantity * dieAverage);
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

  return statistics?.average;
}

function modeledDieAverage(
  result: PoolResult,
  args: readonly number[],
): number | undefined {
  switch (result.node.die.name) {
    case "standard":
      return args.length === 1 && Number.isSafeInteger(args[0]) && args[0] > 0
        ? (args[0] + 1) / 2
        : undefined;
    case "percentile":
      return args.length === 0 ? 50.5 : undefined;
    case "fudge":
      return args.length <= 1 &&
        (args[0] === undefined || args[0] === 1 || args[0] === 2)
        ? 0
        : undefined;
    case "range":
      return args.length === 2 &&
        Number.isSafeInteger(args[0]) &&
        Number.isSafeInteger(args[1]) &&
        args[0] <= args[1]
        ? args[0] / 2 + args[1] / 2
        : undefined;
    case "face":
      return args.length > 0 && args.every(Number.isFinite)
        ? faceAverage(args)
        : undefined;
    default:
      return result.die.average;
  }
}

function faceAverage(faces: readonly number[]): number | undefined {
  const scale = Math.max(...faces.map(Math.abs));

  if (scale === 0) {
    return 0;
  }

  const normalized =
    faces.reduce((sum, face) => sum + face / scale, 0) / faces.length;

  return Number.isFinite(normalized * scale) ? normalized * scale : undefined;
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

function notNaN(value: number): number | undefined {
  return Number.isNaN(value) ? undefined : value;
}
