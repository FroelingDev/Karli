import { FormulaSyntaxError, tokenize, type RefPart, type Token } from "./tokenize.js";

export type Node =
  | { kind: "num"; value: number }
  | { kind: "str"; value: string }
  | { kind: "bool"; value: boolean }
  | { kind: "err"; value: string }
  | { kind: "ref"; sheet?: string; start: RefPart; end?: RefPart }
  | { kind: "name"; name: string }
  | { kind: "call"; name: string; args: Node[] }
  | { kind: "unary"; op: "-" | "+"; arg: Node }
  | { kind: "percent"; arg: Node }
  | { kind: "binary"; op: string; left: Node; right: Node }
  | { kind: "range"; left: Node; right: Node }
  | { kind: "array"; rows: Node[][] }
  | { kind: "empty" };

/**
 * Pratt parser. Precedence (low→high): comparison, &, + -, * /, ^, unary minus, %, `:`.
 */
const BINARY: Record<string, number> = {
  "=": 1,
  "<>": 1,
  "<": 1,
  ">": 1,
  "<=": 1,
  ">=": 1,
  "&": 2,
  "+": 3,
  "-": 3,
  "*": 4,
  "/": 4,
  "^": 5,
};

export function parseFormula(formula: string): Node {
  const tokens = tokenize(formula).filter((t) => t.type !== "ws");
  let pos = 0;
  const peek = (): Token | undefined => tokens[pos];
  const next = (): Token => {
    const t = tokens[pos++];
    if (!t) throw new FormulaSyntaxError("Unexpected end of formula");
    return t;
  };

  function parseExpr(minPrec: number): Node {
    let left = parsePrefix();
    for (;;) {
      const t = peek();
      if (!t || t.type !== "op") break;
      if (t.value === "%") {
        pos++;
        left = { kind: "percent", arg: left };
        continue;
      }
      if (t.value === ":") {
        pos++;
        const right = parsePrefix();
        left = { kind: "range", left, right };
        continue;
      }
      const prec = BINARY[t.value];
      if (prec === undefined || prec < minPrec) break;
      pos++;
      // ^ is left-associative in spreadsheets
      const right = parseExpr(prec + 1);
      left = { kind: "binary", op: t.value, left, right };
    }
    return left;
  }

  function parsePrefix(): Node {
    const t = next();
    switch (t.type) {
      case "number":
        return { kind: "num", value: t.value };
      case "string":
        return { kind: "str", value: t.value };
      case "bool":
        return { kind: "bool", value: t.value };
      case "error":
        return { kind: "err", value: t.value };
      case "ref":
        return { kind: "ref", sheet: t.sheet, start: t.start, end: t.end };
      case "name":
        return { kind: "name", name: t.value };
      case "func": {
        const open = next();
        if (open.type !== "paren" || open.text !== "(") throw new FormulaSyntaxError("Expected (");
        const args: Node[] = [];
        if (peek()?.type === "paren" && peek()?.text === ")") {
          pos++;
          return { kind: "call", name: t.value, args };
        }
        for (;;) {
          const p = peek();
          if (p && (p.type === "sep" || (p.type === "paren" && p.text === ")"))) {
            args.push({ kind: "empty" });
          } else {
            args.push(parseExpr(0));
          }
          const sep = next();
          if (sep.type === "sep") continue;
          if (sep.type === "paren" && sep.text === ")") break;
          throw new FormulaSyntaxError("Expected , or )");
        }
        return { kind: "call", name: t.value, args };
      }
      case "op":
        if (t.value === "-" || t.value === "+") {
          // unary binds tighter than ^ in spreadsheets? No: -2^2 = 4 in Excel (unary first).
          const arg = parseUnaryOperand();
          return { kind: "unary", op: t.value, arg };
        }
        throw new FormulaSyntaxError(`Unexpected ${t.value}`);
      case "paren":
        if (t.text === "(") {
          const inner = parseExpr(0);
          const close = next();
          if (close.type !== "paren" || close.text !== ")") throw new FormulaSyntaxError("Expected )");
          return inner;
        }
        throw new FormulaSyntaxError("Unexpected )");
      case "brace": {
        if (t.text !== "{") throw new FormulaSyntaxError("Unexpected }");
        const rows: Node[][] = [[]];
        for (;;) {
          const item = parseExpr(0);
          rows[rows.length - 1]!.push(item);
          const sep = next();
          if (sep.type === "brace" && sep.text === "}") break;
          if (sep.type === "sep" && sep.text === ",") continue;
          if (sep.type === "sep" && sep.text === ";") {
            rows.push([]);
            continue;
          }
          throw new FormulaSyntaxError("Bad array");
        }
        return { kind: "array", rows };
      }
      default:
        throw new FormulaSyntaxError("Unexpected token");
    }
  }

  function parseUnaryOperand(): Node {
    // Unary minus applies to the following primary, including its %, ^ chain handled by caller.
    let node = parsePrefix();
    for (;;) {
      const t = peek();
      if (t?.type === "op" && t.value === "%") {
        pos++;
        node = { kind: "percent", arg: node };
        continue;
      }
      if (t?.type === "op" && t.value === ":") {
        pos++;
        node = { kind: "range", left: node, right: parsePrefix() };
        continue;
      }
      break;
    }
    return node;
  }

  const node = parseExpr(0);
  if (pos < tokens.length) throw new FormulaSyntaxError("Unexpected text after the formula");
  return node;
}
