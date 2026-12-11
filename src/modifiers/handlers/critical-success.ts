import type { CriticalSuccessNode } from "../../ast/nodes.js";
import type { ModifierHandler } from "../types.js";
import { applyCriticalFlag } from "./critical.js";

/**
 * Flags rolls that meet the compare point (the die's max by default) as `critical-success`.
 * `cs#2` matches complete pairs, while `cs#` matches all occurrences of a repeated
 * value. Only included dice qualify for sets, based on their current values.
 * Set memberships are recorded when the source modifier index is available.
 *
 * Flags and memberships are presentational and leave values and totals intact.
 */
export const criticalSuccessHandler: ModifierHandler<CriticalSuccessNode> = {
  name: "critical-success",
  order: 11,
  appliesTo: ["pool"],
  apply(items, input) {
    return applyCriticalFlag(items, input, "critical-success", "max");
  },
};
