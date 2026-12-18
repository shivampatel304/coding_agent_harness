# terminal-agent

A small AI coding agent for the terminal, built from scratch in TypeScript to learn how
agent harnesses like Claude Code work.

It can find a bug, fix it, run the tests and report what it did. A main agent hands the work
to three worker agents: a **solver**, a **tester** and a **reviewer**.

There are no agent frameworks. It is about 500 lines of plain TypeScript on top of the
OpenAI Responses API, so every
part of the harness is visible and easy to change.

> **Status: learning project.** It is written to be read and understood, not to be a
> production tool. Read [Safety](#safety) before you point it at a real project.

---

## How it works in one picture

```
 you ──► main agent (orchestrator)       tools: read_file, list_files, delegate_task, todo
             │
             │  delegate_task({ role, task })
             ├──► solver    tools: read_file, list_files, edit_file
             ├──► tester    tools: read_file, list_files, run_command
             └──► reviewer  tools: read_file, list_files, git_diff
```

A typical run: the main agent asks the **solver** to fix the code, the **tester** to run the
tests, and the **reviewer** to check the diff. If the tests fail or the reviewer asks for
changes, it sends the work back to the solver (at most 3 rounds). Then it reports back to you.

---

## Quick start

**You need:** Node.js 20 or newer, git, and an OpenAI API key.

```bash
git clone <this-repo-url>
cd terminal-agent

# 1. Add your settings (the .env file lives in the repo root)
cp .env.example .env
#    then edit .env: set OPENAI_API_KEY and OPENAI_MODEL

# 2. Install and start
cd agent
npm install
npm start
```

You get a `>` prompt. Try the included example project, which has a deliberate bug:

```
> Fix the failing tests in ../playground. The test command is: cd ../playground && node --test
```

The agent asks before it edits a file or runs a command. Type `y` to allow.

> **Tip:** the reviewer looks at `git diff`, which shows only uncommitted changes. Start with a
> clean working tree so it reviews only the agent's change.

### Commands at the prompt

| Command    | What it does |
|------------|--------------|
| `/exit`    | Quit |
| `/clear`   | Forget the conversation (asks first) |
| `/compact` | Replace the conversation with a short summary to save tokens |

### Cost

Every step is a paid API call, and the model is **stateless**: each call resends the whole
conversation. With workers, one request can easily take 10 to 20 calls. The agent prints the
tokens used by every call. Start with a small model and small tasks.

---

## How the harness works

### 1. The agent loop ([`agent/src/agent.ts`](agent/src/agent.ts))

`runAgent` is the whole engine, and every agent (main and workers) uses it:

1. Send the history and the tool definitions to the model.
2. If the reply contains `function_call` items, run each tool and add a
   `function_call_output` with the same `call_id` to the history.
3. Repeat until the model answers without calling a tool, or a step limit is reached.

The model never runs anything itself. It only *asks*; our code decides whether and how to run it.
Tool errors go back to the model as text (`Error: ...`) so it can recover. The loop never
crashes on a tool error.

### 2. Tools ([`agent/src/tools.ts`](agent/src/tools.ts))

A tool is one object with both of its halves:

```ts
export const readFileTool: Tool = {
  definition: { type: "function", name: "read_file", description: "...", parameters: {...}, strict: true },
  execute: (args) => readFileSync(args.path, "utf-8"),
};
```

- `definition` is all the model sees: the name, a description, and a JSON schema for the arguments.
- `execute` is what our code runs. It never leaves our process.

Each agent gets a plain list of tools. If a model asks for a tool that is not in *its* list,
it gets `Error: Unknown tool`. That is how a worker's limits are enforced: in code, not only
in the prompt.

| Tool | What it does | Asks you first? |
|---|---|---|
| `read_file` | Read a text file | no |
| `list_files` | List a folder (skips `node_modules` and `.git`) | no |
| `edit_file` | Replace one exact piece of text in a file | **yes** |
| `run_command` | Run a shell command (30 s timeout, output capped) | **yes** |
| `git_diff` | Run exactly `git diff` (no shell, no arguments) | no |
| `delegate_task` | Start a worker agent and return its report | no |
| `todo` | Main agent only: replace its in-memory checklist, print it and return it (reset each turn, touches no files) | no |

### 3. Subagents ([`agent/src/subagent.ts`](agent/src/subagent.ts))

A subagent is **a tool whose `execute` runs another agent loop**. When the main agent calls
`delegate_task({ role, task })`:

1. A **new, empty history** is created with just the task.
2. `runAgent` runs with that role's tools and prompt.
3. Only the worker's final report (capped at 4,000 characters) goes back to the main agent.

Why bother:

- **Clean context.** All the files a worker reads stay in the worker's history, which is
  thrown away. The main history only grows by one task and one report.
- **Least privilege.** The tester cannot edit, the solver cannot run commands, and the
  reviewer can only read. No worker gets `delegate_task`, so workers cannot start more workers.
- **Fresh eyes.** The reviewer has not seen the solver's reasoning, so it judges the actual diff.

The trade-off is that workers know nothing about the conversation. The main agent must put
everything a worker needs into the `task` text, and it has to relay results between workers.

### 4. Prompts ([`agent/src/prompts.ts`](agent/src/prompts.ts))

- The **main** prompt describes the solve → test → review → retry process and its stop rule.
- Each **worker** prompt says what the worker can and cannot do, and ends with a fixed report
  format (for example `RESULT: PASSED` or `VERDICT: CHANGES NEEDED`), so the main agent can
  act on it reliably.

### 5. Context compaction ([`agent/src/index.ts`](agent/src/index.ts))

The history grows with every call. After a turn, if it uses 70% of `MODEL_CONTEXT_WINDOW`,
the history is replaced by a model-written summary. Compaction only runs **between turns**,
when every `function_call` already has its output. Cutting a call away from its output would
make the API reject the next request.

---

## Project structure

```
terminal-agent/
├── agent/                  the agent (TypeScript, ES modules, run with tsx)
│   └── src/
│       ├── index.ts        entry point: the prompt loop, /commands, the main agent's tools
│       ├── agent.ts        runAgent (the loop) and summarize (compaction)
│       ├── subagent.ts     worker roles and the delegate_task tool
│       ├── tools.ts        the basic tools (definition + execute)
│       ├── todo.ts         the main agent's todo checklist tool
│       ├── edit-file.ts    exact find-and-replace used by edit_file
│       ├── prompts.ts      system prompts for the main agent and the workers
│       ├── config.ts       reads .env, creates the OpenAI client, compaction threshold
│       └── terminal.ts     readline and the y/N confirm prompt
├── playground/             tiny example project with a deliberate bug (node --test)
├── .env.example            copy to .env and fill in
└── LICENSE
```

Imports only point one way (`index → subagent → agent / tools`), so there are no circular imports.

### Extending it

- **Add a tool:** create a `Tool` object in `tools.ts`, then add it to an agent's list
  (`mainTools` in `index.ts`, or a role in `subagent.ts`).
- **Add a worker role:** add an entry to `roles` in `subagent.ts`, add its name to the
  `role` enum and the description of `delegate_task`, and write its prompt in `prompts.ts`.

### Useful scripts (run inside `agent/`)

| Script | What it does |
|---|---|
| `npm start` | Start the agent |
| `npm run typecheck` | Type-check without running anything (free, no API calls) |
| `npm test` | Run the unit tests with Vitest (free, no API calls) |

---

## Safety

This agent edits files and runs shell commands on your machine. The protections are simple:

- `edit_file` and `run_command` **ask for confirmation** every time. Read what you approve.
- `git_diff` runs without a shell, so the model cannot chain extra commands.
- Tool output is capped so one call cannot flood the context.

**Known gaps** (good next steps if you want to contribute or learn):

- `read_file` and `list_files` are **not limited to the project folder**, and do not block
  secrets files such as `.env`. The prompts ask the model not to read them, but that is not
  enforced in code yet.
- `run_command` runs **any** command you approve. A tester asked to "run the tests" could
  propose something else, so the confirmation prompt is the real safety check.
- There is no automatic mode without confirmations. Do not add one without sandboxing
  (for example, running inside Docker).

---

## References

- [How Claude Code works](https://code.claude.com/docs/en/how-claude-code-works)
- [Building Effective Agents](https://www.anthropic.com/engineering/building-effective-agents) (Anthropic). This project uses the *orchestrator-workers* pattern.
- [OpenAI function calling guide](https://developers.openai.com/api/docs/guides/function-calling)
- [Pi](https://github.com/earendil-works/pi): a small, readable agent harness, useful to compare against

## License

[MIT](LICENSE)
