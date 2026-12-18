import { rl, confirm } from "./terminal.js";
import { input, runAgent, summarize } from "./agent.js";
import { SUMMARIZE_THRESHOLD } from "./config.js";
import { instructions } from "./prompts.js";
import { readFileTool, listFilesTool } from "./tools.js";
import { delegateTaskTool } from "./subagent.js";
import { todoTool, resetTodos } from "./todo.js";

let controller: AbortController | null = null;

// The main agent can look around and keep a plan, but changes and tests go through the workers.
const mainTools = [readFileTool, listFilesTool, delegateTaskTool, todoTool];

// The main agent needs more steps than a worker: each delegation is one step.
const MAIN_MAX_STEPS = 20;

while(true){
  const line = (await rl.question("\n> ")).trim();

  if(!line) continue;
  if(line === "/exit")  break;
  if(line === "/clear") {
    if(await confirm(" Are you sure you want to clear the history? \n")){
      input.length = 0;
    }
    continue;
  }
  if(line === "/compact"){
    await summarize(input);
    continue;
  }

  // Each request gets a fresh plan.
  resetTodos();
  input.push({role: "user", content: line});
  const result = await runAgent(input, mainTools, instructions, "main", MAIN_MAX_STEPS);
  console.log("[done] ANSWER: ", result.text);

  // Safe point to compact: the turn is over, every function_call has its output.
  if(result.tokens >= SUMMARIZE_THRESHOLD){
    console.log(`[auto-compact] ${result.tokens} tokens >= ${SUMMARIZE_THRESHOLD}, compacting...`);
    await summarize(input);
  }
}

rl.close();
