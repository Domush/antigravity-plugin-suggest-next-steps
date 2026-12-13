# Next Steps Suggester: Deterministic Stop-Hook Guard & Rule Fix Summary

**Date:** 2026-12-13  
**Plan:** [.artifacts/2026-12-13_stop-hook-ask-question-guard.md](file:///C:/GitHub/antigravity-plugin-suggest-next-steps/.artifacts/2026-12-13_stop-hook-ask-question-guard.md)

## Implemented Changes

1. **Deterministic `Stop` Hook Guard ([hooks.json](file:///C:/GitHub/antigravity-plugin-suggest-next-steps/hooks.json), [hooks/stop-guard.js](file:///C:/GitHub/antigravity-plugin-suggest-next-steps/hooks/stop-guard.js)):**
   - Added a root-level `hooks.json` `Stop` handler invoking `node ./hooks/stop-guard.js`.
   - Reads the current conversation turn segment from `transcriptPath` (since the latest `USER_INPUT` or answered `ask_question` `GENERIC` response), allows clean stops when `ask_question` was invoked, `continuationActive === true`, `fullyIdle === false`, `terminationReason !== "NO_TOOL_CALL"`, subagent context (`/subagents/` or `send_message`), background-wait prose, or user opt-out phrases are detected.
   - Returns `{"decision":"continue","reason":"..."}` whenever a primary-agent turn ends with a trailing prose question/prompt (`?`, `below:`, `How would you like to proceed?`, prose option lists) or completes mutating/command work without calling `ask_question`.
2. **Rule Update ([rules/AGENTS.md](file:///C:/GitHub/antigravity-plugin-suggest-next-steps/rules/AGENTS.md)):**
   - Explicitly forbade trailing closing transition lines (`below:`, `?`, *"How would you like to proceed?"*) so assistant prose ends cleanly on a factual period before emitting `ask_question`, and documented `Stop`-hook recovery behavior.
3. **Packaging, Installer, Docs & Tests:**
   - Updated [package.json](file:///C:/GitHub/antigravity-plugin-suggest-next-steps/package.json) (`1.2.0`, added `hooks.json` and `hooks` to `files`), [plugin.json](file:///C:/GitHub/antigravity-plugin-suggest-next-steps/plugin.json) (`1.2.0`), [bin/cli.js](file:///C:/GitHub/antigravity-plugin-suggest-next-steps/bin/cli.js) (`filesToCopy` + `dirsToCopy`), [README.md](file:///C:/GitHub/antigravity-plugin-suggest-next-steps/README.md), [CHANGELOG.md](file:///C:/GitHub/antigravity-plugin-suggest-next-steps/CHANGELOG.md), and [tests/test_plugin.test.js](file:///C:/GitHub/antigravity-plugin-suggest-next-steps/tests/test_plugin.test.js).
   - Verified 5/5 test suites passing (`npm test`) and synced the updated `1.2.0` plugin files into `C:\Users\domus\.gemini\config\plugins\domush--suggest-next-steps`.
