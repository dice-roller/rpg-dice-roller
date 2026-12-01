import type { MapNode } from "../../ast/nodes.js";
import { EvaluationError } from "../../errors/EvaluationError.js";
import type { EvaluationDrawRequest } from "../../evaluator/EvaluationDrawRequest.js";
import { withValue } from "../../results/die-result.js";
import type { ExpressionResult, ScoredItem } from "../../results/types.js";
import type { ModifierHandler, ModifierInput } from "../types.js";

/** `map(expression)`: evaluates the expression once for each supplied item. */
export const mapHandler: ModifierHandler<MapNode> = {
  name: "map",
  order: 7,
  appliesTo: ["pool", "group"],
  apply<T extends ScoredItem>(
    items: readonly T[],
    { modifier, evaluateExpression }: ModifierInput<MapNode>,
  ): Generator<EvaluationDrawRequest, T[], number> {
    if (!evaluateExpression && items.some((item) => !item.mapResult)) {
      throw new EvaluationError(
        'The "map" modifier requires an expression evaluation callback',
      );
    }

    return evaluateItems(items, modifier, evaluateExpression);
  },
};

function* evaluateItems<T extends ScoredItem>(
  items: readonly T[],
  modifier: MapNode,
  evaluateExpression: ModifierInput<MapNode>["evaluateExpression"],
): Generator<EvaluationDrawRequest, T[], number> {
  const count = items.length;
  const mapped: T[] = [];

  for (const [index, item] of items.entries()) {
    let mapResult: ExpressionResult;

    if (item.mapResult) {
      mapResult = item.mapResult;
    } else {
      mapResult = yield* evaluateExpression!(modifier.expression, {
        value: item.value,
        index,
        count,
      });
    }

    mapped.push({ ...withValue(item, mapResult.value), mapResult });
  }

  return mapped;
}
