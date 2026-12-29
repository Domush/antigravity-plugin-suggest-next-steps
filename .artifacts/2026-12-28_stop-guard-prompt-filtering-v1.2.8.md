# Plan: Stop-Guard Prompt Filtering & Subagent Suppression Fixes (v1.2.8)

**Date:** 2026-12-28
**Target Version:** `1.2.8`
**Source Review:** [.artifacts/2026-12-28_stop-block-filtering-review.md](file:///c:/GitHub/antigravity-plugin-suggest-next-steps/.artifacts/2026-12-28_stop-block-filtering-review.md)

## Goal
Eliminate every real post-`v1.2.7` false allow observed in conversations `c3f11be4` and `31c751dd` where the primary agent asked the user a direct question, invited confirmation, or said `"Let me know..."` without invoking `ask_question`, while preventing false positives on background-wait status lines.

## Detailed Implementation Steps

1. **Remove `calledSubagentTool` (`send_message`) suppression in [hooks/stop-guard.js](file:///c:/GitHub/antigravity-plugin-suggest-next-steps/hooks/stop-guard.js):**
   - Subagents are already excluded by `/[/\\]subagents[/\\]/i`.
   - Active background waits are already covered by `fullyIdle === false` and `BACKGROUND_WAIT_PATTERN`.
   - Removing `SUBAGENT_TOOLS` and `calledSubagentTool` ensures an earlier `send_message` call never permanently suppresses prompt protection on the rest of a primary-agent segment (`c3f11be4@383`, `31c751dd@916`).

2. **Elevate explicit trailing prose-prompt checks above `fullyIdle === false` in [hooks/stop-guard.js](file:///c:/GitHub/antigravity-plugin-suggest-next-steps/hooks/stop-guard.js):**
   - Compute `lastPlannerWithText`, `lastText`, and `missingPromptForProseQuestion = hasTrailingProsePrompt(lastText)` after verifying `calledAskQuestion`, pause/opt-out, and `continuationActive` loop-breaking.
   - If `input.fullyIdle === false`, return `{}` **unless** `missingPromptForProseQuestion` is `true` — so pure background-wait updates stay silent while explicit questions like `c3f11be4@198`, `@236`, `@263`, and `31c751dd@691` immediately trigger `ask_question`.
   - Also keep `BACKGROUND_WAIT_PATTERN` from suppressing explicit trailing prose prompts (`missingPromptForProseQuestion`): a line like `*(Meanwhile, subagent is still running...)* Which of these safeguards do you want me to implement?` or `Let me know how you'd like to handle the 8 Shorts once task-667 finishes` MUST still trigger `ask_question`.

3. **Fix `TRAILING_PROMPT_PATTERNS` in [hooks/stop-guard.js](file:///c:/GitHub/antigravity-plugin-suggest-next-steps/hooks/stop-guard.js):**
   - Introduce `CLAUSE_TAIL = "(?:[^.!?\\n]|\\.(?!\\s|$))*"` (matching `TRAILING_CLOSE_PATTERN`) so version numbers (`v4.1.1`, `v4.1.2`), decimals (`0.72`), and filenames (`publish.yml`, `README.md`) do not truncate matches (`31c751dd@932`).
   - Broaden prompt triggers:
     - `please\s+confirm\b` and `confirm\s+(?:how|whether|if|which|the|your|our|these|those|before)\b` (`c3f11be4@58`)
     - `choose\s+(?:an\s+option|how|what|which|one|below|your\s+preferences)\b` (`31c751dd@785`)
     - `ready\s+(?:for\s+me\s+to|to\s+wrap\s+up|to\s+proceed|to\s+start|to\s+kick\s+off|when\s+you(?:'re|\s+are))\b` (Wait: careful not to match `"ready to use."` — scope to `"ready to wrap up or"`, `"ready to proceed or"`, `"ready to kick off"`, `"ready for me to"`)
     - `let\s+me\s+know\s+(?:how|if|which|what|whether|where|when|who|to|and\s+(?:i|we)\s+will)\b` and `(?:,\s*|\bplease\s+|\bjust\s+)let\s+me\s+know\b`
     - `how\s+you(?:'d|\s+would)\s+like\s+to\b` (covers `"how you'd like to wrap up or proceed"`, `"how you'd like to sequence..."`)
     - `which\s+of\s+(?:these|those|the\s+above)\b`
   - Fix the false positive in `/(?:below|options?|next steps?)\s*[:.]\s*$/i`: require a colon `:` after `below` / `options?` / `next steps?` (`/(?:below|options?|next steps?)\s*:\s*$/i`) so declarative status lines ending with `"presenting next steps."` (`31c751dd@779`) are NOT flagged as prompts.

4. **Add comprehensive regression tests in a new file `tests/test_prompt_filtering.test.js`:**
   - Replay every positive and negative case from `c3f11be4` and `31c751dd` (`c3f11be4@58`, `198`, `236`, `263`, `383`; `31c751dd@81`, `691`, `779`, `785`, `916`, `932`, `958`).
   - Verify `send_message` no longer suppresses `evaluateStopGuard` on primary-agent turns, while `/subagents/` paths still return `{}`.
   - Verify `fullyIdle: false` allows pure background waits (`31c751dd@779`, `c3f11be4@261`) while blocking explicit trailing prose prompts (`c3f11be4@198`, `236`, `263`, `31c751dd@691`).
   - Verify `continuationActive: true` still breaks loops after a single guard retry per segment and respects third-party Stop hooks.
   - Register `tests/test_prompt_filtering.test.js` in `package.json` `scripts.test`.

5. **Update docs & bump version to `1.2.8`:**
   - Update `rules/AGENTS.md` (mention `"please confirm..."`, `"choose what..."`, and that background work does not exempt explicit user questions from `ask_question`).
   - Update `README.md` and `CHANGELOG.md` (end-user friendly, zero historical/internal jargon, positive framing).
   - Bump `package.json` and `plugin.json` to `1.2.8`.

6. **Verify, sync, and release:**
   - Run `npm test` and `node C:\Users\domus\.gemini\config\plugins\domush--agent-team\scripts\audit-gate.js -f "<files>"`.
   - Sync updated files to `C:\Users\domus\.gemini\config\plugins\domush--suggest-next-steps` and verify SHA-256 hashes match.
   - Write `.artifacts/2026-12-28_stop-guard-prompt-filtering-v1.2.8-summary.md`.
   - Commit, `git push origin main`, then create and push annotated tag `v1.2.8`.

## Edge Cases Considered
- **Subagent wait + `BACKGROUND_WAIT_PATTERN` + trailing question:** Both `c3f11be4@236` and `31c751dd@691` mention background execution alongside a direct user prompt; explicit trailing prompts must win over `fullyIdle === false` and `BACKGROUND_WAIT_PATTERN`.
- **Declarative status ending in `"next steps."`:** `31c751dd@779` must return `hasTrailingProsePrompt === false` and `{}` under `fullyIdle === false`.
- **Version numbers & filenames containing dots:** `v4.1.1`, `v4.1.2`, `README.md`, `publish.yml` must not break `TRAILING_PROMPT_PATTERNS`.
- **Pause / opt-out / `User Skipped` / loop prevention:** Existing exemptions (`isPauseOrOptOutRequest`, `isDoneOrSkippedAskQuestionResult`, `continuationActive` single-retry guard) remain strictly ahead of `hasTrailingProsePrompt`, so pause/wrap-up turns never get blocked even if prose quotes a question.
- **Line ceiling:** Keep `hooks/stop-guard.js` well under 500 lines and place new tests in `tests/test_prompt_filtering.test.js` rather than inflating `tests/test_plugin.test.js` (498 lines) or `tests/test_pause_guard.test.js` (395 lines).
