import type { TargetNode } from "../../ast/nodes.js";
import { validateMatchSize } from "../../ast/validation.js";
import { ValidationError } from "../../errors/ValidationError.js";
import {
  withFlags,
  withMatchingSet,
  withoutMatchingSetsForModifier,
} from "../../results/die-result.js";
import type { MatchingSetMembership } from "../../results/types.js";
import { matchesComparePoint } from "../compare-point.js";
import { findMatchingSets } from "../matching-sets.js";
import type { ModifierHandler } from "../types.js";

interface TargetAssignment {
  readonly contribution: number;
  readonly membership?: MatchingSetMembership;
}

/**
 * Counts weighted successes and failures, e.g. `>=8:2f<=2` or `>=6=10:2#2`.
 *
 * Later rules claim items before earlier rules. A matching rule claims complete sets of
 * included items with equal current values. Ordinary rules still score and flag excluded
 * items. Groups score their immediate members.
 *
 * Direct calls without a modifier index score items and retain their existing memberships.
 * Recording new memberships and clearing old ones requires the source modifier index.
 */
export const targetHandler: ModifierHandler<TargetNode> = {
  name: "target",
  order: 10,
  appliesTo: ["pool", "group"],
  apply(items, { modifier, modifierIndex }) {
    validateTargetRules(modifier);

    const assignments = new Map<number, TargetAssignment>();
    let setIndex = 0;

    for (
      let ruleIndex = modifier.rules.length - 1;
      ruleIndex >= 0;
      ruleIndex--
    ) {
      const { kind, amount, comparePoint, matchSize } =
        modifier.rules[ruleIndex];
      const contribution = (kind === "success" ? 1 : -1) * (amount ?? 1);
      if (matchSize === undefined) {
        const assignment = { contribution };
        for (const [index, item] of items.entries()) {
          if (
            !assignments.has(index) &&
            matchesComparePoint(comparePoint, item.value)
          ) {
            assignments.set(index, assignment);
          }
        }
        continue;
      }

      const available = [];
      const availableIndexes = [];
      for (const [index, item] of items.entries()) {
        if (!assignments.has(index)) {
          available.push(item);
          availableIndexes.push(index);
        }
      }

      for (const set of findMatchingSets(available, matchSize, comparePoint)) {
        const assignment: TargetAssignment =
          modifierIndex === undefined
            ? { contribution }
            : {
                contribution,
                membership: {
                  modifierIndex,
                  setIndex,
                  ruleIndex,
                  value: available[set[0]].value,
                },
              };
        for (const index of set) {
          assignments.set(availableIndexes[index], assignment);
        }
        setIndex++;
      }
    }

    return items.map((item, index) => {
      const assignment = assignments.get(index);
      const contribution = assignment?.contribution ?? 0;
      const retained =
        modifierIndex === undefined
          ? item
          : withoutMatchingSetsForModifier(item, modifierIndex);
      const scored = {
        ...retained,
        calculationValue: contribution,
        flags: item.flags.filter(
          (flag) => !["target-success", "target-failure"].includes(flag),
        ),
        matchingSets: retained.matchingSets?.length
          ? retained.matchingSets
          : undefined,
      };
      if (scored.matchingSets === undefined) {
        delete scored.matchingSets;
      }

      const flagged =
        contribution === 0
          ? scored
          : withFlags(
              scored,
              contribution > 0 ? "target-success" : "target-failure",
            );
      return assignment?.membership
        ? withMatchingSet(flagged, assignment.membership)
        : flagged;
    });
  },
};

/** Reject invalid rule options even on target nodes supplied directly by callers. */
export function validateTargetRules(modifier: TargetNode): void {
  for (const { amount, matchSize } of modifier.rules) {
    if (
      amount !== undefined &&
      (!Number.isInteger(amount) || amount < 1 || amount > 10)
    ) {
      throw new ValidationError(
        "A target amount must be an integer between 1 and 10",
      );
    }
    if (matchSize !== undefined) {
      validateMatchSize(matchSize);
    }
  }
}
