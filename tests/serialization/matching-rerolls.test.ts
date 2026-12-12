import { ast, Roll, Roller } from "../../src/index.js";
import { toBase64 } from "../../src/serialization/encode.js";
import { EXPORT_FORMATS } from "../../src/serialization/formats.js";

test.each(EXPORT_FORMATS)(
  "restores finished matching rolls and history from %s",
  (format) => {
    const faces = [1, 1, 1, 1, 3, 5, 1, 1, 2, 3, 4, 5];
    const source = new Roller({
      drawDie: { drawMode: "sync", callback: () => faces.shift()! },
    });
    const rolls = [
      source.roll(
        ast.pool(2, 6, {
          modifiers: [
            ast.reRoll({ matchSize: 2 }),
            ast.target(ast.compare(">=", 4)),
          ],
        }),
      ),
      source.roll("2d6ro:2#"),
    ];
    expect(faces).toEqual([]);
    const callback = jest.fn(() => {
      throw new Error("Unexpected import draw");
    });
    const options = { drawDie: { drawMode: "sync" as const, callback } };
    for (const roll of rolls) {
      const restored = Roll.import(roll.export(format), options);
      expect(restored.result).toEqual(roll.result);
      expect(restored.total).toBe(roll.total);
    }
    const history = new Roller(options);
    history.import(source.export(format));
    expect(history.history.rolls.map((r) => r.result)).toEqual(
      rolls.map((r) => r.result),
    );
    expect(callback).not.toHaveBeenCalled();
  },
);

test.each(["#", "#2"])(
  "restores concise %s histories without rolling",
  (suffix) => {
    const matchingSets = [0, 1].map((setIndex) => ({
      modifierIndex: 0,
      setIndex,
      value: 1,
    }));
    const finished = {
      value: 5,
      initialValue: 1,
      calculationValue: 2,
      flags: ["re-roll"] as const,
      matchingSets,
    };
    const input = { notation: "2d6r" + suffix, rolls: [[finished, finished]] };
    const callback = jest.fn(() => {
      throw new Error("Unexpected import draw");
    });
    for (const data of [
      input,
      JSON.stringify(input),
      toBase64(JSON.stringify(input)),
    ]) {
      const restored = Roll.import(data, {
        drawDie: { drawMode: "sync", callback },
      });
      expect(restored.result).toMatchObject({ rolls: [finished, finished] });
      expect(restored.total).toBe(4);
    }
    expect(callback).not.toHaveBeenCalled();
  },
);
test.each([
  0,
  1,
  -1,
  1.5,
  Infinity,
  NaN,
  Number.MAX_SAFE_INTEGER + 1,
  "2",
  "ANY",
  null,
  false,
  {},
  [],
])("rejects imported match size %p", (matchSize) => {
  const data = new Roll("2d6ro#").export();
  if (data.result.node.type !== "pool") throw new Error("Expected pool");
  Object.assign(data.result.node.modifiers[0], { matchSize });
  expect(() => Roll.import(data)).toThrow(/\.matchSize/);
});
