/**
 * Immutable helpers for scored items (die results and group members).
 *
 * Modifier handlers can use these instead of mutating results: each returns a shallow copy,
 * preserving other properties and nested references. They do not add flags automatically.
 */
import type { ResultFlag } from "./flags.js";
import type { DieResult, MatchingSetMembership, ScoredItem } from "./types.js";

/** A fresh included die result with no flags: `value`, `initialValue` and `calculationValue` all equal `value`. */
export function createDieResult(value: number): DieResult {
  return {
    type: "die",
    value,
    initialValue: value,
    calculationValue: value,
    useInTotal: true,
    flags: [],
  };
}

/** Returns a copy with flags deduplicated in first-occurrence order; does not change scoring. */
export function withFlags<T extends ScoredItem>(
  item: T,
  ...flags: ResultFlag[]
): T {
  return { ...item, flags: [...new Set([...item.flags, ...flags])] };
}

/**
 * Returns an item of the same type with a membership appended immutably.
 * If the item already has the same modifier and set indexes, retains the existing membership.
 *
 * @param item - The die result or group member to record the membership on.
 * @param membership - The set membership to append.
 * @returns The item with the new membership, or the original item if it already has that set.
 */
export function withMatchingSet<T extends ScoredItem>(
  item: T,
  membership: MatchingSetMembership,
): T {
  const existing = item.matchingSets ?? [];
  if (
    existing.some(
      ({ modifierIndex, setIndex }) =>
        modifierIndex === membership.modifierIndex &&
        setIndex === membership.setIndex,
    )
  ) {
    return item;
  }

  return { ...item, matchingSets: [...existing, { ...membership }] };
}

/** Removes only the memberships recorded by the given modifier, preserving their order. */
export function withoutMatchingSetsForModifier<T extends ScoredItem>(
  item: T,
  modifierIndex: number,
): T {
  const existing = item.matchingSets;
  if (!existing) {
    return item;
  }

  const retained = existing.filter(
    (membership) => membership.modifierIndex !== modifierIndex,
  );
  if (retained.length === existing.length) {
    return item;
  }
  if (retained.length > 0) {
    return { ...item, matchingSets: retained };
  }

  const cleared = { ...item, matchingSets: undefined };
  delete cleared.matchingSets;
  return cleared;
}

/** Returns a copy with a new `value` and `calculationValue`; preserves a die's `initialValue`. */
export function withValue<T extends ScoredItem>(item: T, value: number): T {
  return { ...item, value, calculationValue: value };
}

/** Returns a copy with a new `calculationValue`, keeping `value`. */
export function withCalculationValue<T extends ScoredItem>(
  item: T,
  calculationValue: number,
): T {
  return { ...item, calculationValue };
}

/** Returns a copy excluded from the total (`useInTotal: false`); does not add a `drop` flag. */
export function excludeFromTotal<T extends ScoredItem>(item: T): T {
  return { ...item, useInTotal: false };
}
