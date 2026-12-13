# Next Steps Suggester: Deterministic Stop-Hook Guard & Rule Fix

**Date:** 2026-12-13  
**Repository:** `antigravity-plugin-suggest-next-steps` (`v1.2.0`)

## Root Cause Analysis

Transcript inspection of dropped `ask_question` turns revealed why the primary agent repeatedly ended turns with prose prompts (*"How would you like to proceed?"*, *"Select an option below if you'd like to run any follow-up step:"*, *"Choose how you'd like to refine or publish this below:"*) while emitting zero tool calls (`tool_calls: []`, `terminationReason: "NO_TOOL_CALL"`):

1. **Autoregressive End-of-Turn Trigger:** Writing a closing transition question (`?`) or widget pointer (`below:`) at the end of a long summary biases model decoding toward `<end_of_turn>` instead of entering function-call generation for `ask_question`.
2. **Missing Runtime Enforcement:** `suggest-next-steps` relied solely on prompt instructions in `rules/AGENTS.md` with no `hooks.json` `Stop` lifecycle hook to intercept premature `NO_TOOL_CALL` termination when `ask_question` was omitted.

## Implementation Plan

1. **Deterministic `Stop` Hook (`hooks.json`, `hooks/stop-guard.js`)**
   - Register a root-level `hooks.json` `Stop` command (`node ./hooks/stop-guard.js`, timeout 10s).
   - Inspect `stdin` payload (`terminationReason`, `continuationActive`, `fullyIdle`, `transcriptPath`, `lastUserInput`) and fail open `{}` on parse/IO errors.
   - Allow immediate stop (`{}`) when:
     - `terminationReason` is present and not `NO_TOOL_CALL`
     - `continuationActive === true` (strict single-retry loop breaker)
     - `fullyIdle === false` or prose indicates waiting on background tasks
     - Subagent context (`/subagents/` in path or `send_message` in current turn)
     - `ask_question` was already invoked in the current turn (including skipped-prompt turns)
     - User explicitly opted out (`no next steps`, `don't ask`, etc.)
   - Return `{"decision":"continue","reason":"..."}` when `ask_question` was omitted in the current turn AND either:
     - Closing prose contains a trailing question (`?`), choice/proceed invitation, `below:` pointer, or prose option list, OR
     - Substantive tool work (`write_file`, `edit_file`, `run_command`, `call_mcp_tool`, etc.) completed in the turn without offering interactive next steps.
2. **Rule Strengthening (`rules/AGENTS.md`)**
   - Prohibit closing transition sentences (`below:`, `How would you like to proceed?`, `Select an option below`) so prose ends cleanly on a factual period before emitting `ask_question`.
3. **Installer, Packaging, Docs & Tests**
   - Update `bin/cli.js` (`filesToCopy` + `dirsToCopy`) and `package.json` (`files`, version `1.2.0`) and `plugin.json` (`1.2.0`) so `hooks.json` and `hooks/` install and publish cleanly.
   - Update `README.md` and `CHANGELOG.md` following `AGENTS.md` documentation rules.
   - Add unit tests in `tests/test_plugin.test.js` covering all `stop-guard.js` branches and `hooks.json` schema.
   - Sync updated files into `C:\Users\domus\.gemini\config\plugins\domush--suggest-next-steps`.
