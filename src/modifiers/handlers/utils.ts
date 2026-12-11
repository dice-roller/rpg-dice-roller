/**
 * Helpers shared by the built-in modifier handlers.
 */
import type {
  ComparePoint,
  CriticalFailureNode,
  CriticalSuccessNode,
  ExplodeMatchingBatchNode,
  ExplodeNode,
  ReRollNode,
  UniqueNode,
} from "../../ast/nodes.js";
import { isPositiveSafeInteger } from "../../ast/validation.js";
import { createComparePoint } from "../../ast/factory.js";
import { EvaluationError } from "../../errors/EvaluationError.js";
import type { EvaluationDrawRequest } from "../../evaluator/EvaluationDrawRequest.js";
import type { RollLimits } from "../../evaluator/RollContext.js";
import { excludeFromTotal, withFlags } from "../../results/die-result.js";
import type { ResolvedDie } from "../../dice/types.js";
import type { DieResult, ScoredItem } from "../../results/types.js";
import type { ModifierInput } from "../types.js";

/**
 * The effective number of additional rolls allowed for one repeating modifier and item.
 *
 * @throws {EvaluationError} the AST contains an invalid modifier limit or conflicting once setting
 */
export function resolveIterationBudget(
  modifier: { readonly limit?: number; readonly once?: boolean },
  limits: RollLimits,
): number {
  const { limit, once } = modifier;

  if (limit !== undefined && !isPositiveSafeInteger(limit)) {
    throw new EvaluationError(
      "A modifier limit must be a positive safe integer",
    );
  }

  if (once && limit !== undefined && limit !== 1) {
    throw new EvaluationError(
      "A once modifier cannot have a limit other than 1",
    );
  }

  const requested = once ? 1 : (limit ?? limits.maxIterations);

  return Math.min(requested, limits.maxIterations);
}

/**
 * Compares two values for sorting, ascending. Safe for infinite values (`Infinity - Infinity` is
 * `NaN`, which would break the sort).
 */
export function compareValues(a: number, b: number): number {
  if (a === b) {
    return 0;
  }

  return a < b ? -1 : 1;
}

/**
 * The indexes of the items, sorted by value, ascending.
 *
 * The sort is stable, so items with the same value keep their order: the earlier of two equal
 * items counts as the lower one.
 */
export function indexesByValue(items: readonly ScoredItem[]): number[] {
  return items
    .map((_, index) => index)
    .sort((a, b) => compareValues(items[a]?.value ?? 0, items[b]?.value ?? 0));
}

/** Returns a copy of the items, with those at the indexes dropped (flag `drop`). */
export function dropAt<T extends ScoredItem>(
  items: readonly T[],
  indexes: Iterable<number>,
): T[] {
  const dropped = new Set(indexes);

  return items.map((item, index) =>
    dropped.has(index) ? excludeFromTotal(withFlags(item, "drop")) : item,
  );
}

/**
 * The pool's die and a function to roll it again, for repeating modifiers (explode, re-roll and
 * unique). The callback returns `undefined` when the per-pool generated-roll budget is spent, so
 * handlers can stop while preserving the results rolled so far.
 *
 * @throws {EvaluationError} there's no die (e.g. on a group), or the die can only roll one value,
 *   so repeating would never change anything
 */
export function repeatableDie(
  { modifier, die, rollDie }: ModifierInput,
  action: string,
  hasItems = true,
): {
  die: ResolvedDie;
  rollDie: () => Generator<
    EvaluationDrawRequest,
    DieResult | undefined,
    number
  >;
} {
  if (!rollDie) {
    throw new EvaluationError(
      `The "${modifier.name}" modifier can only be used on a dice pool`,
    );
  }

  return {
    die: repeatablePoolDie({ modifier, die }, action, hasItems),
    rollDie,
  };
}

/** Validates the pool die independently of the draw callback used to repeat it. */
export function repeatablePoolDie(
  { modifier, die }: Pick<ModifierInput, "modifier" | "die">,
  action: string,
  hasItems: boolean,
): ResolvedDie {
  if (!die) {
    throw new EvaluationError(
      `The "${modifier.name}" modifier can only be used on a dice pool`,
    );
  }

  if (hasItems && die.min === die.max) {
    throw new EvaluationError(
      `Can't ${action} the die "${die.notation}", because it can only roll ${die.min}`,
    );
  }

  return die;
}

/**
 * The modifier's compare point, or `=` the pool die's min / max by default.
 *
 * @throws {EvaluationError} there's no compare point, and no die to take the default from
 */
export function comparePointOrDefault(
  {
    modifier,
    die,
  }: ModifierInput<
    | ExplodeMatchingBatchNode
    | ExplodeNode
    | ReRollNode
    | UniqueNode
    | CriticalSuccessNode
    | CriticalFailureNode
  >,
  end: "min" | "max",
): ComparePoint {
  if (modifier.comparePoint) {
    return modifier.comparePoint;
  }

  if (!die) {
    throw new EvaluationError(
      `The "${modifier.name}" modifier needs a compare point when there's no die`,
    );
  }

  return createComparePoint("=", die[end]);
}
