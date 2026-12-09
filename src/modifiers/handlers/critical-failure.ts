import type { CriticalFailureNode } from "../../ast/nodes.js";
import type { ModifierHandler } from "../types.js";
import { applyCriticalFlag } from "./critical.js";

/**
 * `cf`, `cf<3`, `cf#2`: flags rolls that meet the compare point (the die's min by default)
 * as `critical-failure`. With `#size`, only complete sets of included dice with equal current
 * values qualify. Set memberships are recorded when the source modifier index is available.
 *
 * Flags and memberships are presentational and leave values and totals intact.
 */
export const criticalFailureHandler: ModifierHandler<CriticalFailureNode> = {
  name: "critical-failure",
  order: 12,
  appliesTo: ["pool"],
  apply(items, input) {
    return applyCriticalFlag(items, input, "critical-failure", "min");
  },
};
