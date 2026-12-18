import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { formatTodos, getTodos, resetTodos, todoTool } from "./todo.js";

const run = (args: unknown) => todoTool.execute(args) as string;

describe("todo tool", () => {
  let log: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    resetTodos();
    log = vi.spyOn(console, "log").mockImplementation(() => {});
  });

  afterEach(() => {
    log.mockRestore();
  });

  it("has a strict schema with a strict item object", () => {
    const { definition } = todoTool;
    expect(definition.name).toBe("todo");
    expect(definition.strict).toBe(true);
    const params = definition.parameters as any;
    expect(params.required).toEqual(["items"]);
    expect(params.additionalProperties).toBe(false);
    expect(params.properties.items.items.required).toEqual(["text", "done"]);
    expect(params.properties.items.items.additionalProperties).toBe(false);
  });

  it("returns, prints and stores the formatted list", () => {
    const result = run({
      items: [
        { text: "Find the bug", done: true },
        { text: "Fix add()", done: false },
        { text: "Run tests", done: false },
      ],
    });

    expect(result).toBe("[x] Find the bug\n[ ] Fix add()\n[ ] Run tests");
    expect(log).toHaveBeenCalledWith(`\n[todo]\n${result}`);
    expect(getTodos()).toEqual([
      { text: "Find the bug", done: true },
      { text: "Fix add()", done: false },
      { text: "Run tests", done: false },
    ]);
  });

  it("replaces the whole list on each call", () => {
    run({ items: [{ text: "A", done: false }, { text: "B", done: false }] });
    expect(run({ items: [{ text: "A", done: true }] })).toBe("[x] A");
    expect(getTodos()).toEqual([{ text: "A", done: true }]);
  });

  it("accepts an empty list to clear the plan", () => {
    run({ items: [{ text: "A", done: false }] });
    expect(run({ items: [] })).toBe("(empty list)");
    expect(getTodos()).toEqual([]);
  });

  it("resetTodos empties the stored list", () => {
    run({ items: [{ text: "A", done: false }] });
    resetTodos();
    expect(getTodos()).toEqual([]);
  });

  it("does not let callers change the stored list through getTodos", () => {
    run({ items: [{ text: "A", done: false }] });
    getTodos()[0].done = true;
    expect(getTodos()).toEqual([{ text: "A", done: false }]);
  });

  it("removes terminal escape sequences and line breaks from the text", () => {
    const result = run({
      items: [{ text: "\u001b[2J\u001b]0;pwned\u0007Fix\nit\r\u009b31m now\u007f", done: false }],
    });

    expect(result).not.toMatch(/[\u0000-\u001f\u007f-\u009f]/);
    expect(result).toBe("[ ] [2J ]0;pwned Fix it 31m now");
    const printed = log.mock.calls.map((c: unknown[]) => c.join(" ")).join("\n");
    expect(printed).not.toContain("\u001b");
    expect(printed).not.toContain("\u009b");
  });

  it.each([
    ["missing items", {}],
    ["extra argument", { items: [], append: true }],
    ["items not an array", { items: "Fix it" }],
    ["item not an object", { items: ["Fix it"] }],
    ["item is null", { items: [null] }],
    ["missing done", { items: [{ text: "Fix it" }] }],
    ["extra property", { items: [{ text: "Fix it", done: false, priority: 1 }] }],
    ["text not a string", { items: [{ text: 42, done: false }] }],
    ["done not a boolean", { items: [{ text: "Fix it", done: "yes" }] }],
    ["blank text", { items: [{ text: "  \n\t ", done: false }] }],
    ["only control characters", { items: [{ text: "\u001b\u0007", done: false }] }],
  ])("rejects %s and keeps the previous list", (_name, args) => {
    run({ items: [{ text: "Keep me", done: false }] });
    log.mockClear();

    expect(() => run(args)).toThrow(Error);
    expect(getTodos()).toEqual([{ text: "Keep me", done: false }]);
    expect(log).not.toHaveBeenCalled();
  });
});

describe("formatTodos", () => {
  it("formats one line per item", () => {
    expect(formatTodos([{ text: "A", done: true }, { text: "B", done: false }])).toBe("[x] A\n[ ] B");
  });
});
