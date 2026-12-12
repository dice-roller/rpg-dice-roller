import type { ExplodeNode, MatchSize, ReRollNode } from "../../ast/nodes.js";
import {
  normalizeModifierAmount,
  validateMatchSize,
} from "../../ast/validation.js";
import { EvaluationError } from "../../errors/EvaluationError.js";
import type { EvaluationDrawRequest } from "../../evaluator/EvaluationDrawRequest.js";
import { withoutMatchingSetsForModifier } from "../../results/die-result.js";
import type { MatchingSetMembership, ScoredItem } from "../../results/types.js";
import { findMatchingSets } from "../matching-sets.js";
import type { ModifierInput } from "../types.js";
import { comparePointOrDefault, repeatablePoolDie } from "./utils.js";

interface MatchEntry<T extends ScoredItem> {
  item: T;
  rootIndex: number;
  children: MatchEntry<T>[];
}

/**
 * Admit whole sets in draw order. Each handler attaches its children to the
 * output tree and returns the entries eligible for the next generation.
 */
export function* matchingGenerations<T extends ScoredItem>(
  items: readonly T[],
  input: ModifierInput<ExplodeNode | ReRollNode>,
  matchSize: MatchSize,
  iterations: number,
  attach: (
    parent: MatchEntry<T>,
    children: MatchEntry<T>[],
    root: MatchEntry<T>,
    membership?: MatchingSetMembership,
  ) => MatchEntry<T>[],
): Generator<EvaluationDrawRequest, MatchEntry<T>[], number> {
  validateMatchSize(matchSize);
  const { modifier, modifierIndex, rollBatch, ctx } = input;
  const amount = normalizeModifierAmount(modifier.amount) ?? 1;

  if (!rollBatch) {
    throw new EvaluationError(
      `The "${modifier.name}" modifier can only be used on a dice pool`,
    );
  }
  repeatablePoolDie(input, modifier.name, items.length > 0);

  const comparePoint = comparePointOrDefault(
    input,
    modifier.name === "explode" ? "max" : "min",
  );
  // A batch must fit both the pool's budget and a JavaScript array.
  const maxBatchSize = Math.min(ctx.limits.maxGeneratedRolls, 0xffff_ffff);
  const createEntry = (item: T, rootIndex: number): MatchEntry<T> => ({
    item:
      modifierIndex === undefined
        ? item
        : withoutMatchingSetsForModifier(item, modifierIndex),
    rootIndex,
    children: [],
  });
  const roots = items.map(createEntry);

  let generation = roots;
  let setIndex = 0;
  for (let depth = 0; depth < iterations && generation.length > 0; depth++) {
    const sets = findMatchingSets(
      generation.map(({ item }) => item),
      matchSize,
      comparePoint,
    );
    const nextGeneration: MatchEntry<T>[] = [];

    for (const set of sets) {
      if (amount > Math.floor(maxBatchSize / set.length)) {
        continue;
      }

      const batch = yield* rollBatch(set.length * amount);
      if (!batch) {
        continue;
      }

      const value = generation[set[0]].item.value;
      const membership =
        modifierIndex === undefined
          ? undefined
          : { modifierIndex, setIndex, value };
      let childIndex = 0;
      for (const index of set) {
        const parent = generation[index];
        const children: MatchEntry<T>[] = [];
        for (let i = 0; i < amount; i++) {
          children.push(
            createEntry(
              batch[childIndex++] as ScoredItem as T,
              parent.rootIndex,
            ),
          );
        }
        for (const entry of attach(
          parent,
          children,
          roots[parent.rootIndex],
          membership,
        )) {
          nextGeneration.push(entry);
        }
      }
      setIndex++;
    }
    generation = nextGeneration;
  }
  return roots;
}
