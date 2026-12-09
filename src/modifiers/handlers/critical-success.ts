import type { CriticalSuccessNode } from "../../ast/nodes.js";
import type { ModifierHandler } from "../types.js";
import { applyCriticalFlag } from "./critical.js";

/**
 * `cs`, `cs>18`, `cs#2`: flags rolls that meet the compare point (the die's max by default)
 * as `critical-success`. With `#size`, only complete sets of included dice with equal current
 * values qualify. Set memberships are recorded when the source modifier index is available.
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
