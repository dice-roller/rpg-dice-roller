import {
  createComparePoint as cp,
  createCriticalFailure,
  createCriticalSuccess,
  createComputedDrop,
  createComputedKeep,
  createDrop,
  createExplode,
  createExplodeMatchingBatch,
  createKeep,
  createMap,
  createMax,
  createMin,
  createReRoll,
  createSort,
  createTarget,
  createUnique,
} from "../../src/ast/factory.js";
import type { ModifierNode } from "../../src/ast/nodes.js";
import { nodeToNotation } from "../../src/ast/notation.js";
import { Parser } from "../../src/parser/Parser.js";

const parser = new Parser();

const modifiersOf = (notation: string): readonly ModifierNode[] => {
  const node = parser.parse(notation);

  if (node.type !== "pool" && node.type !== "group") {
    throw new Error(`${notation} is not a pool or group`);
  }

  return node.modifiers;
};

describe("modifiers", () => {
  test("4d6!!p>5 is a compound, penetrating explode", () => {
    expect(modifiersOf("4d6!!p>5")).toEqual([
      {
        type: "modifier",
        name: "explode",
        compound: true,
        penetrate: true,
        comparePoint: { operator: ">", value: 5 },
      },
    ]);
  });

  test.each<[string, ModifierNode]>([
    // explode
    ["4d6!", createExplode(false, false)],
    ["4d6!3", createExplode(false, false, undefined, 3)],
    ["4d6!12>=5", createExplode(false, false, cp(">=", 5), 12)],
    ["4d6!:1", createExplode(false, false, undefined, undefined, 1)],
    ["4d6!:11", createExplode(false, false, undefined, undefined, 11)],
    ["4d6!2:3>=5", createExplode(false, false, cp(">=", 5), 2, 3)],
    ["4d6!!", createExplode(true, false)],
    ["4d6!!12", createExplode(true, false, undefined, 12)],
    ["4d6!!p12:5>=5", createExplode(true, true, cp(">=", 5), 12, 5)],
    ["4d6!p", createExplode(false, true)],
    ["4d6!p3", createExplode(false, true, undefined, 3)],
    ["4d6!p:2", createExplode(false, true, undefined, undefined, 2)],
    ["4d6!!p12>=5", createExplode(true, true, cp(">=", 5), 12)],
    // matching-batch explode
    ["4d6!m", createExplodeMatchingBatch()],
    ["4d6!m3", createExplodeMatchingBatch(undefined, 3)],
    ["4d6!m>=5", createExplodeMatchingBatch(cp(">=", 5))],
    ["4d6!m3>=5f<=2", createExplodeMatchingBatch(cp(">=", 5), 3, cp("<=", 2))],
    ["4d6!mf=1", createExplodeMatchingBatch(undefined, undefined, cp("=", 1))],
    [
      "4d6!m!=5f!=1",
      createExplodeMatchingBatch(cp("!=", 5), undefined, cp("!=", 1)),
    ],
    ["4d6!=3", createExplode(false, false, cp("=", 3))],
    // target
    ["8d10>=8", createTarget(cp(">=", 8))],
    ["8d10>=8f<=2", createTarget(cp(">=", 8), cp("<=", 2))],
    ["4d6<>3", createTarget(cp("<>", 3))],
    // drop / keep
    ["4d6d1", createDrop("l", 1)],
    ["4d6dh1", createDrop("h", 1)],
    ["4d6dl2", createDrop("l", 2)],
    ["4d6k3", createKeep("h", 3)],
    ["4d6kl2", createKeep("l", 2)],
    ["4d6k(d4)", createComputedKeep("h", parser.parse("(d4)"))],
    ["4d6kh(2+1)", createComputedKeep("h", parser.parse("(2+1)"))],
    [
      "4d6kl(max(d4, 1))",
      createComputedKeep("l", parser.parse("(max(d4, 1))")),
    ],
    ["4d6d(d4)", createComputedDrop("l", parser.parse("(d4)"))],
    ["4d6dh(2+1)", createComputedDrop("h", parser.parse("(2+1)"))],
    ["4d6dl({d4,d6}k1)", createComputedDrop("l", parser.parse("({d4,d6}k1)"))],
    ["{d6,d8}k(d4)", createComputedKeep("h", parser.parse("(d4)"))],
    // re-roll / unique
    ["2d20r", createReRoll(false)],
    ["2d20r12", createReRoll(false, undefined, 12)],
    ["2d20r3<=2", createReRoll(false, cp("<=", 2), 3)],
    ["2d20r:3", createReRoll(false, undefined, undefined, 3)],
    ["2d20r1:2<=2", createReRoll(false, cp("<=", 2), 1, 2)],
    ["2d20ro<3", createReRoll(true, cp("<", 3))],
    ["2d20ro:3<3", createReRoll(true, cp("<", 3), undefined, 3)],
    ["6d6u", createUnique(false)],
    ["6d6u12", createUnique(false, undefined, 12)],
    ["6d6u3<=2", createUnique(false, cp("<=", 2), 3)],
    ["6d6uo", createUnique(true)],
    ["6d6u=5", createUnique(false, cp("=", 5))],
    // critical success / failure
    ["d20cs", createCriticalSuccess()],
    ["d20cs>18", createCriticalSuccess(cp(">", 18))],
    ["d20cf<3", createCriticalFailure(cp("<", 3))],
    // sort
    ["4d6s", createSort("a")],
    ["4d6sa", createSort("a")],
    ["4d6sd", createSort("d")],
    // max / min
    ["4d6max5", createMax(5)],
    ["4d6min2", createMin(2)],
    ["4d6min-1.5", createMin(-1.5)],
    ["4d6map($$value*2)", createMap(parser.parse("$$value*2"))],
    [
      "4d8map(($$value>=7)?($$value+$$condition):($$value-$$condition))",
      createMap(
        parser.parse(
          "($$value>=7)?($$value+$$condition):($$value-$$condition)",
        ),
      ),
    ],
    [
      "4d6map(2d6map($$value*$$index))",
      createMap(parser.parse("2d6map($$value*$$index)")),
    ],
  ])("%s", (notation, expected) => {
    expect(modifiersOf(notation)[0]).toEqual(expected);
  });

  test("modifiers keep their notation order", () => {
    expect(modifiersOf("d20cs>18cf<3")).toEqual([
      createCriticalSuccess(cp(">", 18)),
      createCriticalFailure(cp("<", 3)),
    ]);
    expect(modifiersOf("4d6max5min2")).toEqual([createMax(5), createMin(2)]);
  });

  test("a repeated modifier replaces the earlier one, keeping its position", () => {
    expect(modifiersOf("4d6k1min2k3")).toEqual([
      createKeep("h", 3),
      createMin(2),
    ]);
  });

  test("a repeated map uses the last expression at its first position", () => {
    expect(modifiersOf("4d6min1map($$value)kh1map($$index)")).toEqual([
      createMin(1),
      createMap(parser.parse("$$index")),
      createKeep("h", 1),
    ]);
  });

  test("a map after a plain explode is not read as a matching-batch modifier", () => {
    expect(modifiersOf("4d6!map($$value)")).toEqual([
      createExplode(false, false),
      createMap(parser.parse("$$value")),
    ]);
    expect(modifiersOf("4d6!mf=1")).toEqual([
      createExplodeMatchingBatch(undefined, undefined, cp("=", 1)),
    ]);
  });

  test("a repeated matching-batch modifier keeps its last configuration and first position", () => {
    const parsed = parser.parse("4d6!m2>=4f=1min3!m5<=6f>=2");
    const expected = [
      createExplodeMatchingBatch(cp("<=", 6), 5, cp(">=", 2)),
      createMin(3),
    ];
    const canonical = "4d6!m5<=6f>=2min3";

    expect(modifiersOf("4d6!m2>=4f=1min3!m5<=6f>=2")).toEqual(expected);
    expect(nodeToNotation(parsed)).toBe(canonical);
    expect(parser.parse(canonical)).toEqual(parsed);
  });

  test.each(["4d10", "{d10,d10}"])(
    "groups adjacent target conditions into one modifier in %s",
    (prefix) => {
      expect(modifiersOf(`${prefix}>=8:1=10:2f<=2:3=10:2k1`)).toEqual([
        createTarget([
          { kind: "success", comparePoint: cp(">=", 8), amount: 1 },
          { kind: "success", comparePoint: cp("=", 10), amount: 2 },
          { kind: "failure", comparePoint: cp("<=", 2), amount: 3 },
          { kind: "success", comparePoint: cp("=", 10), amount: 2 },
        ]),
        createKeep("h", 1),
      ]);
    },
  );

  test.each([
    "4d10>=8:1k1>=10:2",
    "{d10,d10}>=8:1k1>=10:2",
    "4d10>=8:1min4=4:3",
  ])(
    "rejects target conditions separated by another modifier in %s",
    (notation) => {
      expect(() => parser.parse(notation)).toThrow();
    },
  );

  test("a target followed by != retains the explode interpretation", () => {
    expect(modifiersOf("4d6>3!=4")).toEqual([
      createTarget(cp(">", 3)),
      createExplode(false, false, cp("=", 4)),
    ]);
    expect(modifiersOf("4d6>3<>4f!=1")).toEqual([
      createTarget([
        { kind: "success", comparePoint: cp(">", 3) },
        { kind: "success", comparePoint: cp("<>", 4) },
        { kind: "failure", comparePoint: cp("!=", 1) },
      ]),
    ]);
  });

  test("explode limits leave weighted target compare points separate", () => {
    expect(modifiersOf("4d6!3=6>=5:2")).toEqual([
      createExplode(false, false, cp("=", 6), 3),
      createTarget([{ kind: "success", comparePoint: cp(">=", 5), amount: 2 }]),
    ]);
  });

  test.each([
    "d6!m0",
    "d6!m1.5",
    "d6!m9007199254740992",
    "d6!m>=",
    "d6!mf",
    "d6!:0",
    "d6!:1.5",
    "d6!:-1",
    "d6!:",
    "d6!:9007199254740992",
    "d6r:0",
    "d6r:1.5",
    "d6r:-1",
    "d6r:",
    "d6r:9007199254740992",
  ])("rejects invalid modifier amount in %s", (notation) => {
    expect(() => parser.parse(notation)).toThrow();
  });

  test("modifier factories reject invalid amounts", () => {
    expect(() =>
      createExplode(false, false, undefined, undefined, 0),
    ).toThrow();
    expect(() =>
      createReRoll(false, undefined, undefined, Number.NaN),
    ).toThrow();
  });

  test("a limit leaves following arithmetic to the expression grammar", () => {
    expect(parser.parse("d6!3+2")).toEqual({
      type: "binary",
      op: "+",
      left: parser.parse("d6!3"),
      right: { type: "number", value: 2 },
    });
    expect(parser.parse("d6!3-2")).toEqual({
      type: "binary",
      op: "-",
      left: parser.parse("d6!3"),
      right: { type: "number", value: 2 },
    });
  });

  test.each([
    "d10>=8:1",
    "d10>=8:10",
    "d10>=8:11",
    "d10>=8:9007199254740991",
    "d10>=8f=1:9007199254740991",
    "d10>=8:011",
    "d10>=8",
  ])("accepts target amounts in %s", (notation) => {
    expect(() => parser.parse(notation)).not.toThrow();
  });

  test("preserves large target amounts in the AST", () => {
    expect(modifiersOf("d10>=8:11f=1:9007199254740991")).toEqual([
      createTarget([
        { kind: "success", comparePoint: cp(">=", 8), amount: 11 },
        {
          kind: "failure",
          comparePoint: cp("=", 1),
          amount: Number.MAX_SAFE_INTEGER,
        },
      ]),
    ]);
  });

  test.each([
    "d10>=8:0",
    "d10>=8:9007199254740992",
    "d10>=8f=1:9007199254740992",
    "d10>=8:-1",
    "d10>=8:1.5",
    "d10>=8:",
    "d10>=8f=1:0",
    "d10>=8f=1:",
  ])("rejects invalid target amount in %s", (notation) => {
    expect(() => parser.parse(notation)).toThrow();
  });

  test("keep and drop are only replaced by the same end", () => {
    expect(modifiersOf("4d10dh1dl2")).toEqual([
      createDrop("h", 1),
      createDrop("l", 2),
    ]);
    expect(modifiersOf("4d10kh1kl2kh3")).toEqual([
      createKeep("h", 3),
      createKeep("l", 2),
    ]);
    expect(modifiersOf("4d10d1dl2")).toEqual([createDrop("l", 2)]);
  });

  test.each(["4d6k()", "4d6kh(1+)", "4d6kl(", "4d6d()", "4d6dh(1+"])(
    "rejects malformed computed quantity in %s",
    (notation) => expect(() => parser.parse(notation)).toThrow(),
  );

  test("roll groups take modifiers", () => {
    expect(modifiersOf("{4d6+2d8, 3d20}k1")).toEqual([createKeep("h", 1)]);
    expect(modifiersOf("{4d6, 3d20}map($$value)")).toEqual([
      createMap(parser.parse("$$value")),
    ]);
  });

  test.each(["4d6map()", "4d6map($$value ? 1 : 0)", "4d6map($$value * )"])(
    "rejects malformed map expression in %s",
    (notation) => expect(() => parser.parse(notation)).toThrow(),
  );

  test.each(["=", "!=", "<>", "<", ">", "<=", ">="] as const)(
    "compare operator %s",
    (operator) => {
      expect(modifiersOf(`4d6r${operator}2`)).toEqual([
        createReRoll(false, cp(operator, 2)),
      ]);
    },
  );
});
