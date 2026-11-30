import {
  createComparePoint,
  createDie,
  createKeep,
  createNumber,
  createPool,
  createTarget,
  createUnary,
} from "../../src/ast/factory.js";
import type { TargetNode } from "../../src/ast/nodes.js";
import { DieRegistry } from "../../src/dice/DieRegistry.js";
import { Evaluator } from "../../src/evaluator/Evaluator.js";
import { createRollContext } from "../../src/evaluator/RollContext.js";
import type { DieDistribution } from "../../src/evaluator/distribution.js";
import {
  applyPoolModifierModel,
  clampDieValue,
  dieDistribution,
  distributionAverage,
  distributionRange,
  poolKeepDropModel,
  poolModifierModel,
  retainedSumStatistics,
} from "../../src/evaluator/distribution.js";
import type { PoolResult } from "../../src/results/types.js";
import { Roll } from "../../src/Roll.js";
import { ModifierRegistry } from "../../src/modifiers/ModifierRegistry.js";
import { Parser } from "../../src/parser/Parser.js";

describe("default die distributions", () => {
  test.each<[string, number[]]>([
    ["d4", [1, 2, 3, 4]],
    ["d%", Array.from({ length: 100 }, (_, index) => index + 1)],
    ["dF", [-1, 0, 1]],
    ["dF.1", [-1, 0, 0, 0, 0, 1]],
    ["dF.2", [-1, 0, 1]],
    ["d{-2...2}", [-2, -1, 0, 1, 2]],
    ["d{1,1,6}", [1, 1, 6]],
  ])("models %s from its source arguments", (notation, faces) => {
    const distribution = dieDistribution(poolResult(notation));

    expect(distribution?.values).toEqual(
      [...new Set(faces)].map((value) => ({
        value,
        weight: faces.filter((face) => face === value).length,
      })),
    );
    expect(distribution?.totalWeight).toBe(faces.length);
  });

  test("rejects unknown, random, mismatched and invalid source arguments", () => {
    const valid = poolResult("d6");
    const mismatched = {
      ...valid,
      node: {
        ...valid.node,
        die: { ...valid.node.die, args: [] },
      },
    } as PoolResult;

    expect(dieDistribution(poolResult("d(d6)"))).toBeUndefined();
    expect(dieDistribution(mismatched)).toBeUndefined();
    expect(dieDistribution(customPool("custom", []))).toBeUndefined();
    expect(dieDistribution(customPool("standard", [0]))).toBeUndefined();
    expect(dieDistribution(customPool("standard", [10_001]))).toBeUndefined();
    expect(dieDistribution(customPool("percentile", [1]))).toBeUndefined();
    expect(dieDistribution(customPool("fudge", [3]))).toBeUndefined();
    expect(dieDistribution(customPool("fudge", [1, 2]))).toBeUndefined();
    expect(dieDistribution(customPool("range", [2]))).toBeUndefined();
    expect(dieDistribution(customPool("range", [2, 1]))).toBeUndefined();
    expect(dieDistribution(customPool("range", [0, 10_000]))).toBeUndefined();
    expect(dieDistribution(customPool("face", []))).toBeUndefined();
  });

  test("accepts deterministic computed die arguments only", () => {
    expect(dieDistribution(poolResult("d(2+4)"))?.totalWeight).toBe(6);
    const unaryParameter = new Roll(
      createPool(
        createNumber(1),
        createDie("standard", [createUnary(createNumber(-2))]),
      ),
    ).result;

    expect(unaryParameter.type).toBe("pool");
    expect(dieDistribution(unaryParameter as PoolResult)?.totalWeight).toBe(2);
    expect(dieDistribution(poolResult("d({2,3})"))?.totalWeight).toBe(5);
    expect(dieDistribution(poolResult("d(sqrt(36))"))?.totalWeight).toBe(6);
    expect(
      dieDistribution(poolResult("d($sides)", { data: { sides: 6 } }))
        ?.totalWeight,
    ).toBe(6);

    const evaluator = new Evaluator({
      dice: new DieRegistry(),
      modifiers: new ModifierRegistry(),
    });
    const systemResult = evaluator.evaluate(
      new Parser().parse("d($$sides)"),
      createRollContext({ system: { sides: 6 } }),
    );

    expect(systemResult.type).toBe("pool");
    expect(dieDistribution(systemResult as PoolResult)).toBeUndefined();
  });
});

describe("standalone keep and drop models", () => {
  test.each<
    [
      string,
      { quantity: number; retainedCount: number; retainedEnd: "h" | "l" },
    ]
  >([
    ["3d6kh2", { quantity: 3, retainedCount: 2, retainedEnd: "h" }],
    ["3d6kl2", { quantity: 3, retainedCount: 2, retainedEnd: "l" }],
    ["3d6dh1", { quantity: 3, retainedCount: 2, retainedEnd: "l" }],
    ["3d6dl1", { quantity: 3, retainedCount: 2, retainedEnd: "h" }],
    ["3d6kh4", { quantity: 3, retainedCount: 3, retainedEnd: "h" }],
    ["3d6kh(1+1)", { quantity: 3, retainedCount: 2, retainedEnd: "h" }],
  ])("recognizes %s", (notation, model) => {
    expect(poolKeepDropModel(poolResult(notation))).toEqual(model);
  });

  test("rejects unsupported, ambiguous and non-deterministic models", () => {
    const normal = poolResult("3d6kh1");
    const badQuantity = {
      ...normal,
      qty: { ...normal.qty, value: -1 },
    } as PoolResult;
    const multipleModifiers = poolResult("3d6kh1kl1");
    const randomModifier = poolResult("3d6kh(d2)");
    const missingComputedArgument = {
      ...poolResult("3d6kh(1+1)"),
      modifierArguments: undefined,
    } as PoolResult;
    const invalidModifierQuantity = {
      ...normal,
      node: {
        ...normal.node,
        modifiers: [createKeep("h", -1)],
      },
    } as PoolResult;

    expect(poolKeepDropModel(badQuantity)).toBeUndefined();
    expect(poolKeepDropModel(multipleModifiers)).toBeUndefined();
    expect(poolKeepDropModel(randomModifier)).toBeUndefined();
    expect(poolKeepDropModel(missingComputedArgument)).toBeUndefined();
    expect(poolKeepDropModel(invalidModifierQuantity)).toBeUndefined();
  });

  test("recognizes zero retained dice in a constructed result", () => {
    const result = poolResult("3d6kh1");
    const zeroKeep = {
      ...result,
      node: {
        ...result.node,
        modifiers: [createKeep("h", 0)],
      },
    } as PoolResult;

    expect(poolKeepDropModel(zeroKeep)).toEqual({
      quantity: 3,
      retainedCount: 0,
      retainedEnd: "h",
    });
  });
});

describe("retained order statistics", () => {
  const twoFaces: DieDistribution = {
    values: [
      { value: 1, weight: 1 },
      { value: 6, weight: 1 },
    ],
    totalWeight: 2,
  };

  test("handles both directions, duplicate weights, and boundary counts", () => {
    expect(retainedSumStatistics(twoFaces, 2, 1, "h")).toMatchObject({
      min: 1,
      max: 6,
    });
    expect(retainedSumStatistics(twoFaces, 2, 1, "l")).toMatchObject({
      min: 1,
      max: 6,
    });
    expect(retainedSumStatistics(twoFaces, 2, 0, "h")).toEqual({
      min: 0,
      max: 0,
      average: 0,
    });
    expect(
      retainedSumStatistics(
        {
          values: [
            { value: 2, weight: 3 },
            { value: 5, weight: 1 },
          ],
          totalWeight: 4,
        },
        2,
        2,
        "h",
      )?.average,
    ).toBe(5.5);
  });

  test("returns unavailable for invalid or impractical distributions", () => {
    const empty: DieDistribution = { values: [], totalWeight: 0 };
    const invalidWeight: DieDistribution = {
      values: [{ value: 1, weight: 1 }],
      totalWeight: Number.POSITIVE_INFINITY,
    };

    expect(retainedSumStatistics(twoFaces, -1, 1, "h")).toBeUndefined();
    expect(retainedSumStatistics(twoFaces, 2, 3, "h")).toBeUndefined();
    expect(retainedSumStatistics(empty, 2, 1, "h")).toBeUndefined();
    expect(retainedSumStatistics(invalidWeight, 2, 1, "h")).toBeUndefined();
    expect(retainedSumStatistics(twoFaces, 250_001, 1, "h")).toBeUndefined();
    expect(
      retainedSumStatistics(
        { values: [{ value: Number.MAX_VALUE, weight: 1 }], totalWeight: 1 },
        2,
        2,
        "h",
      ),
    ).toBeUndefined();
    const invalidTail: DieDistribution = {
      values: [
        { value: 1, weight: 1 },
        { value: 2, weight: Number.NaN },
      ],
      totalWeight: 2,
    };

    expect(retainedSumStatistics(invalidTail, 2, 1, "h")).toBeUndefined();
    expect(
      retainedSumStatistics(
        {
          ...invalidTail,
          values: [
            { value: 1, weight: Number.NaN },
            { value: 2, weight: 1 },
          ],
        },
        2,
        1,
        "l",
      ),
    ).toBeUndefined();
  });

  test("handles zero and certain binomial tails", () => {
    expect(
      retainedSumStatistics(
        {
          values: [
            { value: 1, weight: 1 },
            { value: 2, weight: 0 },
          ],
          totalWeight: 1,
        },
        1,
        1,
        "h",
      )?.average,
    ).toBe(1);
    expect(
      retainedSumStatistics(
        {
          values: [
            { value: 1, weight: 0 },
            { value: 2, weight: 1 },
          ],
          totalWeight: 1,
        },
        1,
        1,
        "h",
      )?.average,
    ).toBe(2);
    expect(retainedSumStatistics(twoFaces, 3, 1, "h")?.average).toBeCloseTo(
      5.375,
    );
  });
});

describe("simple pool modifier models", () => {
  test("accepts score-preserving and valid score modifiers", () => {
    expect(
      poolModifierModel([
        { type: "modifier", name: "sort", direction: "a" },
        { type: "modifier", name: "critical-success" },
        { type: "modifier", name: "critical-failure" },
      ]),
    ).toEqual({});
    expect(
      poolModifierModel([
        { type: "modifier", name: "min", value: 2 },
        { type: "modifier", name: "max", value: 5 },
      ]),
    ).toEqual({ minimum: 2, maximum: 5 });
    expect(
      poolModifierModel([
        createTarget([
          { kind: "success", comparePoint: createComparePoint(">=", 4) },
        ]),
      ]),
    ).toMatchObject({ target: { name: "target" } });
  });

  test("rejects duplicate, invalid and unsupported modifiers", () => {
    expect(
      poolModifierModel([
        { type: "modifier", name: "min", value: 2 },
        { type: "modifier", name: "min", value: 3 },
      ]),
    ).toBeUndefined();
    expect(
      poolModifierModel([{ type: "modifier", name: "min", value: Infinity }]),
    ).toBeUndefined();
    expect(
      poolModifierModel([{ type: "modifier", name: "max", value: NaN }]),
    ).toBeUndefined();
    expect(
      poolModifierModel([
        {
          type: "modifier",
          name: "target",
          rules: [
            {
              kind: "success",
              comparePoint: { operator: "invalid", value: 3 },
            },
          ],
        } as unknown as TargetNode,
      ]),
    ).toBeUndefined();
    expect(
      poolModifierModel([
        createTarget([
          {
            kind: "success",
            comparePoint: createComparePoint("=", 3),
            amount: 11,
          },
        ]),
      ]),
    ).toBeUndefined();
    expect(
      poolModifierModel([{ type: "modifier", name: "re-roll", once: true }]),
    ).toBeUndefined();
  });

  test("applies clamp and target scoring for every comparison operator", () => {
    const distribution = dieDistribution(poolResult("d6"));

    if (distribution === undefined) {
      throw new Error("Expected a standard distribution");
    }

    const operators = ["=", "!=", "<>", "<", ">", "<=", ">="] as const;

    for (const operator of operators) {
      const target = createTarget([
        {
          kind: "success",
          comparePoint: createComparePoint(operator, 3),
          amount: 2,
        },
        {
          kind: "failure",
          comparePoint: createComparePoint("=", 3),
        },
      ]);
      const model = poolModifierModel([target]);

      expect(model).toBeDefined();
      expect(applyPoolModifierModel(distribution, model!)).toBeDefined();
    }

    const nonFinite = {
      ...distribution,
      values: [{ value: Number.POSITIVE_INFINITY, weight: 1 }],
    };
    const invalidTarget = {
      type: "modifier",
      name: "target",
      rules: [
        {
          kind: "success",
          comparePoint: { operator: "invalid", value: 1 },
        },
      ],
    } as unknown as TargetNode;

    expect(
      applyPoolModifierModel(nonFinite, { target: invalidTarget }),
    ).toBeUndefined();
    expect(clampDieValue(1, { minimum: 2, maximum: 5 })).toBe(2);
    expect(clampDieValue(6, { minimum: 2, maximum: 5 })).toBe(5);
    expect(clampDieValue(3, { minimum: 2, maximum: 5 })).toBe(3);
  });

  test("summarizes empty, finite and non-finite distributions", () => {
    expect(distributionAverage({ values: [], totalWeight: 0 })).toBeUndefined();
    expect(
      distributionAverage({
        values: [{ value: 0, weight: 1 }],
        totalWeight: 1,
      }),
    ).toBe(0);
    expect(
      distributionAverage({
        values: [{ value: Number.POSITIVE_INFINITY, weight: 1 }],
        totalWeight: 1,
      }),
    ).toBeUndefined();
    expect(distributionRange({ values: [], totalWeight: 0 })).toBeUndefined();
    expect(
      distributionRange({ values: [{ value: 2, weight: 1 }], totalWeight: 1 }),
    ).toEqual({
      min: 2,
      max: 2,
    });
    expect(
      distributionRange({
        values: [{ value: Number.NaN, weight: 1 }],
        totalWeight: 1,
      }),
    ).toBeUndefined();
  });
});

function poolResult(
  notation: string,
  options?: ConstructorParameters<typeof Roll>[1],
): PoolResult {
  const result = new Roll(notation, options).result;

  if (result.type !== "pool") {
    throw new Error(`Expected a pool result for ${notation}`);
  }

  return result;
}

function customPool(name: string, args: readonly number[]): PoolResult {
  const dice = new DieRegistry().register(name, () => ({
    min: 1,
    max: 1,
    roll: () => 1,
  }));
  const node = createPool(
    createNumber(1),
    createDie(name, args.map(createNumber)),
  );
  const result = new Roll(node, { dice }).result;

  if (result.type !== "pool") {
    throw new Error(`Expected a pool result for ${name}`);
  }

  return result;
}
