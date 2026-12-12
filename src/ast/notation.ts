/**
 * Converts AST nodes back to notation.
 *
 * Parsed notation round-trips (`parse(nodeToNotation(parse(n)))` equals `parse(n)`), using the
 * canonical form of each token: e.g. `1d6` becomes `d6`, and `k3` becomes `kh3`. Parentheses are
 * added where the tree needs them, so nodes from the builders are written correctly too.
 */
import type {
  ComparePoint,
  DescriptionNode,
  DieNode,
  ExpressionNode,
  MatchSize,
  ModifierNode,
  PoolNode,
} from "./nodes.js";
import {
  formatCustomDieNumber,
  MAX_CUSTOM_DIE_FACES,
} from "../dice/custom-die-notation.js";
import {
  minPrecedenceForBinaryOperand,
  minPrecedenceForComparisonOperand,
  minPrecedenceForUnaryOperand,
  needsParentheses,
} from "./precedence.js";

/**
 * Converts an expression to canonical notation, e.g. a pool to `4d6kh3`.
 *
 * Parentheses may be added to preserve precedence. Parsed notation round-trips through the parser,
 * but arbitrary builder nodes need not: custom factories, unsupported `range` / `face` arguments,
 * and face lists above the notation limit use display-only `name(args)` forms. Ambiguous `!=`
 * comparisons may be written as `<>`.
 */
export function nodeToNotation(node: ExpressionNode): string {
  // inline descriptions end with a line break, which isn't needed at the very end
  return write(node).trimEnd();
}

/** Converts a modifier node to notation, e.g. `kh3`. */
export function modifierToNotation(modifier: ModifierNode): string {
  switch (modifier.name) {
    case "explode": {
      const prefix = `!${modifier.compound ? "!" : ""}${modifier.penetrate ? "p" : ""}`;
      return `${prefix}${modifier.limit ?? ""}${modifier.amount !== undefined ? `:${modifier.amount}` : ""}${comparePoint(modifier.comparePoint, prefix === "!" && modifier.limit === undefined && modifier.amount === undefined)}${writeMatchSize(modifier.matchSize)}`;
    }
    case "explode-matching-batch": {
      return `!m${modifier.limit ?? ""}${comparePoint(modifier.comparePoint)}${modifier.failureComparePoint === undefined ? "" : `f${comparePoint(modifier.failureComparePoint)}`}`;
    }
    case "target":
      return modifier.rules
        .map(
          (rule) =>
            `${rule.kind === "failure" ? "f" : ""}${comparePoint(rule.comparePoint, rule.kind === "success")}${rule.amount !== undefined ? `:${rule.amount}` : ""}${writeMatchSize(rule.matchSize)}`,
        )
        .join("");
    case "drop":
      return `d${modifier.end}${modifierQuantity(modifier.qty)}`;
    case "keep":
      return `k${modifier.end}${modifierQuantity(modifier.qty)}`;
    case "re-roll":
      return `r${modifier.once ? "o" : (modifier.limit ?? "")}${modifier.amount !== undefined ? `:${modifier.amount}` : ""}${comparePoint(modifier.comparePoint)}${writeMatchSize(modifier.matchSize)}`;
    case "unique":
      return `u${modifier.once ? "o" : (modifier.limit ?? "")}${comparePoint(modifier.comparePoint)}`;
    case "critical-success":
      return `cs${comparePoint(modifier.comparePoint)}${writeMatchSize(modifier.matchSize)}`;
    case "critical-failure":
      return `cf${comparePoint(modifier.comparePoint)}${writeMatchSize(modifier.matchSize)}`;
    case "sort":
      return `s${modifier.direction}`;
    case "max":
      return `max${modifier.value}`;
    case "min":
      return `min${modifier.value}`;
    case "map":
      return `map(${write(modifier.expression)})`;
  }
}

function writeMatchSize(size: MatchSize | undefined): string {
  if (size === undefined) {
    return "";
  }
  return size === "any" ? "#" : `#${size}`;
}

function write(node: ExpressionNode): string {
  switch (node.type) {
    case "number":
      return String(node.value);
    case "pool":
      return writePool(node);
    case "group":
      return `{${node.expressions.map(write).join(", ")}}${modifiers(node.modifiers)}${description(node.description)}`;
    case "binary": {
      const left = operand(
        node.left,
        minPrecedenceForBinaryOperand(node.op, "left"),
      );
      const right = operand(
        node.right,
        minPrecedenceForBinaryOperand(node.op, "right"),
      );

      return `${left}${node.op}${right}`;
    }
    case "comparison": {
      const minPrecedence = minPrecedenceForComparisonOperand();
      const left = endsWithPoolOrGroup(node.left)
        ? `(${write(node.left)})`
        : operand(node.left, minPrecedence);
      const right = operand(node.right, minPrecedence);

      return `${left}${node.op}${right}`;
    }
    case "unary":
      return `-${operand(node.operand, minPrecedenceForUnaryOperand())}`;
    case "paren":
      return `(${write(node.expression)})`;
    case "function":
      return `${node.name}(${node.args.map(write).join(", ")})`;
    case "conditional": {
      const condition = `(${write(node.condition)})`;
      const falseBranch = `(${write(node.falseBranch)})`;

      return node.trueBranch === null
        ? `${condition}?:${falseBranch}`
        : `${condition}?(${write(node.trueBranch)}):${falseBranch}`;
    }
    case "reference":
      return `${node.namespace === "system" ? "$$" : "$"}${node.path.join(".")}`;
  }
}

/** A following comparison token could otherwise be consumed as a modifier. */
function endsWithPoolOrGroup(node: ExpressionNode): boolean {
  switch (node.type) {
    case "pool":
    case "group":
      return true;
    case "binary":
      return endsWithPoolOrGroup(node.right);
    default:
      return false;
  }
}

function writePool(node: PoolNode): string {
  const qty =
    node.qty.type === "number" && node.qty.value === 1
      ? ""
      : parenthesised(node.qty);
  return `${qty}d${writeDie(node.die)}${modifiers(node.modifiers)}${description(node.description)}`;
}

/**
 * Writes the die after the `d`: `6`, `(2+3)`, `%`, `F`, `F.1`.
 *
 * Literal `range` and `face` dice use custom brace notation. User-registered dice and unsupported
 * expressions retain the display-only `name(args)` fallback.
 */
function writeDie(die: DieNode): string {
  const [first, ...rest] = die.args;

  if (die.name === "standard" && first && rest.length === 0) {
    return parenthesised(first);
  }

  if (die.name === "percentile" && !first) {
    return "%";
  }

  if (die.name === "fudge" && rest.length === 0) {
    if (!first) {
      return "F";
    }

    if (first.type === "number") {
      return `F.${first.value}`;
    }
  }

  if (die.name === "range") {
    const values = literalValues(die.args, 2);

    if (
      values?.length === 2 &&
      Number.isSafeInteger(values[0]) &&
      Number.isSafeInteger(values[1]) &&
      values[0] <= values[1]
    ) {
      return `{${formatCustomDieNumber(values[0])}...${formatCustomDieNumber(values[1])}}`;
    }
  }

  if (die.name === "face") {
    const values = literalValues(die.args, MAX_CUSTOM_DIE_FACES);

    if (values) {
      return `{${values.map(formatCustomDieNumber).join(",")}}`;
    }
  }

  return `${die.name}(${die.args.map(write).join(", ")})`;
}

function literalValues(
  args: readonly ExpressionNode[],
  maxLength: number,
): number[] | undefined {
  if (args.length === 0 || args.length > maxLength) {
    return undefined;
  }

  const values: number[] = [];

  for (const arg of args) {
    if (arg.type !== "number" || !Number.isFinite(arg.value)) {
      return undefined;
    }

    values.push(arg.value);
  }

  return values;
}

/** Writes the node, wrapped in parentheses if it binds looser than `minPrecedence`. */
function operand(node: ExpressionNode, minPrecedence: number): string {
  const notation = write(node);

  return needsParentheses(node, minPrecedence) ? `(${notation})` : notation;
}

/** Writes a qty / sides: a literal number, or an expression in parentheses. */
function parenthesised(node: ExpressionNode): string {
  return node.type === "number" || node.type === "paren"
    ? write(node)
    : `(${write(node)})`;
}

function modifierQuantity(quantity: number | ExpressionNode): string {
  if (typeof quantity === "number") {
    return String(quantity);
  }

  return quantity.type === "paren" ? write(quantity) : `(${write(quantity)})`;
}

function modifiers(nodes: readonly ModifierNode[]): string {
  return nodes.map(modifierToNotation).join("");
}

/**
 * Writes a compare point, e.g. `>=8`.
 *
 * `!=` straight after a plain `!`, or at the start of a target, would be read as (another) explode
 * (`!!=5` is a compound explode on `=5`, and `!=5` an explode on `=5`), so `notEqualAsDiamond`
 * writes the equivalent `<>` instead. The parser never produces these nodes, so parsed notation
 * still round-trips exactly.
 */
function comparePoint(
  point: ComparePoint | undefined,
  notEqualAsDiamond = false,
): string {
  if (!point) {
    return "";
  }

  const operator =
    notEqualAsDiamond && point.operator === "!=" ? "<>" : point.operator;

  return `${operator}${point.value}`;
}

function description(node: DescriptionNode | undefined): string {
  if (!node) {
    return "";
  }

  if (node.style === "inline") {
    return ` // ${node.text}\n`;
  }

  const escapedText = node.text.replace(/\\/g, "\\\\").replace(/"/g, '\\"');

  return ` "${escapedText}"`;
}
