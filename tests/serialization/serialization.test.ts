import { die, pool } from "../../src/ast/builders.js";
import { DieRegistry } from "../../src/dice/DieRegistry.js";
import { faceDie, rangeDie } from "../../src/dice/presets.js";
import { ImportError } from "../../src/errors/ImportError.js";
import { ValidationError } from "../../src/errors/ValidationError.js";
import { Roll } from "../../src/Roll.js";
import { Roller } from "../../src/Roller.js";
import { RollSettings } from "../../src/RollSettings.js";
import {
  decode,
  encode,
  encodeNumber,
  encodeNumbers,
  toBase64,
  toRollData,
  EXPORT_FORMATS,
} from "../../src/serialization/index.js";
import type { EncodedRollData } from "../../src/serialization/index.js";

const seeded = (seed = 1) =>
  new RollSettings({ engine: { name: "mersenne", seed } });

/** A roll's JSON-safe data, as a plain mutable object, for corrupting. */
function dataOf(notation: string): Record<string, unknown> {
  return JSON.parse(new Roll(notation, seeded()).export("json")) as Record<
    string,
    unknown
  >;
}

describe("encoding numbers", () => {
  test.each([
    [4, 4],
    [-2.5, -2.5],
    [0, 0],
    [Number.POSITIVE_INFINITY, { $number: "Infinity" }],
    [Number.NEGATIVE_INFINITY, { $number: "-Infinity" }],
    [Number.NaN, { $number: "NaN" }],
  ])("%p is encoded as %p", (value, encoded) => {
    expect(encodeNumber(value)).toEqual(encoded);
  });

  test("nested numbers are encoded, everything else is copied", () => {
    const data = {
      a: [1, Number.POSITIVE_INFINITY, { b: Number.NaN }],
      text: "Infinity",
      flag: true,
      missing: undefined,
    };

    expect(encodeNumbers(data)).toEqual({
      a: [1, { $number: "Infinity" }, { b: { $number: "NaN" } }],
      text: "Infinity",
      flag: true,
    });
    expect(data.a[1]).toBe(Number.POSITIVE_INFINITY);
  });

  test("base64 is UTF-8, in chunks for long text", () => {
    const text = `🔥 ${"ünïcödé ".repeat(10_000)}`;

    const bytes = Uint8Array.from(atob(toBase64(text)), (char) =>
      char.charCodeAt(0),
    );

    expect(new TextDecoder().decode(bytes)).toBe(text);
    expect(toBase64("é")).toBe("w6k=");
  });
});

describe("rolls round-trip", () => {
  test.each(EXPORT_FORMATS)(
    "matching-batch flags import without rolling through %s",
    (format) => {
      const settings = new RollSettings();
      const draws = [6, 6, 1, 1];
      const integer = jest
        .spyOn(settings.generator, "integer")
        .mockImplementation((min) => draws.shift() ?? min);
      const original = new Roll("2d6!m>=5f<=2", settings);
      const importedSettings = new RollSettings();
      const importedInteger = jest.spyOn(importedSettings.generator, "integer");
      const imported = Roll.import(
        original.export(format as "json"),
        importedSettings,
      );

      expect(imported.result).toEqual(original.result);
      expect(imported.toString()).toBe(original.toString());
      expect(integer).toHaveBeenCalledTimes(4);
      expect(importedInteger).not.toHaveBeenCalled();
    },
  );

  test("valid matching-batch flags preserve order and duplicates on import and export", () => {
    const data = dataOf("d6!m1");
    const result = data.result as { rolls: { flags: string[] }[] };
    const flags = [
      "target-success",
      "explode-matching-batch",
      "critical-success",
      "explode-matching-batch",
    ];
    result.rolls[0].flags = flags;
    const original = JSON.parse(JSON.stringify(data)) as Record<
      string,
      unknown
    >;

    const settings = new RollSettings();
    const integer = jest.spyOn(settings.generator, "integer");
    const imported = Roll.import(data as EncodedRollData, settings);

    expect(imported.result.type).toBe("pool");
    if (imported.result.type !== "pool") {
      throw new Error("Expected a pool result");
    }
    expect(imported.result.rolls[0]?.flags).toEqual(flags);
    expect(
      (
        JSON.parse(imported.export("json")) as {
          result: { rolls: { flags: string[] }[] };
        }
      ).result.rolls[0]?.flags,
    ).toEqual(flags);
    expect(data).toEqual(original);
    expect(integer).not.toHaveBeenCalled();
  });

  test("valid matching-batch flags preserve order and duplicates in nested results", () => {
    const data = dataOf("{d6,d6}");
    const result = data.result as {
      members: {
        flags: string[];
        result: { rolls: { flags: string[] }[] };
      }[];
    };
    const firstMember = result.members[0];
    firstMember.flags = ["explode-matching-batch", "explode-matching-batch"];
    firstMember.result.rolls[0].flags = [
      "target-success",
      "explode-matching-batch",
      "critical-success",
      "explode-matching-batch",
    ];
    const original = JSON.parse(JSON.stringify(data)) as Record<
      string,
      unknown
    >;

    const settings = new RollSettings();
    const integer = jest.spyOn(settings.generator, "integer");
    const imported = Roll.import(data as EncodedRollData, settings);

    const importedGroup = imported.result;
    expect(importedGroup.type).toBe("group");
    if (importedGroup.type !== "group") {
      throw new Error("Expected a group result");
    }

    const importedMember = importedGroup.members[0];
    expect(importedMember?.flags).toEqual([
      "explode-matching-batch",
      "explode-matching-batch",
    ]);
    const nestedPool = importedMember?.result;
    expect(nestedPool?.type).toBe("pool");
    if (nestedPool?.type !== "pool") {
      throw new Error("Expected a nested pool result");
    }
    expect(nestedPool.rolls[0]?.flags).toEqual([
      "target-success",
      "explode-matching-batch",
      "critical-success",
      "explode-matching-batch",
    ]);

    const exported = JSON.parse(imported.export("json")) as {
      result: {
        members: {
          flags: string[];
          result: { rolls: { flags: string[] }[] };
        }[];
      };
    };
    expect(exported.result.members[0]?.flags).toEqual([
      "explode-matching-batch",
      "explode-matching-batch",
    ]);
    expect(exported.result.members[0]?.result.rolls[0]?.flags).toEqual([
      "target-success",
      "explode-matching-batch",
      "critical-success",
      "explode-matching-batch",
    ]);
    expect(data).toEqual(original);
    expect(integer).not.toHaveBeenCalled();
  });

  test.each(EXPORT_FORMATS)(
    "nested quantity and sides results import without rolling and reroll through %s",
    (format) => {
      const settings = new RollSettings();
      const originalDraws = [2, 4, 3, 1];
      jest
        .spyOn(settings.generator, "integer")
        .mockImplementation(() => originalDraws.shift() ?? 1);
      const original = new Roll("(d6)d(d6)", settings);

      const importedSettings = new RollSettings();
      const rerollDraws = [1, 6, 4];
      const integer = jest
        .spyOn(importedSettings.generator, "integer")
        .mockImplementation(() => rerollDraws.shift() ?? 1);
      const imported = Roll.import(
        original.export(format as "json"),
        importedSettings,
      );

      expect(imported.result).toEqual(original.result);
      expect(integer).not.toHaveBeenCalled();
      expect(imported.reroll().result).toMatchObject({
        type: "pool",
        qty: { value: 1 },
        dieArgs: [{ value: 6 }],
        die: { max: 6 },
        rolls: [{ value: 4 }],
      });
      expect(integer).toHaveBeenCalledTimes(3);
    },
  );

  test.each(EXPORT_FORMATS)(
    "computed modifier argument results round-trip without rolling through %s",
    (format) => {
      const settings = new RollSettings();
      const originalDraws = [1, 6, 3, 2];
      jest
        .spyOn(settings.generator, "integer")
        .mockImplementation((min) => originalDraws.shift() ?? min);
      const original = new Roll("3d6kh(d4)", settings);

      const importedSettings = new RollSettings();
      const integer = jest.spyOn(importedSettings.generator, "integer");
      const imported = Roll.import(
        original.export(format as "json"),
        importedSettings,
      );

      expect(imported.result).toEqual(original.result);
      expect(imported.result).toMatchObject({
        modifierArguments: [
          { modifierIndex: 0, result: { type: "paren", value: 2 } },
        ],
      });
      expect(imported.toString()).toBe(original.toString());
      expect(integer).not.toHaveBeenCalled();
    },
  );

  test.each(EXPORT_FORMATS)(
    "computed group modifier arguments round-trip without rolling through %s",
    (format) => {
      const settings = new RollSettings();
      const draws = [2, 6, 1];
      jest
        .spyOn(settings.generator, "integer")
        .mockImplementation((min) => draws.shift() ?? min);
      const original = new Roll("{d6,d6}kh(d2)", settings);

      const importedSettings = new RollSettings();
      const integer = jest.spyOn(importedSettings.generator, "integer");
      const imported = Roll.import(
        original.export(format as "json"),
        importedSettings,
      );

      expect(imported.result).toEqual(original.result);
      expect(imported.result).toMatchObject({
        modifierArguments: [
          { modifierIndex: 0, result: { type: "paren", value: 1 } },
        ],
      });
      expect(imported.toString()).toBe(original.toString());
      expect(integer).not.toHaveBeenCalled();
    },
  );

  test.each(EXPORT_FORMATS)(
    "computed group modifier arguments round-trip without rolling through %s",
    (format) => {
      const settings = new RollSettings();
      const originalDraws = [2, 6, 1];
      jest
        .spyOn(settings.generator, "integer")
        .mockImplementation((min) => originalDraws.shift() ?? min);
      const original = new Roll("{d6,d6}kh(d2)", settings);

      const importedSettings = new RollSettings();
      const integer = jest.spyOn(importedSettings.generator, "integer");
      const imported = Roll.import(
        original.export(format as "json"),
        importedSettings,
      );

      expect(imported.result).toEqual(original.result);
      expect(imported.result).toMatchObject({
        modifierArguments: [
          { modifierIndex: 0, result: { type: "paren", value: 1 } },
        ],
      });
      expect(imported.toString()).toBe(original.toString());
      expect(integer).not.toHaveBeenCalled();
    },
  );

  test.each(EXPORT_FORMATS)(
    "calculated empty pools import and reroll through %s",
    (format) => {
      const original = new Roll("(1-1)d6u", seeded());
      const imported = Roll.import(original.export(format as "json"));

      expect(imported.result).toEqual(original.result);
      expect(imported.reroll().result).toMatchObject({
        type: "pool",
        value: 0,
        qty: { value: 0 },
        rolls: [],
      });
    },
  );

  test.each(EXPORT_FORMATS)(
    "custom weighted dice round-trip and re-roll through %s",
    (format) => {
      const settings = new RollSettings();
      const originalIndices = [0, 2];
      jest
        .spyOn(settings.generator, "integer")
        .mockImplementation(() => originalIndices.shift() ?? 0);
      const original = new Roll('2d{ 1, 1, 2 } "damage"', settings);

      const rerollSettings = new RollSettings();
      const rerollIndices = [1, 2];
      const integer = jest
        .spyOn(rerollSettings.generator, "integer")
        .mockImplementation(() => rerollIndices.shift() ?? 0);
      const imported = Roll.import(
        original.export(format as "json"),
        rerollSettings,
      );

      expect(imported.notation).toBe(original.notation);
      expect(imported.result).toEqual(original.result);
      expect(integer).not.toHaveBeenCalled();

      const rerolled = imported.reroll();
      expect(rerolled.notation).toBe('2d{1,1,2} "damage"');
      expect(rerolled.result).toMatchObject({
        type: "pool",
        rolls: [{ value: 1 }, { value: 2 }],
      });
      expect(integer).toHaveBeenCalledTimes(2);
    },
  );

  test("exports without a limit still import as legacy AST nodes", () => {
    const data = dataOf("d6ro");
    const modifier = (data.result as { node: { modifiers: unknown[] } }).node
      .modifiers[0];

    expect(modifier).not.toHaveProperty("limit");
    expect(modifier).not.toHaveProperty("amount");
    expect(Roll.import(data as EncodedRollData).result.node).toEqual(
      new Roll("d6ro", seeded()).result.node,
    );
  });

  test("a group containing custom dice survives import", () => {
    const original = new Roll('{d{0:2}, d6}k1 "group"', seeded());
    const imported = Roll.import(original.export());

    expect(imported.notation).toBe(original.notation);
    expect(imported.result).toEqual(original.result);
  });

  test.each(EXPORT_FORMATS)(
    "weighted targets round-trip through %s",
    (format) => {
      const original = new Roll("4d10>=5:2f=1:100>=10:30k2", seeded());
      const imported = Roll.import(original.export(format as "json"));
      expect(imported.result).toEqual(original.result);
      expect(imported.toString()).toBe(original.toString());
    },
  );

  test.each(EXPORT_FORMATS)(
    "modifier amounts round-trip through %s",
    (format) => {
      const original = new Roll("d6!2:3", seeded());
      const imported = Roll.import(original.export(format as "json"));

      expect(imported.result.node).toEqual(original.result.node);
      expect(imported.notation).toBe(original.notation);
    },
  );

  test("legacy success and failure nodes are normalized on import", () => {
    const input = JSON.parse(
      new Roll("d10>=5f=1", seeded()).export("json"),
    ) as {
      result: {
        node: {
          modifiers: {
            rules?: { comparePoint: unknown }[];
            success?: unknown;
            failure?: unknown;
          }[];
        };
      };
    };
    const target = input.result.node.modifiers[0];
    target.success = target.rules![0].comparePoint;
    target.failure = target.rules![1].comparePoint;
    delete target.rules;
    const imported = Roll.import(JSON.stringify(input));
    expect(imported.result.node).toEqual(
      new Roll("d10>=5f=1", seeded()).result.node,
    );
  });

  test("legacy success-only target nodes are normalized on import", () => {
    const input = JSON.parse(new Roll("d10>=5", seeded()).export("json")) as {
      result: {
        node: {
          modifiers: {
            rules?: { comparePoint: unknown }[];
            success?: unknown;
          }[];
        };
      };
    };
    const target = input.result.node.modifiers[0];
    target.success = target.rules![0].comparePoint;
    delete target.rules;

    const imported = Roll.import(JSON.stringify(input));

    expect(imported.result.node).toEqual(
      new Roll("d10>=5", seeded()).result.node,
    );
  });

  test.each(EXPORT_FORMATS)("through %s", (format) => {
    const original = new Roll("4d6!kh3+{2d8, 1d4}k1*floor(d%/10)", seeded());
    const imported = Roll.import(original.export(format as "json"));

    expect(imported.notation).toBe(original.notation);
    expect(imported.result).toEqual(original.result);
    expect(imported.total).toBe(original.total);
    expect(imported.minTotal).toBe(original.minTotal);
    expect(imported.maxTotal).toBe(original.maxTotal);
    expect(imported.averageTotal).toBe(original.averageTotal);
    expect(imported.toString()).toBe(original.toString());
  });

  test.each(EXPORT_FORMATS)(
    "modifier limits and aliases survive %s round trips",
    (format) => {
      for (const notation of [
        "4d6!3=6>=5:2",
        "d6r1<=2",
        "4d6u1<=2",
        "d6ro<=2",
        "4d6uo<=2",
      ]) {
        const original = new Roll(notation, seeded());
        const imported = Roll.import(original.export(format));

        expect(imported.notation).toBe(original.notation);
        expect(imported.result.node).toEqual(original.result.node);
        expect(imported.result).toEqual(original.result);
        expect(imported.toString()).toBe(original.toString());
        expect(imported.export("object")).toEqual(original.export("object"));
      }
    },
  );

  test("the object format is JSON-safe", () => {
    const data = new Roll("1/0+2d6", seeded()).export("object");

    expect(JSON.parse(JSON.stringify(data))).toEqual(data);
  });

  test.each(EXPORT_FORMATS)(
    "round-trips nullable statistics through %s",
    (format) => {
      const source = new Roll("2d6", seeded()).export("object");
      const data = {
        ...source,
        minTotal: null,
        maxTotal: null,
        averageTotal: null,
      };
      const encoded =
        format === "object"
          ? data
          : format === "json"
            ? JSON.stringify(data)
            : toBase64(JSON.stringify(data));
      const imported = Roll.import(encoded);

      expect(imported.minTotal).toBeNull();
      expect(imported.maxTotal).toBeNull();
      expect(imported.averageTotal).toBeNull();
      expect(imported.export("object")).toMatchObject({
        minTotal: null,
        maxTotal: null,
        averageTotal: null,
      });
    },
  );

  test("restored null statistics remain cached", () => {
    const source = new Roll("2d6", seeded()).export("object");
    const data = {
      ...source,
      minTotal: null,
      maxTotal: null,
      averageTotal: null,
    };
    const settings = new RollSettings();
    const evaluate = jest.spyOn(settings, "evaluate");
    const roll = Roll.import(data, settings);

    expect(roll.minTotal).toBeNull();
    expect(roll.maxTotal).toBeNull();
    expect(roll.averageTotal).toBeNull();
    expect(evaluate).not.toHaveBeenCalled();
  });

  test("defaults to an object and imports every format", () => {
    const original = new Roll("4d6!kh3", seeded());
    const object = original.export();
    const json = original.export("json");
    const base64 = original.export("base64");

    expect(object).toEqual(original.export("object"));
    expect(json).toBe(JSON.stringify(object));
    expect(base64).toBe(toBase64(json));

    for (const data of [object, json, base64]) {
      const imported = Roll.import(data);

      expect(imported.result).toEqual(original.result);
      expect(imported.total).toBe(original.total);
      expect(imported.minTotal).toBe(original.minTotal);
      expect(imported.maxTotal).toBe(original.maxTotal);
      expect(imported.averageTotal).toBe(original.averageTotal);
    }
  });

  test("toJSON() is the JSON export", () => {
    const roll = new Roll("1/0", seeded());
    const object = roll.export();
    const json = roll.export("json");

    expect(object.total).toEqual({ $number: "Infinity" });
    expect(json).toBe(JSON.stringify(object));
    expect(JSON.stringify(roll)).toBe(json);
    expect(roll.toJSON()).toEqual(object);
    expect(Roll.fromJSON(roll.toJSON()).total).toBe(Number.POSITIVE_INFINITY);
  });

  test("the data has the documented shape", () => {
    const roll = new Roll("2d6", seeded());

    expect(roll.export("object")).toEqual({
      type: "roll",
      version: 1,
      notation: "2d6",
      result: roll.result,
      total: roll.total,
      minTotal: 2,
      maxTotal: 12,
      averageTotal: 7,
    });
  });

  test("the base64 export is ASCII, and Unicode descriptions survive", () => {
    const original = new Roll('2d6 "🔥 fire — ünïcödé"', seeded());
    const base64 = original.export("base64");

    expect(base64).toMatch(/^[A-Za-z0-9+/]+=*$/);
    expect(Roll.import(base64).description).toEqual({
      text: "🔥 fire — ünïcödé",
      style: "block",
    });
  });

  test.each(EXPORT_FORMATS)(
    "quoted descriptions with escapes survive %s export",
    (format) => {
      const original = new Roll(
        '2d6"damage: \\"fire\\" and \\\\ ice"',
        seeded(),
      );
      const imported = Roll.import(original.export(format as "json"));

      expect(imported.description).toEqual({
        text: 'damage: "fire" and \\ ice',
        style: "block",
      });
      expect(imported.result).toEqual(original.result);
      expect(imported.notation).toBe(original.notation);
    },
  );

  test("strings that look like numbers or tags stay strings", () => {
    const text = '{"$number":"Infinity"} NaN';
    const roll = Roll.import(
      new Roll('2d6 /* {"$number":"Infinity"} NaN */', seeded()).export(),
    );

    expect(roll.description?.text).toBe(text);
  });

  test("whitespace around JSON and base64 is ignored", () => {
    const roll = new Roll("2d6", seeded());

    expect(Roll.import(`  ${roll.export("json")}\n`).total).toBe(roll.total);
    expect(Roll.import(`\n${roll.export("base64")} `).total).toBe(roll.total);
  });
});

describe("non-finite numbers", () => {
  test.each([
    ["1/0", Number.POSITIVE_INFINITY],
    ["-1/0", Number.NEGATIVE_INFINITY],
    ["2d6*(1/0)", Number.POSITIVE_INFINITY],
  ])("%s round-trips through every format", (notation, total) => {
    const roll = new Roll(notation, seeded());

    for (const format of EXPORT_FORMATS) {
      const imported = Roll.import(roll.export(format as "json"));

      expect(imported.total).toBe(total);
      expect(imported.result.value).toBe(total);
      expect(imported.minTotal).toBe(roll.minTotal);
      expect(imported.maxTotal).toBe(roll.maxTotal);
    }
  });

  test("non-finite totals are tagged and unavailable extrema remain null", () => {
    const json = new Roll("1/0", seeded()).export("json");

    expect(json).toContain('"total":{"$number":"Infinity"}');
    expect(json).toContain('"minTotal":null');
    expect(json).toContain('"maxTotal":null');
  });

  test("a derived NaN history total round-trips", () => {
    const roller = new Roller();

    roller.roll("1/0");
    roller.roll("-1/0");

    expect(roller.history.total).toBeNaN();
    const object = roller.export();
    const json = roller.export("json");
    expect(object.total).toEqual({ $number: "NaN" });
    expect(json).toContain('"total":{"$number":"NaN"}');
    expect(JSON.stringify(roller.history)).toBe(json);
    expect(roller.history.toJSON()).toEqual(object);

    const defaultImported = new Roller();
    defaultImported.import(object);
    expect(defaultImported.history.total).toBeNaN();
    expect(defaultImported.history.rolls.map(({ total }) => total)).toEqual([
      Number.POSITIVE_INFINITY,
      Number.NEGATIVE_INFINITY,
    ]);

    for (const format of EXPORT_FORMATS) {
      const data = decode(roller.export(format as "json"));
      const imported = new Roller();

      expect(data.type === "history" && data.total).toBeNaN();
      imported.import(roller.export(format as "json"));
      expect(imported.history.total).toBeNaN();
      expect(imported.history.rolls.map(({ total }) => total)).toEqual([
        Number.POSITIVE_INFINITY,
        Number.NEGATIVE_INFINITY,
      ]);
    }
  });

  test("plain data with raw non-finite numbers can be imported", () => {
    const data = toRollData(new Roll("1/0", seeded()));

    expect(Roll.fromJSON(data).total).toBe(Number.POSITIVE_INFINITY);
  });
});

describe("histories", () => {
  test("defaults to an encoded object and imports it", () => {
    const roller = new Roller({ engine: { name: "mersenne", seed: 3 } });

    roller.roll("4d6");
    roller.roll("2d10!+3");

    const object = roller.export();
    const imported = new Roller();
    const rolls = imported.import(object);

    expect(object).toEqual(roller.export("object"));
    expect(roller.export("json")).toBe(JSON.stringify(object));
    expect(roller.export("base64")).toBe(toBase64(roller.export("json")));
    expect(rolls.map(({ result }) => result)).toEqual(
      roller.history.rolls.map(({ result }) => result),
    );
    expect(imported.history.total).toBe(roller.history.total);
    expect(JSON.stringify(roller.history)).toBe(roller.export("json"));
    expect(roller.history.toJSON()).toEqual(object);
  });

  test.each(EXPORT_FORMATS)("round-trip through %s", (format) => {
    const roller = new Roller({ engine: { name: "mersenne", seed: 3 } });

    roller.roll("4d6");
    roller.roll("2d10!+3");

    const imported = new Roller();
    const rolls = imported.import(roller.export(format as "json"));

    expect(rolls).toHaveLength(2);
    expect(imported.history.rolls).toEqual(rolls);
    expect(imported.history.total).toBe(roller.history.total);
    expect(String(imported)).toBe(String(roller));
    expect(roller.export()).toEqual(roller.export("object"));
    expect(JSON.stringify(roller.history)).toBe(roller.export("json"));
  });

  test.each(EXPORT_FORMATS)(
    "nullable statistics survive history %s",
    (format) => {
      const source = new Roll("2d6", seeded()).export("object");
      const history = {
        type: "history" as const,
        version: 1 as const,
        rolls: [
          {
            ...source,
            minTotal: null,
            maxTotal: null,
            averageTotal: null,
          },
        ],
        total: source.total,
      };
      const encoded =
        format === "object"
          ? history
          : format === "json"
            ? JSON.stringify(history)
            : toBase64(JSON.stringify(history));
      const imported = new Roller();
      const [roll] = imported.import(encoded);

      expect(roll?.minTotal).toBeNull();
      expect(roll?.maxTotal).toBeNull();
      expect(roll?.averageTotal).toBeNull();
      expect(imported.export("object")).toMatchObject({
        rolls: [{ minTotal: null, maxTotal: null, averageTotal: null }],
      });
    },
  );

  test("a single roll can be imported into a roller", () => {
    const roller = new Roller();
    const [roll] = roller.import(new Roll("2d6", seeded()).export("base64"));

    expect(roll?.notation).toBe("2d6");
    expect(roller.history).toHaveLength(1);
  });

  test("an empty history round-trips", () => {
    const roller = new Roller();
    const object = roller.export();
    const json = roller.export("json");
    const base64 = roller.export("base64");

    expect(object).toEqual({
      type: "history",
      version: 1,
      rolls: [],
      total: 0,
    });
    expect(roller.export("object")).toEqual(object);
    expect(json).toBe(JSON.stringify(object));
    expect(base64).toBe(toBase64(json));
    expect(JSON.stringify(roller.history)).toBe(json);
    expect(roller.history.toJSON()).toEqual(object);

    for (const data of [object, json, base64]) {
      expect(new Roller().import(data)).toEqual([]);
    }
  });

  test("a history import is atomic", () => {
    const roller = new Roller();
    const valid = dataOf("2d6");
    const history = {
      type: "history",
      version: 1,
      rolls: [valid, { ...valid, total: "nope" }],
      total: 0,
    };

    roller.roll("1d4");

    expect(() => roller.import(JSON.stringify(history))).toThrow(ImportError);
    expect(roller.history).toHaveLength(1);
  });

  test("Roll.import() rejects a history", () => {
    expect(() => Roll.import(new Roller().export("json"))).toThrow(ImportError);
    expect(() => Roll.fromJSON(new Roller().export("object") as never)).toThrow(
      ImportError,
    );
  });
});

describe("importing doesn't roll", () => {
  test("no generator is used, and stored totals are kept", () => {
    const data = new Roll("4d6", seeded()).export();
    const settings = new RollSettings();
    const integer = jest.spyOn(settings.generator, "integer");
    const evaluate = jest.spyOn(settings, "evaluate");
    const roll = Roll.import(data, settings);
    const maxTotal = roll.maxTotal;

    if (maxTotal === null) {
      throw new Error("Expected a numeric maximum");
    }

    expect(roll.minTotal).toBe(4);
    expect(roll.averageTotal).toBe(14);
    expect(integer).not.toHaveBeenCalled();
    expect(evaluate).not.toHaveBeenCalled();
  });

  test("a roller import doesn't use its generator", () => {
    const roller = new Roller();
    const integer = jest.spyOn(roller.generator, "integer");

    roller.import(new Roll("10d20", seeded()).export());

    expect(integer).not.toHaveBeenCalled();
  });

  test("the imported roll doesn't share the input data", () => {
    const data = dataOf("2d6");
    const roll = Roll.import(data as EncodedRollData);

    (data.result as { value: number }).value = 100;

    expect(roll.result.value).not.toBe(100);
  });
});

describe("re-rolling imported rolls", () => {
  const fib = () => faceDie([1, 1, 2, 3, 5, 8], { notation: "fib" });

  test("uses the die registered in the import's settings", () => {
    const dice = new DieRegistry().register("fib", fib);
    const data = new Roll(pool(2, die("fib")), { dice }).export();

    // importing needs no dice; re-rolling does
    const without = Roll.import(data);

    expect(without.toString()).toMatch(/^2dfib\(\): \[\d, \d\] = \d+$/);
    expect(() => without.reroll()).toThrow(ValidationError);

    const rerolled = Roll.import(data, { dice }).reroll();

    expect(rerolled.result.type).toBe("pool");
    expect(rerolled.result.value).toBeGreaterThanOrEqual(2);
  });

  test("custom notation re-rolls use replacement range and face factories", () => {
    const dice = new DieRegistry()
      .register("face", (...faces) => faceDie(faces.map((face) => face + 10)))
      .register("range", (min, max) => rangeDie(min + 10, max + 10));
    const settings = new RollSettings({ dice });
    jest.spyOn(settings.generator, "integer").mockImplementation((min) => min);

    const faceData = new Roll("d{1,1,2}", seeded()).export("object");
    const rangeData = new Roll("d{0:2}", seeded()).export("object");

    expect(Roll.import(faceData, settings).reroll().total).toBe(11);
    expect(Roll.import(rangeData, settings).reroll().total).toBe(10);
  });

  test("imported face nodes retain explicit precision when re-rolled", () => {
    const settings = new RollSettings();
    jest.spyOn(settings.generator, "integer").mockReturnValue(0);

    const data = new Roll("d{0.123456789012345}", settings).export("object");
    const imported = Roll.import(data, settings);
    const rerolled = imported.reroll();

    expect(rerolled.result).toMatchObject({
      type: "pool",
      rolls: [{ value: 0.123456789012345 }],
    });
  });

  test("keeps the configured presenter", () => {
    const presenter = { present: () => "custom" };
    const roller = new Roller({ presenter });
    const [roll] = roller.import(new Roll("2d6", seeded()).export());

    expect(roll?.present()).toBe("custom");
    expect(roll?.reroll().present()).toBe("custom");
    expect(roll?.toString()).toMatch(/^2d6: \[\d, \d\] = \d+$/);
    expect(roller.present()).toBe("custom");
  });
});

describe("invalid data", () => {
  test.each(["d6>4", "{1,2}>1"])(
    "rejects imported ASTs with multiple targets for %s",
    (notation) => {
      const data = dataOf(notation) as {
        result: { node: { modifiers: unknown[] } };
      };
      const { modifiers } = data.result.node;
      modifiers.push(modifiers[0]);

      expect(() => Roll.import(JSON.stringify(data))).toThrow(ImportError);
    },
  );

  test.each([
    ["pool die flags", "d6!m1", "result.rolls.0.flags"],
    ["group member flags", "{d6,d6}", "result.members.0.flags"],
    [
      "nested pool die flags",
      "{d6,d6}",
      "result.members.0.result.rolls.0.flags",
    ],
  ])(
    "rejects legacy matching-batch trigger flags in %s without rolling or mutating input",
    (_, notation, path) => {
      const data = JSON.parse(
        corrupt(notation, path, ["explode-matching-batch-trigger"]),
      ) as Record<string, unknown>;
      const original = JSON.parse(JSON.stringify(data)) as Record<
        string,
        unknown
      >;
      const settings = new RollSettings();
      const integer = jest.spyOn(settings.generator, "integer");

      expect(() => Roll.import(data as EncodedRollData, settings)).toThrow(
        ImportError,
      );
      expect(() => Roll.import(toBase64(JSON.stringify(data)))).toThrow(
        ImportError,
      );
      expect(data).toEqual(original);
      expect(integer).not.toHaveBeenCalled();
    },
  );

  test.each([
    ["an empty string", ""],
    ["whitespace", "   "],
    ["text", "not json!"],
    ["broken JSON", '{"type": "roll"'],
    ["a JSON array", "[]"],
    ["a JSON string", '"roll"'],
    ["base64 of a different length", "abc"],
    ["base64 with invalid characters", "ab$d"],
    ["base64 that isn't UTF-8", "/w=="],
    ["base64 that isn't JSON", toBase64("hello")],
    ["base64 of an empty object", toBase64("{}")],
  ])("%s throws an ImportError", (_, input) => {
    expect(() => decode(input)).toThrow(ImportError);
    expect(() => Roll.import(input)).toThrow(ImportError);
    expect(() => new Roller().import(input)).toThrow(ImportError);
  });

  const DELETE = Symbol("delete");

  /** The roll's exported JSON, with the value at the dotted path replaced (or deleted). */
  function corrupt(notation: string, path: string, value: unknown): string {
    const data = dataOf(notation);
    const keys = path.split(".");
    const last = keys.pop() ?? "";
    let parent: Record<string, unknown> = data;

    for (const key of keys) {
      parent = parent[key] as Record<string, unknown>;
    }

    if (value === DELETE) {
      delete parent[last];
    } else {
      parent[last] = value;
    }

    return JSON.stringify(data);
  }

  test("a consistent once flag and limit of one imports as an alias", () => {
    const input = corrupt("d6ro", "result.node.modifiers.0.limit", 1);
    const imported = Roll.import(input);

    expect(imported.result.node).toMatchObject({
      modifiers: [{ name: "re-roll", once: true, limit: 1 }],
    });
    expect(imported.notation).toBe("d6ro");
  });

  test.each<[string, string, string, unknown]>([
    ["an unknown type", "2d6", "type", "dice"],
    ["a missing type", "2d6", "type", DELETE],
    ["an unknown version", "2d6", "version", 2],
    ["a missing version", "2d6", "version", DELETE],
    ["a missing notation", "2d6", "notation", DELETE],
    ["a non-string notation", "2d6", "notation", 4],
    ["a missing result", "2d6", "result", DELETE],
    ["a string total", "2d6", "total", "7"],
    ["a null total", "2d6", "total", null],
    ["an unknown number tag", "2d6", "total", { $number: "Inf" }],
    [
      "a number tag with other properties",
      "2d6",
      "total",
      { $number: "Infinity", extra: 1 },
    ],
    ["an unknown result type", "2d6", "result.type", "dice"],
    [
      "a result whose node doesn't match",
      "2d6",
      "result.node",
      { type: "number", value: 2 },
    ],
    ["a string roll value", "2d6", "result.rolls.0.value", "3"],
    ["an unknown flag", "2d6", "result.rolls.0.flags", ["lucky"]],
    ["a missing die snapshot", "2d6", "result.die", DELETE],
    ["a non-boolean useInTotal", "2d6", "result.rolls.0.useInTotal", 1],
    [
      "a bad target amount",
      "d10>=1:2",
      "result.node.modifiers.0.rules.0.amount",
      0,
    ],
    [
      "an unsafe target amount",
      "d10>=1:2",
      "result.node.modifiers.0.rules.0.amount",
      Number.MAX_SAFE_INTEGER + 1,
    ],
    ["a zero explode amount", "d6!", "result.node.modifiers.0.amount", 0],
    [
      "a fractional re-roll amount",
      "d6r",
      "result.node.modifiers.0.amount",
      1.5,
    ],
    [
      "an unsafe explode amount",
      "d6!",
      "result.node.modifiers.0.amount",
      Number.MAX_SAFE_INTEGER + 1,
    ],
    ["an amount on unique", "d6u", "result.node.modifiers.0.amount", 2],
    ["a zero explode limit", "d6!", "result.node.modifiers.0.limit", 0],
    [
      "a missing computed modifier argument result",
      "3d6kh(d4)",
      "result.modifierArguments",
      DELETE,
    ],
    [
      "a computed modifier argument result with the wrong count",
      "3d6kh(d4)",
      "result.modifierArguments",
      [],
    ],
    [
      "an out-of-range computed modifier argument index",
      "3d6kh(d4)",
      "result.modifierArguments.0.modifierIndex",
      1,
    ],
    [
      "a negative computed modifier argument index",
      "3d6kh(d4)",
      "result.modifierArguments.0.modifierIndex",
      -1,
    ],
    [
      "an unsafe computed modifier argument index",
      "3d6kh(d4)",
      "result.modifierArguments.0.modifierIndex",
      Number.MAX_SAFE_INTEGER + 1,
    ],
    [
      "a computed modifier argument associated with a numeric modifier",
      "3d6kh(d4)!",
      "result.modifierArguments.0.modifierIndex",
      1,
    ],
    [
      "duplicate computed modifier argument indexes",
      "3d6dh(d4)kh(d4)",
      "result.modifierArguments.1.modifierIndex",
      1,
    ],
    [
      "a fractional computed modifier argument value",
      "3d6kh(d4)",
      "result.modifierArguments.0.result.value",
      1.5,
    ],
    [
      "a negative computed modifier argument value",
      "3d6kh(d4)",
      "result.modifierArguments.0.result.value",
      -1,
    ],
    [
      "an unsafe computed modifier argument value",
      "3d6kh(d4)",
      "result.modifierArguments.0.result.value",
      Number.MAX_SAFE_INTEGER + 1,
    ],
    [
      "a computed argument result associated with the wrong source",
      "3d6kh(d4)",
      "result.modifierArguments.0.result.node.expression",
      { type: "number", value: 1 },
    ],
    [
      "a computed argument node with a different primitive value",
      "3d6kh(2)",
      "result.modifierArguments.0.result.node.expression.value",
      3,
    ],
    [
      "modifier arguments on a numeric modifier",
      "3d6kh1",
      "result.modifierArguments",
      [],
    ],
    ["a fractional re-roll limit", "d6r", "result.node.modifiers.0.limit", 1.5],
    [
      "an unsafe unique limit",
      "d6u",
      "result.node.modifiers.0.limit",
      Number.MAX_SAFE_INTEGER + 1,
    ],
    [
      "a non-finite explode limit",
      "d6!",
      "result.node.modifiers.0.limit",
      { $number: "Infinity" },
    ],
    [
      "a re-roll alias with a conflicting limit",
      "d6ro",
      "result.node.modifiers.0.limit",
      2,
    ],
    [
      "an invalid modifier limit in a nested AST",
      "{d6!, d8}",
      "result.node.expressions.0.modifiers.0.limit",
      0,
    ],
    [
      "an invalid modifier amount in a nested AST",
      "{d6!, d8}",
      "result.node.expressions.0.modifiers.0.amount",
      0,
    ],
    [
      "a non-finite number in the notation",
      "2d6+1",
      "result.node.right.value",
      { $number: "Infinity" },
    ],
    ["an unknown operator", "2d6+1", "result.node.op", "&"],
    ["an unknown function", "floor(2.5)", "result.node.name", "eval"],
    ["a die without a name", "2d6", "result.node.die.name", ""],
    ["an unknown modifier", "4d6kh1", "result.node.modifiers.0.name", "magic"],
    ["a keep of 0 dice", "4d6kh1", "result.node.modifiers.0.qty", 0],
    [
      "an unknown compare operator",
      "4d6>3",
      "result.node.modifiers.0.rules.0.comparePoint.operator",
      "~",
    ],
    [
      "an invalid description",
      '4d6 "fire"',
      "result.node.description.style",
      "bold",
    ],
    ["a group without expressions", "{2d6}", "result.node.expressions", []],
    ["an invalid group member", "{2d6, 3}", "result.members.1.type", "member"],
  ])("%s throws an ImportError", (_, notation, path, value) => {
    const input = corrupt(notation, path, value);

    expect(() => Roll.import(input)).toThrow(ImportError);
    expect(() => Roll.import(toBase64(input))).toThrow(ImportError);
  });

  test("the error says where the data is invalid", () => {
    const input = corrupt("2d6", "result.rolls.1.value", "x");

    expect(() => Roll.import(input)).toThrow(
      "Invalid import data at data.result.rolls[1].value: expected a number",
    );
  });

  test.each([
    [
      "a missing computed modifier argument result",
      "3d6kh(d4)",
      "result.modifierArguments",
      DELETE,
      "Invalid import data at data.result.modifierArguments: missing computed modifier arguments",
    ],
    [
      "a computed argument collection with the wrong length",
      "3d6kh(d4)",
      "result.modifierArguments",
      [],
      "Invalid import data at data.result.modifierArguments: expected one result for each computed modifier",
    ],
    [
      "a negative computed modifier index",
      "3d6kh(d4)",
      "result.modifierArguments.0.modifierIndex",
      -1,
      "Invalid import data at data.result.modifierArguments[0].modifierIndex: expected a non-negative safe integer",
    ],
    [
      "an unsafe computed modifier index",
      "3d6kh(d4)",
      "result.modifierArguments.0.modifierIndex",
      Number.MAX_SAFE_INTEGER + 1,
      "Invalid import data at data.result.modifierArguments[0].modifierIndex: expected a non-negative safe integer",
    ],
    [
      "a computed argument associated with a non-computed modifier",
      "3d6kh(d4)!",
      "result.modifierArguments.0.modifierIndex",
      1,
      "Invalid import data at data.result.modifierArguments[0].modifierIndex: doesn't reference a computed modifier",
    ],
    [
      "a negative computed modifier argument value",
      "3d6kh(d4)",
      "result.modifierArguments.0.result.value",
      -1,
      "Invalid import data at data.result.modifierArguments[0].result.value: expected a non-negative safe integer",
    ],
    [
      "an unsafe computed modifier argument value",
      "3d6kh(d4)",
      "result.modifierArguments.0.result.value",
      Number.MAX_SAFE_INTEGER + 1,
      "Invalid import data at data.result.modifierArguments[0].result.value: expected a non-negative safe integer",
    ],
    [
      "a malformed nested computed argument result",
      "3d6kh(d4)",
      "result.modifierArguments.0.result.inner.value",
      "not a number",
      "Invalid import data at data.result.modifierArguments[0].result.inner.value: expected a number",
    ],
  ])("%s reports its validation error", (_, notation, path, value, message) => {
    expect(() => Roll.import(corrupt(notation, path, value))).toThrow(message);
  });

  test("duplicate computed modifier argument results report the second index", () => {
    const data = dataOf("3d6dh(d4)kh(d4)") as {
      result: { modifierArguments: { modifierIndex: number }[] };
    };
    const [first, second] = data.result.modifierArguments;
    second.modifierIndex = first.modifierIndex;

    expect(() => Roll.import(JSON.stringify(data))).toThrow(
      "Invalid import data at data.result.modifierArguments[1].modifierIndex: duplicate modifier argument result",
    );
  });

  test("invalid JSON keeps the parser's error as the cause", () => {
    try {
      decode("{");
    } catch (error) {
      expect(error).toBeInstanceOf(ImportError);
      expect((error as Error).cause).toBeInstanceOf(SyntaxError);
    }

    expect.assertions(2);
  });
});

describe("mapped result serialization", () => {
  test.each(["object", "json", "base64"] as const)(
    "round-trips nested map results through the %s format",
    (format) => {
      const source = new Roll("2d6map($$value * 1d4)", seeded());

      expect(Roll.import(source.export(format)).result).toEqual(source.result);
    },
  );

  test("rejects malformed full map expression results", () => {
    const data = dataOf("d6map($$value)") as unknown as {
      result: { rolls: { mapResult: { value: unknown } }[] };
    };
    data.result.rolls[0].mapResult.value = "invalid";

    expect(() => Roll.import(JSON.stringify(data))).toThrow(
      "Invalid import data at data.result.rolls[0].mapResult.value: expected a number",
    );
  });
});

describe("encode()", () => {
  test("defaults to an encoded object and supports each explicit format", () => {
    const data = toRollData(new Roll("1/0", seeded()));
    const encoded = encodeNumbers(data);
    const json = JSON.stringify(encoded);

    expect(encode(data)).toEqual(encoded);
    expect(encode(data, undefined)).toEqual(encoded);
    expect(encode(data, "object")).toEqual(encoded);
    expect(encode(data, "json")).toBe(json);
    expect(encode(data, "base64")).toBe(toBase64(json));
    expect(encoded.total).toEqual({ $number: "Infinity" });
  });
});
