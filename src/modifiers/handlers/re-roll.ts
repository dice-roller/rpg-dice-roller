import type { ReRollNode } from "../../ast/nodes.js";
import type { EvaluationDrawRequest } from "../../evaluator/EvaluationDrawRequest.js";
import {
  withFlags,
  withMatchingSet,
  withValue,
} from "../../results/die-result.js";
import type { ScoredItem } from "../../results/types.js";
import { matchingGenerations } from "./matching-generations.js";
import { matchesComparePoint } from "../compare-point.js";
import type { ModifierHandler, ModifierInput } from "../types.js";
import {
  comparePointOrDefault,
  repeatableDie,
  resolveIterationBudget,
} from "./utils.js";

/**
 * `r`, `ro` and numeric limits: re-roll rolls that match the compare point (the die's min by
 * default). `:amount` replaces each match with that many children, visited depth-first.
 * A single replacement retains the original initial value; branching children retain their own.
 *
 * `r` repeats until the roll no longer matches (up to its optional limit or
 * `ctx.limits.maxIterations` per roll, default 1000, flag `re-roll`); the final value can still match
 * at the per-die limit. `ro` re-rolls once (flag `re-roll-once`). When the per-pool generated-roll
 * budget is spent, a match with no replacement remains terminal; partially generated branches keep
 * their terminal descendants and omit unrolled siblings.
 *
 * With `#size` or `#`, replace complete sets atomically using `rollBatch`. Only new
 * children participate in the next generation. Each inherits the triggering membership.
 *
 * @throws {EvaluationError} the pool die or required draw callback is missing, or a
 *   non-empty pool's die can only roll one value
 */
export const reRollHandler: ModifierHandler<ReRollNode> = {
  name: "re-roll",
  order: 5,
  appliesTo: ["pool"],
  *apply<T extends ScoredItem>(
    items: readonly T[],
    input: ModifierInput<ReRollNode>,
  ): Generator<EvaluationDrawRequest, T[], number> {
    const { modifier, ctx } = input;
    const flag = modifier.once ? "re-roll-once" : "re-roll";
    const iterations = resolveIterationBudget(modifier, ctx.limits);
    const amount = modifier.amount ?? 1;

    function replace<U extends ScoredItem>(
      parent: U,
      extra: ScoredItem & { readonly initialValue?: number },
    ): U {
      const replacement =
        amount === 1
          ? withValue(parent, extra.value)
          : {
              ...extra,
              ...parent,
              value: extra.value,
              initialValue: extra.initialValue,
              calculationValue: extra.calculationValue,
            };

      return withFlags(replacement, flag);
    }

    if (modifier.matchSize !== undefined) {
      const roots = yield* matchingGenerations(
        items,
        input,
        modifier.matchSize,
        iterations,
        (parent, children, _root, membership) => {
          const item = membership
            ? withMatchingSet(parent.item, membership)
            : parent.item;
          // Reuse the slot for a single replacement so deep chains retain only
          // the latest result and its membership history.
          if (amount === 1) {
            parent.item = replace(item, children[0].item);
            return [parent];
          }
          for (const child of children) {
            child.item = replace(item, child.item);
          }
          parent.children = children;
          return children;
        },
      );
      const terminal: T[] = [];
      const stack = roots.reverse();
      while (stack.length) {
        const { item, children } = stack.pop()!;
        if (!children.length) terminal.push(item);
        for (let i = children.length - 1; i >= 0; i--) stack.push(children[i]);
      }
      return terminal;
    }

    const { rollDie } = repeatableDie(input, "re-roll", items.length > 0);
    const comparePoint = comparePointOrDefault(input, "min");
    const output: T[] = [];

    for (const item of items) {
      interface ReRollFrame {
        item: ScoredItem;
        remaining: number;
        initialized: boolean;
        childIndex: number;
      }

      const terminalResults: ScoredItem[] = [];
      const stack: ReRollFrame[] = [
        {
          item,
          remaining: iterations,
          initialized: false,
          childIndex: 0,
        },
      ];

      while (stack.length > 0) {
        const frame = stack.at(-1)!;

        if (!frame.initialized) {
          frame.initialized = true;

          if (
            frame.remaining > 0 &&
            matchesComparePoint(comparePoint, frame.item.value)
          ) {
            continue;
          }

          terminalResults.push(frame.item);
          stack.pop();
          continue;
        }

        if (frame.childIndex >= amount) {
          stack.pop();
          continue;
        }

        const extra = yield* rollDie();

        if (!extra) {
          if (frame.childIndex === 0) {
            terminalResults.push(frame.item);
          }

          break;
        }

        frame.childIndex++;
        stack.push({
          item: replace(frame.item, extra),
          remaining: frame.remaining - 1,
          initialized: false,
          childIndex: 0,
        });
      }

      output.push(...(terminalResults as T[]));
    }

    return output;
  },
};
