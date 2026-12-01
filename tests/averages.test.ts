import {
  createDie,
  createGroup,
  createKeep,
  createMax,
  createMin,
  createNumber,
  createPool,
  createSort,
  createUnary,
} from "../src/ast/factory.js";
import { DieRegistry } from "../src/dice/DieRegistry.js";
import { averageResult } from "../src/evaluator/average.js";
import { Roll, Roller } from "../src/index.js";
import { ModifierRegistry } from "../src/modifiers/ModifierRegistry.js";
import { keepHandler } from "../src/modifiers/handlers/keep.js";
import { minHandler } from "../src/modifiers/handlers/min.js";
import { RollSettings } from "../src/RollSettings.js";

describe("roll averages", () => {
  test.each([
    ["2d6+3", 5, 15],
    ["d6+d8", 2, 14],
  ])("calculates exact extrema for %s", (notation, minTotal, maxTotal) => {
    const roll = new Roll(notation);

    expect(roll.minTotal).toBe(minTotal);
    expect(roll.maxTotal).toBe(maxTotal);
  });

  test("random comparisons have unavailable statistics without extra draws", () => {
    const settings = new RollSettings();
    const integer = jest
      .spyOn(settings.generator, "integer")
      .mockReturnValue(4);
    const roll = new Roll("(d6)>3", settings);

    expect(roll.total).toBe(1);
    expect(roll.minTotal).toBeNull();
    expect(roll.maxTotal).toBeNull();
    expect(roll.averageTotal).toBeNull();
    expect(integer).toHaveBeenCalledTimes(1);
  });

  test("comparison operands with modifiers have unavailable averages", () => {
    const settings = new RollSettings();
    const integer = jest
      .spyOn(settings.generator, "integer")
      .mockReturnValue(4);
    const roll = new Roll("(d6kh1)>3", settings);

    expect(averageResult(roll.result)).toBeUndefined();
    expect(roll.averageTotal).toBeNull();
    expect(integer).toHaveBeenCalledTimes(1);
  });

  test.each(["2d6map($$value * $$value)", "{d6}map($$value * 2)"])(
    "does not estimate mapped outcomes for %s",
    (notation) => {
      const roll = new Roll(notation);

      expect(roll.minTotal).toBeNull();
      expect(roll.maxTotal).toBeNull();
      expect(roll.averageTotal).toBeNull();
    },
  );

  test("rejects malformed or non-finite cached result values", () => {
    const pool = new Roll("d6").result;

    if (pool.type !== "pool") {
      throw new Error("Expected a pool result");
    }

    expect(
      averageResult({
        ...pool,
        qty: { ...pool.qty, value: -1 },
      }),
    ).toBeUndefined();
    expect(
      averageResult({
        ...pool,
        dieArgs: [{ ...pool.dieArgs[0], value: Number.NaN }],
      }),
    ).toBeUndefined();

    const keepDrop = new Roll("2d6kh1").result;

    if (keepDrop.type !== "pool") {
      throw new Error("Expected a keep/drop pool result");
    }

    expect(
      averageResult({
        ...keepDrop,
        node: {
          ...keepDrop.node,
          die: { ...keepDrop.node.die, args: [] },
        },
      }),
    ).toBeUndefined();
    expect(
      averageResult({
        ...keepDrop,
        dieArgs: [{ ...keepDrop.dieArgs[0], value: Number.NaN }],
      }),
    ).toBeUndefined();
  });

  test("random modifier quantities have unavailable statistics", () => {
    const settings = new RollSettings();
    const integer = jest
      .spyOn(settings.generator, "integer")
      .mockReturnValue(3);
    const roll = new Roll("3d6kh(d4)", settings);

    expect(roll.total).toBe(9);
    expect(roll.minTotal).toBeNull();
    expect(roll.maxTotal).toBeNull();
    expect(roll.averageTotal).toBeNull();
    expect(integer).toHaveBeenCalledTimes(4);
  });

  test("conditionals nested in comparisons have unavailable averages", () => {
    const settings = new RollSettings();
    const integer = jest
      .spyOn(settings.generator, "integer")
      .mockReturnValue(4);
    const roll = new Roll("((d6) ? (4) : (0))>3", settings);

    expect(roll.averageTotal).toBeNull();
    expect(integer).toHaveBeenCalledTimes(1);
  });

  test("conditional totals do not establish bounds or statistical averages", () => {
    const settings = new RollSettings();
    const integer = jest
      .spyOn(settings.generator, "integer")
      .mockReturnValue(3);
    const roll = new Roll("(d6=3) ? (100) : (0)", settings);
    expect(roll.total).toBe(100);
    expect(roll.minTotal).toBeNull();
    expect(roll.maxTotal).toBeNull();
    expect(roll.averageTotal).toBeNull();
    expect(integer).toHaveBeenCalledTimes(1);
  });

  test("averageResult rejects conditional results", () => {
    const settings = new RollSettings();
    const integer = jest
      .spyOn(settings.generator, "integer")
      .mockReturnValue(3);
    const roll = new Roll("(d6=3) ? (100) : (0)", settings);

    expect(averageResult(roll.result)).toBeUndefined();
    expect(integer).toHaveBeenCalledTimes(1);
  });

  test("averageResult rejects system references and nonlinear unary operands", () => {
    const dataReference = new Roll("$value", { data: { value: 2 } }).result;

    if (dataReference.type !== "reference") {
      throw new Error("Expected a data reference result");
    }

    expect(
      averageResult({
        ...dataReference,
        node: { ...dataReference.node, namespace: "system" },
      }),
    ).toBeUndefined();
    expect(
      averageResult(
        new Roll(createUnary(new Roll("sqrt(d6)").expression)).result,
      ),
    ).toBeUndefined();
  });

  test("mode-specific checks bind their own values without drawing", () => {
    const settings = new RollSettings();
    const integer = jest
      .spyOn(settings.generator, "integer")
      .mockReturnValue(3);
    const roll = new Roll("(d6) ? ($$condition*2) : (0)", settings);
    expect(roll.total).toBe(6);
    expect(roll.minTotal).toBeNull();
    expect(roll.maxTotal).toBeNull();
    expect(roll.averageTotal).toBeNull();
    expect(integer).toHaveBeenCalledTimes(1);
  });

  test.each([
    "2d6+((d6) ? ($$condition) : (2))",
    "((d6) ?: (1))d6",
    "1d((d6) ?: (2))",
    "(0) ? (d6) : (2d6)",
  ])("returns null for conditional statistics in %s", (notation) => {
    const settings = new RollSettings();
    const integer = jest
      .spyOn(settings.generator, "integer")
      .mockReturnValue(2);
    const roll = new Roll(notation, settings);
    const count = integer.mock.calls.length;
    expect(roll.minTotal).toBeNull();
    expect(roll.maxTotal).toBeNull();
    expect(roll.averageTotal).toBeNull();
    expect(integer).toHaveBeenCalledTimes(count);
  });
  test.each([
    ["standard", "3d6", 10.5],
    ["percentile", "2d%", 101],
    ["default fudge", "4dF", 0],
    ["one non-blank fudge", "4dF.1", 0],
    ["two non-blank fudge", "4dF.2", 0],
    ["integer range", "3d{-2...3}", 1.5],
    ["colon range", "2d{0:9}", 9],
    ["stepped range", "2d{4:3:8}", 11],
    ["descending range", "2d{8:-2:4}", 12],
    ["fractional range", "2d{1.5:4}", 5],
    ["fractional step", "2d{0:0.1:0.3}", 0.3],
    ["uneven faces", "3d{1,2,6}", 9],
    ["weighted faces", "3d{1,1,6}", 8],
    ["negative and fractional faces", "4d{-2,-2,0.5,6}", 2.5],
    ["single face", "3d{5}", 15],
    ["single-value range", "2d{4:4}", 8],
    ["all-zero weighted faces", "2d{0,0}", 0],
  ])("uses the die average for %s dice", (_, notation, expected) => {
    expect(new Roll(notation).averageTotal).toBeCloseTo(expected, 12);
  });

  test.each([
    ["d{1,1,6}", 8 / 3],
    ["3d{1,1,6}+2d6-1", 14],
    ["-1*(3d{1,1,6}+2)*2", -20],
    ["{3d{1,1,6},2d6}+1", 16],
    ["2+3*4", 14],
    ["(2+1)d{1,1,6}", 8],
    ["d6*d8", 15.75],
    ["d6*-2", -7],
    ["10-d6", 6.5],
    ["d6/2", 1.75],
    ["(d6+2)/2", 2.75],
    ["d(2+4)", 3.5],
  ])("evaluates %s using unrounded pool averages", (notation, expected) => {
    expect(new Roll(notation).averageTotal).toBeCloseTo(expected, 12);
  });

  test("uses deterministic data references as die parameters", () => {
    expect(new Roll("d($sides)", { data: { sides: 6 } }).averageTotal).toBe(
      3.5,
    );
  });

  test.each(["d6/d4", "1/d6", "d6/0", "d6%2", "d6^2"])(
    "returns null when the expectation is not established for %s",
    (notation) => {
      expect(new Roll(notation).averageTotal).toBeNull();
    },
  );

  test.each(["abs(0-3d{1,1,6})", "min(3d{1,1,6},10)"])(
    "does not substitute averages into nonlinear function %s",
    (notation) => {
      expect(new Roll(notation).averageTotal).toBeNull();
    },
  );

  test("uses die averages inside a unary AST node", () => {
    const expression = new Roll("3d{1,1,6}").expression;

    expect(new Roll(createUnary(expression)).averageTotal).toBe(-8);
  });

  test.each(["range", "face"] as const)(
    "honours a custom %s die's average override",
    (kind) => {
      const dice = new DieRegistry().register("custom", () => ({
        ...(kind === "range" ? { min: 1, max: 10 } : { faces: [1, 1, 10] }),
        expected: 7,
        average(this: { expected: number }) {
          return this.expected;
        },
      }));
      const node = createPool(createNumber(3), createDie("custom"));

      expect(new Roll(node, { dice }).averageTotal).toBe(21);
    },
  );

  test("uses a custom average when min/max modifiers leave its bounds unchanged", () => {
    const dice = new DieRegistry().register("custom", () => ({
      min: 1,
      max: 6,
      average: () => 3.5,
      roll: () => 1,
    }));
    const node = createPool(createNumber(2), createDie("custom"), [
      createMin(1),
      createMax(6),
    ]);

    expect(new Roll(node, { dice }).averageTotal).toBe(7);
  });

  test("returns zero for keeping no dice", () => {
    const node = createPool(
      createNumber(2),
      createDie("standard", [createNumber(6)]),
      [createKeep("h", 0)],
    );

    expect(new Roll(node).averageTotal).toBe(0);
  });

  test("rejects random die parameters in keep/drop averages", () => {
    expect(new Roll("2d(d6)kh1").averageTotal).toBeNull();
  });

  test("rejects non-finite sums from custom average declarations", () => {
    const dice = new DieRegistry()
      .register("positive", () => ({
        min: 0,
        max: 1,
        average: 0.5,
        roll: () => 1,
      }))
      .register("negative", () => ({
        min: -1,
        max: 0,
        average: -0.5,
        roll: () => -1,
      }));
    const node = createGroup([
      createPool(createNumber(1), createDie("positive")),
      createPool(createNumber(1), createDie("negative")),
    ]);
    const result = new Roll(node, { dice }).result;

    if (result.type !== "group") {
      throw new Error("Expected a group result");
    }

    const members = result.members.map((member, index) => {
      if (member.result.type !== "pool") {
        throw new Error("Expected a pool member");
      }

      return {
        ...member,
        result: {
          ...member.result,
          die: {
            ...member.result.die,
            average:
              index === 0 ? Number.POSITIVE_INFINITY : Number.NEGATIVE_INFINITY,
          },
        },
      };
    });

    expect(averageResult({ ...result, members })).toBeUndefined();
  });

  test("uses the default built-in average when its factory is overridden", () => {
    const dice = new DieRegistry().register("standard", () => ({
      faces: [10, 10],
      average: 10,
      roll: () => 10,
    }));
    const roll = new Roll("d6", { dice });

    expect(roll.total).toBe(10);
    expect(roll.averageTotal).toBe(3.5);
  });

  test("uses default built-in target statistics when its factory is overridden", () => {
    const dice = new DieRegistry().register("standard", () => ({
      faces: [10, 10],
      average: 10,
      roll: () => 10,
    }));
    const roll = new Roll("d6=3", { dice });

    expect(roll.total).toBe(0);
    expect(roll.minTotal).toBe(0);
    expect(roll.maxTotal).toBe(1);
    expect(roll.averageTotal).toBeCloseTo(1 / 6, 12);
  });

  test("preserves custom die statistics through a score-preserving sort", () => {
    const dice = new DieRegistry().register("custom", () => ({
      faces: [1, 10],
      average: 5.5,
      roll: () => 1,
    }));
    const node = createPool(createNumber(2), createDie("custom"), [
      createSort("a"),
    ]);
    const roll = new Roll(node, { dice });

    expect(roll.minTotal).toBe(2);
    expect(roll.maxTotal).toBe(20);
    expect(roll.averageTotal).toBe(11);
  });

  test("returns unavailable averages when a modifier needs an unknown distribution", () => {
    const dice = new DieRegistry().register("custom", () => ({
      min: 1,
      max: 6,
      average: 3.5,
      roll: () => 3,
    }));
    const node = createPool(createNumber(1), createDie("custom"), [
      createMin(3),
    ]);
    const roll = new Roll(node, { dice });

    expect(roll.total).toBe(3);
    expect(roll.averageTotal).toBeNull();
  });

  test.each([
    ["4d6=3", 0, 4, 2 / 3],
    ["2d{1,1,6}=1", 0, 2, 4 / 3],
    ["d6>=4:2f<=2", -1, 2, 2 / 3],
    ["d6>=4:2f>=5:3", -3, 2, -2 / 3],
    ["d6min3=3", 0, 1, 0.5],
    ["d6>3", 0, 1, 0.5],
    ["3d{1,1,6}min3", 9, 18, 12],
    ["d6max3", 1, 3, 2.5],
    ["d6cs>4cf<2s", 1, 6, 3.5],
  ])(
    "calculates supported modifier statistics for %s",
    (notation, min, max, average) => {
      const roll = new Roll(notation);

      expect(roll.minTotal).toBe(min);
      expect(roll.maxTotal).toBe(max);
      expect(roll.averageTotal).toBeCloseTo(average, 10);
    },
  );

  test("uses default built-in statistics when a modifier handler is replaced", () => {
    const modifiers = new ModifierRegistry().register({
      ...minHandler,
      apply(items) {
        return [...items];
      },
    });
    const settings = new RollSettings({ modifiers });
    jest.spyOn(settings.generator, "integer").mockReturnValue(1);
    const roll = new Roll("d6min4", settings);

    expect(roll.total).toBe(1);
    expect(roll.minTotal).toBe(4);
    expect(roll.maxTotal).toBe(6);
    expect(roll.averageTotal).toBeCloseTo(4.5, 12);
  });

  test("uses default modifier statistics after the registry changes", () => {
    const settings = new RollSettings();
    jest.spyOn(settings.generator, "integer").mockReturnValue(1);
    const roll = new Roll("d6min4", settings);

    settings.modifiers.register({
      ...minHandler,
      apply(items) {
        return [...items];
      },
    });

    expect(roll.total).toBe(4);
    expect(roll.minTotal).toBe(4);
    expect(roll.maxTotal).toBe(6);
    expect(roll.averageTotal).toBeCloseTo(4.5, 12);
  });

  test("uses built-in modifier order for statistics, not the configured order", () => {
    const modifiers = new ModifierRegistry().register({
      ...minHandler,
      order: 3,
    });
    const settings = new RollSettings({ modifiers });
    jest.spyOn(settings.generator, "integer").mockReturnValue(1);
    const roll = new Roll("d6max5min8", settings);

    expect(roll.total).toBe(8);
    expect(roll.minTotal).toBe(5);
    expect(roll.maxTotal).toBe(5);
    expect(roll.averageTotal).toBe(5);
  });

  test("reading an average uses the snapshot without drawing more random numbers", () => {
    const roller = new Roller();
    const result = roller.roll("3d{1,1,6}");
    const evaluate = jest.spyOn(roller.settings, "evaluate");
    const integer = jest.spyOn(roller.generator, "integer");
    const factory = jest.spyOn(roller.dice, "create");

    expect(result.averageTotal).toBe(8);
    expect(result.averageTotal).toBe(8);
    expect(evaluate).not.toHaveBeenCalled();
    expect(integer).not.toHaveBeenCalled();
    expect(factory).not.toHaveBeenCalled();
  });

  test("a random sides parameter does not use its stored draw as an average", () => {
    const settings = new RollSettings();
    const draws = [4, 2, 1, 3];
    const integer = jest
      .spyOn(settings.generator, "integer")
      .mockImplementation(() => draws.shift() ?? 1);
    const roll = new Roll("3d(d6)", settings);

    expect(roll.averageTotal).toBeNull();
    expect(roll.averageTotal).toBeNull();
    expect(integer).toHaveBeenCalledTimes(4);
  });

  test("statistics reject random parameters without rolling again", () => {
    const settings = new RollSettings();
    const integer = jest
      .spyOn(settings.generator, "integer")
      .mockReturnValueOnce(3)
      .mockReturnValueOnce(1);
    const roll = new Roll("1d(d6-1)", settings);

    expect(roll.total).toBe(1);
    expect(roll.minTotal).toBeNull();
    expect(roll.maxTotal).toBeNull();
    expect(roll.averageTotal).toBeNull();
    expect(integer).toHaveBeenCalledTimes(2);
  });

  test.each(["object", "json", "base64"] as const)(
    "%s export/import preserves the average without requiring a custom factory",
    (format) => {
      const dice = new DieRegistry().register("custom", () => ({
        faces: [1, 1, 6],
        average: 2,
      }));
      const original = new Roll(
        createPool(createNumber(3), createDie("custom")),
        { dice },
      );
      const restored = Roll.import(original.export(format));

      expect(restored.averageTotal).toBe(6);
      expect(restored.toJSON().averageTotal).toBe(6);
    },
  );

  test.each(["d6!", "{3d{1,1,6},2d6}kh1", "abs(0-(2d20k1+3d{1,1,6}))"])(
    "returns null for unsupported modifier averages in %s",
    (notation) => {
      const result = new Roll(notation);

      expect(result.averageTotal).toBeNull();
    },
  );

  test.each([
    ["2d20kh1", 1, 20, 13.825],
    ["2d20kl1", 1, 20, 7.175],
    ["3d20kh1", 1, 20, 15.4875],
    ["4d6kh3", 3, 18, 12.2446],
    ["4d6dl1", 3, 18, 12.2446],
  ])(
    "calculates standalone keep/drop statistics for %s",
    (notation, min, max, average) => {
      const roll = new Roll(notation);

      expect(roll.minTotal).toBe(min);
      expect(roll.maxTotal).toBe(max);
      expect(roll.averageTotal).toBeCloseTo(average, 4);
    },
  );

  test.each([
    ["3d{-1,0,0,2}kh2", [-1, 0, 0, 2], 3, 2, "h"],
    ["3d{-1,0,0,2}kl1", [-1, 0, 0, 2], 3, 1, "l"],
    ["4d{-2,1,1}dh1", [-2, 1, 1], 4, 3, "l"],
    ["3d{-2,-2,4}dl2", [-2, -2, 4], 3, 1, "h"],
    ["4d6kh(1+1)", [1, 2, 3, 4, 5, 6], 4, 2, "h"],
  ] as const)(
    "matches exhaustive outcomes for weighted keep/drop %s",
    (notation, faces, quantity, keepCount, end) => {
      const roll = new Roll(notation);

      expect(roll.averageTotal).toBeCloseTo(
        exhaustiveRetainedAverage(faces, quantity, keepCount, end),
        12,
      );
    },
  );

  test("handles zero and full keep counts", () => {
    const die = createDie("standard", [createNumber(6)]);
    const noKeptDice = new Roll(
      createPool(createNumber(3), die, [createKeep("h", 0)]),
    );
    const allKeptDice = new Roll(
      createPool(createNumber(3), die, [createKeep("l", 4)]),
    );

    expect(noKeptDice.minTotal).toBe(0);
    expect(noKeptDice.maxTotal).toBe(0);
    expect(noKeptDice.averageTotal).toBe(0);
    expect(allKeptDice.minTotal).toBe(3);
    expect(allKeptDice.maxTotal).toBe(18);
    expect(allKeptDice.averageTotal).toBe(10.5);
  });

  test("uses the default keep model when its handler is replaced", () => {
    const modifiers = new ModifierRegistry().register({
      ...keepHandler,
      apply(items) {
        return [...items];
      },
    });
    const settings = new RollSettings({ modifiers });
    const integer = jest
      .spyOn(settings.generator, "integer")
      .mockReturnValueOnce(1)
      .mockReturnValueOnce(6);
    const roll = new Roll("2d6kh1", settings);

    expect(roll.total).toBe(7);
    expect(roll.minTotal).toBe(1);
    expect(roll.maxTotal).toBe(6);
    expect(roll.averageTotal).toBeCloseTo(4.4722222222, 10);
    expect(integer).toHaveBeenCalledTimes(2);
  });

  test("uses the default die model when a built-in die factory is replaced", () => {
    const dice = new DieRegistry().register("standard", () => ({
      faces: [10, 10],
      average: 10,
      roll: () => 10,
    }));
    const roll = new Roll("2d6kh1", { dice });

    expect(roll.total).toBe(10);
    expect(roll.minTotal).toBe(1);
    expect(roll.maxTotal).toBe(6);
    expect(roll.averageTotal).toBeCloseTo(4.4722222222, 10);
  });

  test("returns null for unsupported keep/drop combinations and distributions", () => {
    const customDice = new DieRegistry().register("custom", () => ({
      faces: [1, 6],
      average: 3.5,
      roll: () => 1,
    }));
    const unsupportedModifier = new Roll("4d6kh2min3");
    const unknownDistribution = new Roll(
      createPool(createNumber(2), createDie("custom"), [createKeep("h", 1)]),
      { dice: customDice },
    );

    for (const roll of [unsupportedModifier, unknownDistribution]) {
      expect(roll.minTotal).toBeNull();
      expect(roll.maxTotal).toBeNull();
      expect(roll.averageTotal).toBeNull();
    }
  });
});

function exhaustiveRetainedAverage(
  faces: readonly number[],
  quantity: number,
  keepCount: number,
  end: "h" | "l",
): number {
  let total = 0;
  let outcomes = 0;
  const rolls: number[] = [];

  function enumerate(): void {
    if (rolls.length === quantity) {
      const sorted = [...rolls].sort((left, right) => left - right);
      const kept =
        end === "h" ? sorted.slice(-keepCount) : sorted.slice(0, keepCount);

      total += kept.reduce((sum, value) => sum + value, 0);
      outcomes++;
      return;
    }

    for (const face of faces) {
      rolls.push(face);
      enumerate();
      rolls.pop();
    }
  }

  enumerate();

  return total / outcomes;
}
