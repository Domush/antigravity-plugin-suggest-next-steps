# Summary: Stop-Guard Prompt Filtering & Subagent Suppression Fixes (v1.2.8)

**Date:** 2026-12-28
**Review:** [.artifacts/2026-12-28_stop-block-filtering-review.md](file:///c:/GitHub/antigravity-plugin-suggest-next-steps/.artifacts/2026-12-28_stop-block-filtering-review.md)
**Plan:** [.artifacts/2026-12-28_stop-guard-prompt-filtering-v1.2.8.md](file:///c:/GitHub/antigravity-plugin-suggest-next-steps/.artifacts/2026-12-28_stop-guard-prompt-filtering-v1.2.8.md)

## Root Causes Resolved
1. **Removed segment-wide `send_message` (`calledSubagentTool`) suppression:** Primary-agent turns that coordinated with subagents earlier in the segment no longer bypass prompt protection when ending with direct user questions (`c3f11be4@383`, `31c751dd@916`). Subagent transcripts remain strictly excluded via `/[/\\]subagents[/\\]/i`.
2. **Elevated explicit trailing prose-prompt detection above `fullyIdle === false` and `BACKGROUND_WAIT_PATTERN`:** Pure background wait updates remain allowed, while direct user-facing questions or `"Let me know..."` requests written alongside background work now trigger `ask_question` immediately (`c3f11be4@198`, `@236`, `@263`; `31c751dd@691`).
3. **Made `TRAILING_PROMPT_PATTERNS` dot-safe and broadened invitation matching:** Extracted `CLAUSE_TAIL` (`(?:[^.!?\n]|\.(?!\s|$))*`) so version numbers (`v4.1.1`, `v4.1.2`) and filenames no longer truncate matches (`31c751dd@932`), and added matching for `please confirm ...`, imperative `confirm (the|your|our|these|those|before)`, `choose what/which`, `which of these/those/the above`, `how you('d| would) like to`, `let me know ...`, and `ready to (wrap up|proceed|start|kick off) or ...` (`c3f11be4@58`, `31c751dd@785`, `31c751dd@958`).
4. **Fixed `"presenting next steps."` false positive:** Changed `/(?:below|options?|next steps?)\s*[:.]\s*$/i` to require a colon (`:`), keeping declarative background-wait lines like `31c751dd@779` silent.

## Created / Modified Files
- [hooks/stop-guard.js](file:///c:/GitHub/antigravity-plugin-suggest-next-steps/hooks/stop-guard.js) (`362` lines)
- [tests/test_prompt_filtering.test.js](file:///c:/GitHub/antigravity-plugin-suggest-next-steps/tests/test_prompt_filtering.test.js) (`232` lines — new regression suite covering all 16 real transcript replay scenarios and loop-breaking checks)
- [tests/test_plugin.test.js](file:///c:/GitHub/antigravity-plugin-suggest-next-steps/tests/test_plugin.test.js) (`490` lines — updated obsolete `fullyIdle: false` / `send_message` assertion block to align with the new contract)
- [rules/AGENTS.md](file:///c:/GitHub/antigravity-plugin-suggest-next-steps/rules/AGENTS.md)
- [README.md](file:///c:/GitHub/antigravity-plugin-suggest-next-steps/README.md)
- [CHANGELOG.md](file:///c:/GitHub/antigravity-plugin-suggest-next-steps/CHANGELOG.md)
- [package.json](file:///c:/GitHub/antigravity-plugin-suggest-next-steps/package.json) & [plugin.json](file:///c:/GitHub/antigravity-plugin-suggest-next-steps/plugin.json) (bumped to `1.2.8` and added `test_prompt_filtering.test.js` to `scripts.test`)
- [.artifacts/2026-12-28_stop-block-filtering-review.md](file:///c:/GitHub/antigravity-plugin-suggest-next-steps/.artifacts/2026-12-28_stop-block-filtering-review.md)
- [.artifacts/2026-12-28_stop-guard-prompt-filtering-v1.2.8.md](file:///c:/GitHub/antigravity-plugin-suggest-next-steps/.artifacts/2026-12-28_stop-guard-prompt-filtering-v1.2.8.md)

## Verification
- `npm test`: **16/16 passing, 0 failed, 0 skipped**.
- `audit-gate.js` on `hooks/stop-guard.js`, `tests/test_plugin.test.js`, `tests/test_prompt_filtering.test.js`: **PASS (0 violations detected)**.
- Real transcript replay against `c3f11be4` and `31c751dd`: **16/16 matched expected** (`continue` on every real missed question including `fullyIdle: false` and `send_message` turns; `ALLOW` on `c3f11be4@261`, `c3f11be4@271`, `31c751dd@779`, and `31c751dd@962`).
