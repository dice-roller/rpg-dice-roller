import type { ExplodeNode, MatchSize } from "../../ast/nodes.js";
import type { EvaluationDrawRequest } from "../../evaluator/EvaluationDrawRequest.js";
import {
  withFlags,
  withMatchingSet,
  withValue,
} from "../../results/die-result.js";
import type { ResultFlag } from "../../results/flags.js";
import type { ScoredItem } from "../../results/types.js";
import { matchesComparePoint } from "../compare-point.js";
import { matchingGenerations } from "./matching-generations.js";
import type { ModifierHandler, ModifierInput } from "../types.js";
import {
  comparePointOrDefault,
  repeatableDie,
  resolveIterationBudget,
} from "./utils.js";

/**
 * `!`, `!!`, `!p`, `!!p`: rolls another die whenever a roll matches the compare point (the die's max
 * by default), up to the modifier limit or `ctx.limits.maxIterations` times per initial die (default
 * 1000 generations). `:amount` generates that many children per match, visited depth-first.
 * At the per-die generation limit the last extra roll is retained even if it matches. If the
 * per-pool generated-roll budget is spent, pending branches stop and only dice that actually
 * generated children are flagged as triggers.
 *
 * With `#size` or bare `#`, only complete sets of included, equal-valued dice explode.
 * Each set generates all its children in a single budgeted batch, or is skipped.
 * Children from all successful sets form the next generation, and the limit bounds
 * additional generations across the pool. Draws visit sets in input order within a
 * generation, while results list each root and its descendants in depth-first order.
 *
 * - compound (`!!`): adds the extra rolls to the original roll (flags `explode` and `compound`)
 * - penetrate (`p`): subtracts 1 from each extra roll (flag `penetrate`); whether it explodes
 *   again is checked before subtracting
 * - otherwise each extra roll is a new die result, after the roll that exploded (flag `explode`)
 *
 * @throws {EvaluationError} the pool die or required draw callback (`rollDie` or, with matching,
 *   `rollBatch`) is missing, or a non-empty pool's die can only roll one value
 */
export const explodeHandler: ModifierHandler<ExplodeNode> = {
  name: "explode",
  order: 4,
  appliesTo: ["pool"],
  *apply<T extends ScoredItem>(
    items: readonly T[],
    input: ModifierInput<ExplodeNode>,
  ): Generator<EvaluationDrawRequest, T[], number> {
    const { modifier, ctx } = input;
    const iterations = resolveIterationBudget(modifier, ctx.limits);
    const flags: ResultFlag[] = modifier.penetrate
      ? ["explode", "penetrate"]
      : ["explode"];

    if (modifier.matchSize !== undefined) {
      return yield* explodeMatchingSets(
        items,
        input,
        modifier.matchSize,
        iterations,
        flags,
      );
    }

    const { rollDie } = repeatableDie(input, "explode", items.length > 0);
    const comparePoint = comparePointOrDefault(input, "max");
    const output: T[] = [];

    for (const item of items) {
      interface ExplosionFrame {
        item: ScoredItem;
        rawValue: number;
        remaining: number;
        initialized: boolean;
        childIndex: number;
      }

      const traversal: ScoredItem[] = [];
      const stack: ExplosionFrame[] = [
        {
          item,
          rawValue: item.value,
          remaining: iterations,
          initialized: false,
          childIndex: 0,
        },
      ];
      const amount = modifier.amount ?? 1;

      while (stack.length > 0) {
        const frame = stack.at(-1)!;

        if (!frame.initialized) {
          frame.initialized = true;

          if (
            frame.remaining <= 0 ||
            !matchesComparePoint(comparePoint, frame.rawValue)
          ) {
            traversal.push(frame.item);
            stack.pop();
            continue;
          }
        }

        if (frame.childIndex >= amount) {
          stack.pop();
          continue;
        }

        const extra = yield* rollDie();

        if (!extra) {
          if (frame.childIndex === 0) {
            traversal.push(frame.item);
          }

          break;
        }

        if (frame.childIndex === 0) {
          frame.item = withFlags(frame.item, ...flags);
          traversal.push(frame.item);
        }

        frame.childIndex++;

        stack.push({
          item: modifier.penetrate ? withValue(extra, extra.value - 1) : extra,
          rawValue: extra.value,
          remaining: frame.remaining - 1,
          initialized: false,
          childIndex: 0,
        });
      }

      if (modifier.compound && traversal.length > 1) {
        const total = traversal.reduce((sum, { value }) => sum + value, 0);

        output.push(
          withFlags(withValue(item, total), "explode", "compound", ...flags),
        );
      } else {
        output.push(...(traversal as T[]));
      }
    }

    return output;
  },
};

function* explodeMatchingSets<T extends ScoredItem>(
  items: readonly T[],
  input: ModifierInput<ExplodeNode>,
  matchSize: MatchSize,
  iterations: number,
  flags: ResultFlag[],
): Generator<EvaluationDrawRequest, T[], number> {
  const { modifier } = input;
  const roots = yield* matchingGenerations(
    items,
    input,
    matchSize,
    iterations,
    (parent, children, root, membership) => {
      if (!modifier.compound) {
        parent.item = withFlags(parent.item, ...flags);
      }
      if (membership) {
        const result = modifier.compound ? root : parent;
        result.item = withMatchingSet(result.item, membership);
      }
      if (modifier.compound) {
        for (const child of children) {
          for (const match of child.item.matchingSets ?? []) {
            root.item = withMatchingSet(root.item, match);
          }
        }
      }
      parent.children = children;
      return children;
    },
  );

  const output: T[] = [];
  for (const root of roots) {
    const compound = modifier.compound && root.children.length > 0;
    let total = 0;
    const stack = [root];

    while (stack.length > 0) {
      const current = stack.pop()!;
      const { item, children } = current;
      // Generated items retain their raw faces while matching. Apply penetration on output.
      const penetrates = modifier.penetrate && current !== root;
      const value = penetrates ? item.value - 1 : item.value;

      if (compound) {
        total += value;
      } else {
        output.push(penetrates ? withValue(item, value) : item);
      }

      for (let i = children.length - 1; i >= 0; i--) {
        stack.push(children[i]);
      }
    }

    if (compound) {
      output.push(
        withFlags(withValue(root.item, total), "explode", "compound", ...flags),
      );
    }
  }

  return output;
}
