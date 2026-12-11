import type { ComparePoint, MatchSize } from "../ast/nodes.js";
import { validateMatchSize } from "../ast/validation.js";
import type { ScoredItem } from "../results/types.js";
import { matchesComparePoint } from "./compare-point.js";

/**
 * Finds complete, non-overlapping sets of scored items with the same current `value`.
 * Only items with `useInTotal` set to `true` are eligible, regardless of their flags.
 * Items must meet the compare point when supplied and have strictly equal numeric
 * values within each set. Positive and negative zero are equivalent, and `NaN`
 * cannot form a set. The input array and its items are left intact.
 *
 * @param items - The scored items to search, such as die results or group members.
 * @param size - A safe integer of at least 2 for fixed-size sets, or `"any"` for
 * one set per value with at least two eligible occurrences.
 * @param comparePoint - An optional filter applied to each included item's current value.
 * @returns Complete sets of zero-based indexes into `items`. Each set contains its
 * indexes in input order, and sets are ordered by their first index. Any remaining
 * items that cannot fill a set are omitted. Returns an empty array if no sets are complete.
 * @throws {ValidationError} If `size` is invalid or a comparison uses an unknown operator.
 *
 * @example
 * ```ts
 * import { modifiers, results } from "@dice-roller/rpg-dice-roller";
 *
 * const items = [10, 3, 10, 7, 3, 10, 10, 5].map(results.createDieResult);
 * modifiers.findMatchingSets(items, 2); // [[0, 2], [1, 4], [5, 6]]
 * modifiers.findMatchingSets(items, 2, { operator: "=", value: 10 }); // [[0, 2], [5, 6]]
 * modifiers.findMatchingSets(items, "any"); // [[0, 2, 5, 6], [1, 4]]
 * ```
 */
export function findMatchingSets(
  items: readonly ScoredItem[],
  size: MatchSize,
  comparePoint?: ComparePoint,
): number[][] {
  validateMatchSize(size);

  const pending = new Map<number, number[]>();
  const sets: number[][] = [];

  items.forEach((item, index) => {
    if (item.useInTotal !== true) {
      return;
    }

    const { value } = item;
    if (comparePoint && !matchesComparePoint(comparePoint, value)) {
      return;
    }
    if (Number.isNaN(value)) {
      return;
    }

    let indexes = pending.get(value);
    if (!indexes) {
      indexes = [];
      pending.set(value, indexes);
    }

    indexes.push(index);
    if (indexes.length === size) {
      sets.push(indexes);
      pending.delete(value);
    }
  });

  if (size === "any") {
    // The map already follows the order in which each value first appeared.
    return Array.from(pending.values()).filter(
      (indexes) => indexes.length >= 2,
    );
  }

  return sets.sort((a, b) => a[0] - b[0]);
}
