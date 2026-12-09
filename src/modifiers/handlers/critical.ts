import type {
  CriticalFailureNode,
  CriticalSuccessNode,
} from "../../ast/nodes.js";
import { validateMatchSize } from "../../ast/validation.js";
import {
  withFlags,
  withMatchingSet,
  withoutMatchingSetsForModifier,
} from "../../results/die-result.js";
import type { ScoredItem } from "../../results/types.js";
import { matchesComparePoint } from "../compare-point.js";
import { findMatchingSets } from "../matching-sets.js";
import type { ModifierInput } from "../types.js";
import { comparePointOrDefault } from "./utils.js";

type CriticalNode = CriticalSuccessNode | CriticalFailureNode;

/** Applies ordinary or matching critical flags without changing scoring. */
export function applyCriticalFlag<T extends ScoredItem>(
  items: readonly T[],
  input: ModifierInput<CriticalNode>,
  flag: CriticalNode["name"],
  defaultEnd: "min" | "max",
): T[] {
  const { modifier, modifierIndex } = input;
  const { matchSize } = modifier;
  if (matchSize !== undefined) {
    validateMatchSize(matchSize);
  }
  const comparePoint = comparePointOrDefault(input, defaultEnd);

  if (matchSize === undefined) {
    return items.map((item) =>
      matchesComparePoint(comparePoint, item.value)
        ? withFlags(item, flag)
        : item,
    );
  }

  const sets = findMatchingSets(items, matchSize, comparePoint);
  const flaggedItems =
    modifierIndex === undefined
      ? [...items]
      : items.map((item) =>
          withoutMatchingSetsForModifier(item, modifierIndex),
        );

  for (const [setIndex, set] of sets.entries()) {
    const value = items[set[0]].value;
    for (const index of set) {
      const flagged = withFlags(flaggedItems[index], flag);
      flaggedItems[index] =
        modifierIndex === undefined
          ? flagged
          : withMatchingSet(flagged, { modifierIndex, setIndex, value });
    }
  }

  return flaggedItems;
}
