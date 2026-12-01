import { createDie, createNumber, createPool } from "../src/ast/factory.js";
import { DieRegistry } from "../src/dice/DieRegistry.js";
import { Roll } from "../src/Roll.js";
import { RollSettings } from "../src/RollSettings.js";

describe("roll ranges", () => {
  test.each([
    ["2d6+3", 5, 15],
    ["10-d6", 4, 9],
    ["d6*-2", -12, -2],
    ["d6+d8", 2, 14],
    ["d6*d6", 1, 36],
    ["d6/2", 0.5, 3],
    ["2d6*-2", -24, -4],
    ["-1*d6", -6, -1],
    ["d6/d2", 0.5, 6],
    ["d{-2...3}*d{-1...4}", -8, 12],
    ["1/d{-2...-1}", -1, -0.5],
    ["d{4:3:8}", 4, 7],
  ])("calculates attainable extrema for %s", (notation, min, max) => {
    const roll = new Roll(notation);

    expect(roll.minTotal).toBe(min);
    expect(roll.maxTotal).toBe(max);
  });

  test.each([
    ["3d6min4", 12, 18],
    ["2d6max3", 2, 6],
    ["2d6max3min5", 6, 6],
    ["4d6=3", 0, 4],
    ["d6>=4:2f<=2", -1, 2],
    ["d6>=4:2f>=5:3", -3, 2],
    ["d6min3=3", 0, 1],
  ])(
    "calculates extrema with supported modifiers for %s",
    (notation, min, max) => {
      const roll = new Roll(notation);

      expect(roll.minTotal).toBe(min);
      expect(roll.maxTotal).toBe(max);
    },
  );

  test.each([
    ["2d20kh1", 1, 20],
    ["2d20kl1", 1, 20],
    ["3d20kh1", 1, 20],
    ["4d6kh3", 3, 18],
    ["4d6dl1", 3, 18],
  ])("calculates keep/drop extrema for %s", (notation, min, max) => {
    const roll = new Roll(notation);

    expect(roll.minTotal).toBe(min);
    expect(roll.maxTotal).toBe(max);
  });

  test.each([
    ["d6", 1, 6],
    ["d%", 1, 100],
    ["dF", -1, 1],
    ["dF.1", -1, 1],
    ["dF.2", -1, 1],
    ["d{-2...2}", -2, 2],
    ["d{1,1,6}", 1, 6],
  ])("uses the default %s model", (notation, min, max) => {
    const roll = new Roll(notation);

    expect(roll.minTotal).toBe(min);
    expect(roll.maxTotal).toBe(max);
  });

  test("uses computed and referenced deterministic die arguments", () => {
    expect(new Roll("d(2+3)").maxTotal).toBe(5);
    expect(new Roll("d($sides)", { data: { sides: 5 } }).maxTotal).toBe(5);
  });

  test.each(["d(d6)", "(d6) ? (4) : (0)"])(
    "returns null for unsupported range %s",
    (notation) => {
      const roll = new Roll(notation);

      expect(roll.minTotal).toBeNull();
      expect(roll.maxTotal).toBeNull();
    },
  );

  test("returns null when the denominator's range contains zero", () => {
    const settings = new RollSettings();
    jest.spyOn(settings.generator, "integer").mockReturnValue(-1);
    const roll = new Roll("1/d{-1...1}", settings);

    expect(roll.minTotal).toBeNull();
    expect(roll.maxTotal).toBeNull();
  });

  test.each(["2d6map($$value * $$value)", "{d6}map($$value * 2)"])(
    "does not estimate mapped outcomes for %s",
    (notation) => {
      const roll = new Roll(notation);

      expect(roll.minTotal).toBeNull();
      expect(roll.maxTotal).toBeNull();
    },
  );

  test("keeps zero as a valid statistic", () => {
    const roll = new Roll("0");

    expect(roll.minTotal).toBe(0);
    expect(roll.maxTotal).toBe(0);
    expect(roll.averageTotal).toBe(0);
  });

  test("uses default built-in bounds when the factory is overridden", () => {
    const dice = new DieRegistry().register("standard", () => ({
      min: 10,
      max: 20,
      average: 15,
      roll: () => 20,
    }));
    const roll = new Roll("d6", { dice });

    expect(roll.total).toBe(20);
    expect(roll.minTotal).toBe(1);
    expect(roll.maxTotal).toBe(6);
  });

  test("rejects arguments the built-in model does not accept", () => {
    const dice = new DieRegistry().register("standard", () => ({
      min: 1,
      max: 2,
    }));
    const node = createPool(
      createNumber(1),
      createDie("standard", [createNumber(0)]),
    );
    const roll = new Roll(node, { dice });

    expect(roll.total).toBeGreaterThanOrEqual(1);
    expect(roll.total).toBeLessThanOrEqual(2);
    expect(roll.minTotal).toBeNull();
    expect(roll.maxTotal).toBeNull();
  });

  test("uses declared bounds for an unmodified custom-named die", () => {
    const dice = new DieRegistry().register("custom", () => ({
      min: -2,
      max: 3,
    }));
    const roll = new Roll(createPool(createNumber(2), createDie("custom")), {
      dice,
    });

    expect(roll.minTotal).toBe(-4);
    expect(roll.maxTotal).toBe(6);
  });

  test("extrema do not reevaluate or draw dice", () => {
    const settings = new RollSettings();
    const roll = new Roll("2d6", settings);
    const evaluate = jest.spyOn(settings, "evaluate");
    const integer = jest.spyOn(settings.generator, "integer");

    expect(roll.minTotal).toBe(2);
    expect(roll.maxTotal).toBe(12);
    expect(evaluate).not.toHaveBeenCalled();
    expect(integer).not.toHaveBeenCalled();
  });
});
