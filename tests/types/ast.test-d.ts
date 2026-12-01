import type {
  BuiltInDieName,
  ComparePoint,
  ComputedDropNode,
  ComputedKeepNode,
  ConditionalNode,
  DieNode,
  ExpressionNode,
  ExpressionNodeType,
  MapNode,
  MathFunctionName,
  ModifierName,
  ModifierNode,
  ModifierNodeOf,
  PoolNode,
  ReferenceNode,
  ReferenceNamespace,
} from "../../src/ast/nodes.js";
import {
  conditionReference,
  conditional,
  drop,
  explode,
  keep,
  map,
  paren,
  reference,
  reRoll,
  unique,
} from "../../src/ast/builders.js";
import type { ModifierHandlerOf } from "../../src/modifiers/types.js";
import type { ResultFlag } from "../../src/results/flags.js";
import type {
  ExpressionResult,
  ExpressionResultType,
  PoolResult,
} from "../../src/results/types.js";
import { accepts, assertType } from "./helpers.js";
import type { Equals } from "./helpers.js";

// the node and result unions share the same discriminators
assertType<
  Equals<
    ExpressionNodeType,
    | "number"
    | "pool"
    | "group"
    | "binary"
    | "comparison"
    | "unary"
    | "paren"
    | "function"
    | "conditional"
    | "reference"
  >
>();
assertType<Equals<ExpressionResultType, ExpressionNodeType>>();
assertType<Equals<ConditionalNode["trueBranch"], ExpressionNode | null>>();
assertType<Equals<ReturnType<typeof conditionReference>, ReferenceNode>>();
assertType<
  Equals<ReturnType<typeof conditionReference>, ReturnType<typeof reference>>
>();
assertType<Equals<ReferenceNamespace, "system" | "data">>();
assertType<Equals<ReferenceNode["type"], "reference">>();
accepts<ExpressionNode>(conditional(2, null, 4));
accepts<ExpressionNode>(conditional(2, conditionReference(), 4));
accepts<ExpressionNode>(reference("system", "character", "level"));
accepts<ExpressionNode>(reference("data", "character", "level"));
accepts<ComputedKeepNode>(
  // builder overloads preserve expression quantities without widening numeric keep nodes
  keep("h", paren(2)),
);
accepts<ComputedDropNode>(drop("l", paren(2)));

// every result points back at the node of the same type
assertType<
  Equals<
    Extract<ExpressionResult, { type: "pool" }>["node"],
    Extract<ExpressionNode, { type: "pool" }>
  >
>();

// the modifiers
assertType<
  Equals<
    ModifierName,
    | "explode"
    | "explode-matching-batch"
    | "target"
    | "drop"
    | "keep"
    | "re-roll"
    | "unique"
    | "critical-success"
    | "critical-failure"
    | "sort"
    | "max"
    | "min"
    | "map"
  >
>();
assertType<Equals<ModifierNodeOf<"keep">["end"], "h" | "l">>();
assertType<Equals<ModifierNodeOf<"map">, MapNode>>();
accepts<MapNode>(map(reference("system", "value")));
assertType<Equals<ModifierNodeOf<"explode">["limit"], number | undefined>>();
assertType<Equals<ModifierNodeOf<"explode">["amount"], number | undefined>>();
assertType<
  Equals<
    ModifierNodeOf<"explode-matching-batch">["failureComparePoint"],
    ComparePoint | undefined
  >
>();
assertType<Equals<ModifierNodeOf<"re-roll">["limit"], number | undefined>>();
assertType<Equals<ModifierNodeOf<"re-roll">["amount"], number | undefined>>();
assertType<Equals<ModifierNodeOf<"unique">["limit"], number | undefined>>();

explode({ limit: 3 });
explode({ amount: 3 });
reRoll({ limit: 1 });
reRoll({ amount: 3 });
unique({ once: true, limit: 1 });
// @ts-expect-error - limits are numeric
reRoll({ limit: "1" });
// @ts-expect-error - only explode and re-roll have amounts
unique({ amount: 2 });

// the 14 maths functions
assertType<
  Equals<
    MathFunctionName,
    | "abs"
    | "ceil"
    | "cos"
    | "exp"
    | "floor"
    | "log"
    | "round"
    | "sign"
    | "sin"
    | "sqrt"
    | "tan"
    | "pow"
    | "max"
    | "min"
    | "trunc"
  >
>();

// 14 semantic flags
accepts<ResultFlag>("explode");
// @ts-expect-error - symbols are presenter concerns, not flags
accepts<ResultFlag>("!");

// a pool's die is a reference to a registered factory, with expression args
assertType<
  Equals<BuiltInDieName, "standard" | "percentile" | "fudge" | "range" | "face">
>();
accepts<DieNode>({
  type: "die",
  name: "standard",
  args: [{ type: "number", value: 6 }],
});
accepts<DieNode>({ type: "die", name: "my-die", args: [] });
// @ts-expect-error - a die object isn't a die node
accepts<DieNode>({ min: 1, max: 6 });
// @ts-expect-error - args are expression nodes, not numbers
accepts<DieNode>({ type: "die", name: "standard", args: [6] });

// a literal pool
accepts<PoolNode>({
  type: "pool",
  qty: { type: "number", value: 4 },
  die: { type: "die", name: "standard", args: [{ type: "number", value: 6 }] },
  modifiers: [{ type: "modifier", name: "keep", end: "h", qty: 3 }],
  description: { text: "fire", style: "block" },
});

const numericKeepHandler: ModifierHandlerOf<"keep"> = {
  name: "keep",
  order: 0,
  appliesTo: ["pool"],
  apply(items, input) {
    accepts<number>(input.modifier.qty);
    return [...items];
  },
};
void numericKeepHandler;

// @ts-expect-error - descriptions are `inline` or `block`
accepts<PoolNode["description"]>({ text: "x", style: "multiline" });

// @ts-expect-error - modifiers are discriminated by name
accepts<ModifierNode>({ type: "modifier", name: "keep", direction: "a" });

// exhaustive narrowing
export function describeResult(result: ExpressionResult): string {
  switch (result.type) {
    case "number":
    case "binary":
    case "comparison":
    case "unary":
    case "paren":
    case "function":
    case "group":
    case "conditional":
    case "reference":
      return result.type;
    case "pool":
      accepts<PoolResult>(result);
      return result.die.notation;
    default:
      accepts<never>(result);
      return "";
  }
}
