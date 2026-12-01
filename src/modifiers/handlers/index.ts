import type { ModifierHandler } from "../types.js";
import { criticalFailureHandler } from "./critical-failure.js";
import { criticalSuccessHandler } from "./critical-success.js";
import { dropHandler } from "./drop.js";
import { explodeHandler } from "./explode.js";
import { explodeMatchingBatchHandler } from "./explode-matching-batch.js";
import { keepHandler } from "./keep.js";
import { mapHandler } from "./map.js";
import { maxHandler } from "./max.js";
import { minHandler } from "./min.js";
import { reRollHandler } from "./re-roll.js";
import { sortHandler } from "./sort.js";
import { targetHandler } from "./target.js";
import { uniqueHandler } from "./unique.js";

export {
  criticalFailureHandler,
  criticalSuccessHandler,
  dropHandler,
  explodeHandler,
  explodeMatchingBatchHandler,
  keepHandler,
  mapHandler,
  maxHandler,
  minHandler,
  reRollHandler,
  sortHandler,
  targetHandler,
  uniqueHandler,
};

/** The built-in handlers, in execution order. The array, handlers, and their target arrays are frozen. */
export const builtInModifierHandlers: readonly ModifierHandler[] =
  Object.freeze(
    [
      minHandler,
      maxHandler,
      explodeMatchingBatchHandler,
      explodeHandler,
      reRollHandler,
      uniqueHandler,
      mapHandler,
      keepHandler,
      dropHandler,
      targetHandler,
      criticalSuccessHandler,
      criticalFailureHandler,
      sortHandler,
    ].map((handler) => {
      Object.freeze(handler.appliesTo);

      return Object.freeze(handler);
    }),
  );
