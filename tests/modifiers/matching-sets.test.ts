import { createComparePoint, createNumber } from "../../src/ast/factory.js";
import type {
  CompareOperator,
  ComparePoint,
  MatchSize,
} from "../../src/ast/nodes.js";
import { ValidationError } from "../../src/errors/ValidationError.js";
import { modifiers } from "../../src/index.js";
import {
  createDieResult,
  excludeFromTotal,
  withCalculationValue,
  withFlags,
  withValue,
} from "../../src/results/die-result.js";
import type { GroupMemberResult } from "../../src/results/types.js";

const { findMatchingSets } = modifiers;

describe("findMatchingSets", () => {
  test.each<[number[], MatchSize, number[][]]>([
    [[], 2, []],
    [[6], 2, []],
    [[1, 2, 3], 2, []],
    [[6, 6], 2, [[0, 1]]],
    [[6, 3, 6], 2, [[0, 2]]],
    [[6, 6, 6], 2, [[0, 1]]],
    [
      [6, 6, 6, 6],
      2,
      [
        [0, 1],
        [2, 3],
      ],
    ],
    [
      [6, 3, 6, 3],
      2,
      [
        [0, 2],
        [1, 3],
      ],
    ],
    [
      [6, 3, 3, 6],
      2,
      [
        [0, 3],
        [1, 2],
      ],
    ],
    [[6, 3, 6, 6, 3], 3, [[0, 2, 3]]],
    [[6, 6, 6, 6, 6], 3, [[0, 1, 2]]],
    [
      [6, 6, 6, 6, 6, 6],
      3,
      [
        [0, 1, 2],
        [3, 4, 5],
      ],
    ],
    [[6, 6, 6, 6], 4, [[0, 1, 2, 3]]],
    [[6, 6], 3, []],
    [[6, 6], Number.MAX_SAFE_INTEGER, []],
    [
      [10, 3, 10, 7, 3, 10, 10, 5],
      2,
      [
        [0, 2],
        [1, 4],
        [5, 6],
      ],
    ],
    [[], "any", []],
    [[6], "any", []],
    [[6, 6], "any", [[0, 1]]],
    [[6, 6, 6], "any", [[0, 1, 2]]],
    [[6, 6, 6, 6], "any", [[0, 1, 2, 3]]],
    [[6, 6, 6, 6, 6], "any", [[0, 1, 2, 3, 4]]],
    [[6, 5, 4], "any", []],
    [
      [6, 5, 6, 5, 6],
      "any",
      [
        [0, 2, 4],
        [1, 3],
      ],
    ],
    [
      [4, 6, 5, 6, 4, 5, 6],
      "any",
      [
        [0, 4],
        [1, 3, 6],
        [2, 5],
      ],
    ],
    [
      [7, 6, 5, 5, 8, 6],
      "any",
      [
        [1, 5],
        [2, 3],
      ],
    ],
  ])("groups values %j with size %p", (values, size, expected) => {
    expect(findMatchingSets(values.map(createDieResult), size)).toEqual(
      expected,
    );
  });

  test.each<[CompareOperator, number[][]]>([
    ["=", [[1, 4]]],
    [
      "!=",
      [
        [0, 3],
        [2, 5],
      ],
    ],
    [
      "<>",
      [
        [0, 3],
        [2, 5],
      ],
    ],
    [">", [[2, 5]]],
    [
      ">=",
      [
        [1, 4],
        [2, 5],
      ],
    ],
    ["<", [[0, 3]]],
    [
      "<=",
      [
        [0, 3],
        [1, 4],
      ],
    ],
  ])("filters by %s7", (operator, expected) => {
    const items = [6, 7, 8, 6, 7, 8].map(createDieResult);

    expect(findMatchingSets(items, 2, createComparePoint(operator, 7))).toEqual(
      expected,
    );
    expect(
      findMatchingSets(items, "any", createComparePoint(operator, 7)),
    ).toEqual(expected);
  });

  test("keeps different qualifying values in separate sets", () => {
    const items = [6, 7, 8, 8].map(createDieResult);

    expect(findMatchingSets(items, 2, createComparePoint(">=", 6))).toEqual([
      [2, 3],
    ]);
  });

  test("excluded items cannot complete a set without a drop flag", () => {
    const included = createDieResult(10);
    const excluded = excludeFromTotal(included);

    expect(findMatchingSets([included, excluded], 2)).toEqual([]);
    expect(findMatchingSets([included, excluded], "any")).toEqual([]);
  });

  test("skips excluded indexes and includes items with a drop flag when useInTotal is true", () => {
    const included = createDieResult(10);
    const excluded = excludeFromTotal(included);
    const items = [
      withFlags(excluded, "drop"),
      withFlags(included, "drop"),
      excluded,
      included,
    ];

    expect(findMatchingSets(items, 2)).toEqual([[1, 3]]);
    expect(findMatchingSets(items.map(excludeFromTotal), 2)).toEqual([]);
    expect(findMatchingSets(items, "any")).toEqual([[1, 3]]);
    expect(findMatchingSets(items.map(excludeFromTotal), "any")).toEqual([]);
  });

  test("groups scored members of a roll group", () => {
    const items = [4, 2, 4].map((value): GroupMemberResult => ({
      type: "group-member",
      value,
      calculationValue: value,
      useInTotal: true,
      flags: [],
      result: { type: "number", node: createNumber(value), value },
    }));

    expect(findMatchingSets(items, 2)).toEqual([[0, 2]]);
    expect(findMatchingSets(items, "any")).toEqual([[0, 2]]);
  });

  test.each([2, "any"] as const)(
    "matches negative and decimal values, signed zero, and infinities, and skips NaN with %p",
    (size) => {
      const items = [
        -3,
        1.5,
        0,
        Infinity,
        -Infinity,
        NaN,
        -3,
        1.5,
        -0,
        Infinity,
        -Infinity,
        NaN,
      ].map(createDieResult);

      expect(findMatchingSets(items, size)).toEqual([
        [0, 6],
        [1, 7],
        [2, 8],
        [3, 9],
        [4, 10],
      ]);
      expect(findMatchingSets(items, size, createComparePoint("=", 0))).toEqual(
        [[2, 8]],
      );
    },
  );

  test.each([2, "any"] as const)(
    "uses current values for grouping and comparisons with %p",
    (size) => {
      const items = [
        withCalculationValue(withValue(createDieResult(2), 6), 1),
        withCalculationValue(createDieResult(6), -1),
        withCalculationValue(createDieResult(2), 1),
      ];

      expect(findMatchingSets(items, size)).toEqual([[0, 1]]);
      expect(findMatchingSets(items, size, createComparePoint("=", 6))).toEqual(
        [[0, 1]],
      );
    },
  );

  test("accepts frozen input and uses each index even when items share a reference", () => {
    const six = Object.freeze(createDieResult(6));
    const three = Object.freeze(createDieResult(3));
    const items = Object.freeze([six, three, three, six, six, six]);
    const expected = [
      [0, 3],
      [1, 2],
      [4, 5],
    ];

    expect(findMatchingSets(items, 2)).toEqual(expected);
    expect(findMatchingSets(items, 2)).toEqual(expected);
    expect(findMatchingSets(items, "any")).toEqual([
      [0, 3, 4, 5],
      [1, 2],
    ]);
    expect(findMatchingSets(items, "any")).toEqual([
      [0, 3, 4, 5],
      [1, 2],
    ]);
    expect(items).toEqual([6, 3, 3, 6, 6, 6].map(createDieResult));
  });

  test("finds complete disjoint sets of included values in a large pool", () => {
    const distinctValues = 100;
    const size = 3;
    const items = Array.from({ length: 20_000 }, (_, index) => {
      const item = createDieResult(index % distinctValues);
      return index < distinctValues ? excludeFromTotal(item) : item;
    });

    const sets = findMatchingSets(items, size);
    const indexes = sets.flat();

    expect(sets).toHaveLength(6_600);
    expect(new Set(indexes).size).toBe(indexes.length);
    expect(
      sets.every(
        (set) =>
          set.length === size &&
          set.every(
            (index) =>
              items[index].useInTotal &&
              items[index].value === items[set[0]].value,
          ),
      ),
    ).toBe(true);

    const variableSets = findMatchingSets(items, "any");
    expect(variableSets).toEqual(
      Array.from({ length: distinctValues }, (_, value) =>
        Array.from(
          { length: 199 },
          (_, index) => value + (index + 1) * distinctValues,
        ),
      ),
    );
  });

  test.each([
    0,
    1,
    -2,
    2.5,
    NaN,
    Infinity,
    -Infinity,
    Number.MAX_SAFE_INTEGER + 1,
    "2",
    "ANY",
    null,
    undefined,
    true,
    false,
    {},
    [],
  ])("rejects invalid size %p even for an empty input", (size) => {
    expect(() => findMatchingSets([], size as number)).toThrow(ValidationError);
  });

  test("rejects an unknown comparison operator with eligible input", () => {
    const point = { operator: "~", value: 1 } as unknown as ComparePoint;

    expect(() => findMatchingSets([createDieResult(1)], 2, point)).toThrow(
      ValidationError,
    );
  });
});
