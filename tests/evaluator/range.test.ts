import {
  createComparePoint,
  createDie,
  createKeep,
  createNumber,
  createPool,
  createTarget,
  createUnary,
} from "../../src/ast/factory.js";
import { DieRegistry } from "../../src/dice/DieRegistry.js";
import { Evaluator } from "../../src/evaluator/Evaluator.js";
import { rangeResult } from "../../src/evaluator/range.js";
import { createRollContext } from "../../src/evaluator/RollContext.js";
import { ModifierRegistry } from "../../src/modifiers/ModifierRegistry.js";
import { Parser } from "../../src/parser/Parser.js";
import type { ExpressionResult, PoolResult } from "../../src/results/types.js";
import { Roll } from "../../src/Roll.js";

describe("result-tree ranges", () => {
  test.each([
    ["2d6+3", { min: 5, max: 15 }],
    ["10-d6", { min: 4, max: 9 }],
    ["d6*-2", { min: -12, max: -2 }],
    ["d6+d8", { min: 2, max: 14 }],
    ["d6*d6", { min: 1, max: 36 }],
    ["d6/2", { min: 0.5, max: 3 }],
    ["1/d6", { min: 0.17, max: 1 }],
    ["{d6,d8}", { min: 2, max: 14 }],
    ["2d6min4max5", { min: 8, max: 10 }],
    ["4d6=3", { min: 0, max: 4 }],
    ["3d6kh2", { min: 2, max: 12 }],
  ])("calculates attainable extrema for %s", (notation, expected) => {
    expect(new Roll(notation).minTotal).toBe(expected.min);
    expect(new Roll(notation).maxTotal).toBe(expected.max);
  });

  test.each([
    "d6/d{-1...1}",
    "d6%2",
    "d6^2",
    "sqrt(d6)",
    "(d6)d6",
    "d(d6)",
    "d((1) ? (6) : (8))",
    "{d6,d8}k1",
    "d6r<3",
  ])(
    "does not infer ranges for unsupported or unsafe expressions: %s",
    (notation) => {
      expect(rangeResult(new Roll(notation).result)).toBeUndefined();
    },
  );

  test("accepts deterministic computed and referenced parameters", () => {
    expect(rangeResult(new Roll("d(2+4)").result)).toEqual({ min: 1, max: 6 });
    expect(
      rangeResult(new Roll("d($sides)", { data: { sides: 6 } }).result),
    ).toEqual({ min: 1, max: 6 });
    expect(rangeResult(new Roll("d(sqrt(36))").result)).toEqual({
      min: 1,
      max: 6,
    });
    expect(rangeResult(new Roll("d(2>1)").result)).toEqual({ min: 1, max: 1 });
    expect(rangeResult(new Roll("d({2,3})").result)).toEqual({
      min: 1,
      max: 5,
    });
    const evaluator = new Evaluator({
      dice: new DieRegistry(),
      modifiers: new ModifierRegistry(),
    });
    const systemResult = evaluator.evaluate(
      new Parser().parse("d($$sides)"),
      createRollContext({ system: { sides: 6 } }),
    );

    expect(rangeResult(systemResult)).toBeUndefined();

    const unaryParameter = new Roll(
      createPool(
        createNumber(1),
        createDie("standard", [createUnary(createNumber(-6))]),
      ),
    );

    expect(rangeResult(unaryParameter.result)).toEqual({ min: 1, max: 6 });
    const pool = poolResult("d6");
    const inconsistentArgument = {
      ...pool,
      dieArgs: [new Roll("d6").result],
    } as PoolResult;

    expect(rangeResult(inconsistentArgument)).toBeUndefined();
  });

  test("rejects evaluated parameters that are not deterministic", () => {
    const evaluator = new Evaluator({
      dice: new DieRegistry(),
      modifiers: new ModifierRegistry(),
    });
    const systemReference = evaluator.evaluate(
      new Parser().parse("$$sides"),
      createRollContext({ system: { sides: 6 } }),
    );
    const parameterResults: ExpressionResult[] = [
      systemReference,
      new Roll("d6").result,
      new Roll("(1) ? (2) : (3)").result,
      new Roll("{d6}").result,
      new Roll("{1,2}kh1").result,
      new Roll("d6+1").result,
      new Roll("d6=3").result,
      new Roll("1=d6").result,
      new Roll(createUnary(new Roll("d6").expression)).result,
      new Roll("(d6)").result,
      new Roll("sqrt(d6)").result,
    ];
    const pool = poolResult("d6");

    for (const result of parameterResults) {
      expect(rangeResult({ ...pool, dieArgs: [result] })).toBeUndefined();
    }

    const number = new Roll("1").result;

    if (number.type !== "number") {
      throw new Error("Expected a number result");
    }

    expect(
      rangeResult({ ...number, value: Number.POSITIVE_INFINITY }),
    ).toBeUndefined();
    expect(
      rangeResult({
        ...pool,
        dieArgs: [{ ...number, value: Number.POSITIVE_INFINITY }],
      }),
    ).toBeUndefined();
  });

  test("uses built-in models despite registry overrides and custom snapshots otherwise", () => {
    const dice = new DieRegistry()
      .register("standard", () => ({
        faces: [10, 10],
        average: 10,
        roll: () => 10,
      }))
      .register("custom", () => ({
        min: 2,
        max: 8,
        roll: () => 5,
      }));
    const standard = new Roll("d6", { dice });
    const customNode = createPool(createNumber(2), createDie("custom"));
    const custom = new Roll(customNode, { dice });

    expect(standard.total).toBe(10);
    expect(standard.minTotal).toBe(1);
    expect(standard.maxTotal).toBe(6);
    expect(custom.minTotal).toBe(4);
    expect(custom.maxTotal).toBe(16);
    expect(rangeResult(customPool("standard", [0]))).toBeUndefined();
    expect(rangeResult(customPool("custom", [1], true))).toBeUndefined();
    expect(rangeResult(customPool("custom", [1], true, 2))).toEqual({
      min: 2,
      max: 2,
    });
    expect(rangeResult(customPool("standard", [0], true, 2))).toBeUndefined();
    expect(rangeResult(customPool("face", [], true))).toBeUndefined();
    expect(rangeResult(customPool("face", []))).toBeUndefined();
    expect(rangeResult(customPool("percentile", [1]))).toBeUndefined();
    expect(rangeResult(customPool("fudge", [3]))).toBeUndefined();
    expect(rangeResult(customPool("range", [4, 1]))).toBeUndefined();

    const targetPool = new Roll(
      createPool(createNumber(1), createDie("custom"), [
        createTarget(createComparePoint(">=", 3)),
      ]),
      {
        dice: new DieRegistry().register("custom", () => ({
          min: 1,
          max: 6,
          roll: () => 3,
        })),
      },
    );

    expect(rangeResult(targetPool.result)).toBeUndefined();

    const valid = poolResult("d(6)kh1");
    const mismatched = {
      ...valid,
      node: {
        ...valid.node,
        die: { ...valid.node.die, args: [] },
      },
    } as PoolResult;

    expect(rangeResult(mismatched)).toBeUndefined();
    const unaryParameter = new Roll(
      createPool(
        createNumber(2),
        createDie("standard", [createUnary(createNumber(-2))]),
        [createKeep("h", 1)],
      ),
    ).result;

    expect(rangeResult(unaryParameter)).toEqual({ min: 1, max: 2 });
  });

  test("handles empty pools and rejects invalid result-tree values", () => {
    expect(rangeResult(new Roll("(0)d6").result)).toEqual({ min: 0, max: 0 });
    expect(rangeResult(new Roll("1/0").result)).toBeUndefined();
    expect(
      rangeResult(
        new Roll(createUnary(new Roll("sqrt(d6)").expression)).result,
      ),
    ).toBeUndefined();

    const result = poolResult("d6");
    expect(
      rangeResult({
        ...result,
        qty: { ...result.qty, value: -1 },
      }),
    ).toBeUndefined();
  });
});

function poolResult(notation: string): PoolResult {
  const result = new Roll(notation).result;

  if (result.type !== "pool") {
    throw new Error(`Expected a pool result for ${notation}`);
  }

  return result;
}

function customPool(
  name: string,
  args: readonly number[],
  keep = false,
  keepCount = 1,
): PoolResult {
  const dice = new DieRegistry().register(name, () => ({
    min: 1,
    max: 1,
    roll: () => 1,
  }));
  const node = createPool(
    createNumber(keep ? 2 : 1),
    createDie(name, args.map(createNumber)),
    keep ? [createKeep("h", keepCount)] : [],
  );
  const result = new Roll(node, { dice }).result;

  if (result.type !== "pool") {
    throw new Error(`Expected a pool result for ${name}`);
  }

  return result;
}
