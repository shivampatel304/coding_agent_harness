import type { Tool } from "./tools.js";

export type TodoItem = { text: string; done: boolean };

// The main agent's plan. It lives only in memory and is reset at the start of each user turn.
let todos: TodoItem[] = [];

export function resetTodos(): void {
  todos = [];
}

export function getTodos(): TodoItem[] {
  return todos.map((t) => ({ ...t }));
}

export function formatTodos(items: TodoItem[]): string {
  if (items.length === 0) return "(empty list)";
  return items.map((t) => `${t.done ? "[x]" : "[ ]"} ${t.text}`).join("\n");
}

// The text comes from the model, so remove control characters (including ESC, which starts
// terminal escape sequences, and line breaks, which would break the one-line-per-item format).
function cleanText(text: string): string {
  return text.replace(/[\u0000-\u001f\u007f-\u009f]/g, " ").replace(/\s+/g, " ").trim();
}

function parseItems(items: unknown): TodoItem[] {
  if (!Array.isArray(items)) throw new Error("items must be an array of { text, done } objects.");

  return items.map((item, i) => {
    if (typeof item !== "object" || item === null || Array.isArray(item)) {
      throw new Error(`items[${i}] must be an object { text, done }.`);
    }
    const keys = Object.keys(item);
    if (keys.length !== 2 || !keys.includes("text") || !keys.includes("done")) {
      throw new Error(`items[${i}] must have exactly the properties text and done.`);
    }
    const { text, done } = item as Record<string, unknown>;
    if (typeof text !== "string") throw new Error(`items[${i}].text must be a string.`);
    if (typeof done !== "boolean") throw new Error(`items[${i}].done must be true or false.`);

    const clean = cleanText(text);
    if (clean === "") throw new Error(`items[${i}].text is empty.`);
    return { text: clean, done };
  });
}

export const todoTool: Tool = {
  definition: {
    type: "function",
    name: "todo",
    description:
      "Track a multi-step task. Send the complete checklist each time to replace the previous one. The plan lives in memory and never touches files.",
    parameters: {
      type: "object",
      properties: {
        items: {
          type: "array",
          description: "The complete checklist, in order.",
          items: {
            type: "object",
            properties: {
              text: { type: "string", description: "One step, in a few words." },
              done: { type: "boolean", description: "true if the step is finished." },
            },
            required: ["text", "done"],
            additionalProperties: false,
          },
        },
      },
      required: ["items"],
      additionalProperties: false,
    },
    strict: true,
  },
  execute: (args) => {
    if (!args || typeof args !== "object" || Object.keys(args).length !== 1 || !Object.hasOwn(args, "items")) {
      throw new Error("todo requires exactly one argument, items.");
    }
    // Validate the entire update before replacing the previous plan.
    todos = parseItems(args.items);
    const formatted = formatTodos(todos);
    console.log(`\n[todo]\n${formatted}`);
    return formatted;
  },
};
