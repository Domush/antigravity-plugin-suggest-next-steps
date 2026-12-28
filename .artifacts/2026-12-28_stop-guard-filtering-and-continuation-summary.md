# Summary: Stop-Guard Continuation Fix & Transcript Filter Improvements

**Date:** 2026-12-28

## Root Causes Found
Reviewed the previous 5 primary conversations (`31c751dd`, `a162af19`, `29bafcca`, `c237b3c4`, `9fbc5423`) and all historical `"you didn't call"` / `"you still didn't"` / `"use the ask_question"` transcripts (17 user nudge hits across 9 conversations):

1. **Stale `continuationActive: true` disabled the guard after `ask_question` answers:** Per Antigravity's `Stop` hook contract, `continuationActive` remains `true` until a new `USER_INPUT` message starts a turn. Because `ask_question` answers are recorded as `GENERIC` `A1:` entries, one Stop-hook fire early in a turn silently suppressed the guard for every later completion in that turn (`31c751dd@81`, `29bafcca@31`, `c237b3c4@218`, `c237b3c4@244`, `c237b3c4@263`, `efd7b5c4@25`).
2. **Historical `efd7b5c4` nudges (2026-12-25 14:48–15:00):** Confirmed those occurred roughly one hour prior to `v1.2.3` (`8942e74`, 16:00), before the zero-tool fallback branch existed, and `efd7b5c4@25` also hit the `continuationActive: true` bug above.
3. **`"Pause after..."` / `"Pause once..."` and parenthetical false positives:**
   - Sentence-initial `"pause after ..."` and `"pause once ..."` preceded by context sentences were not exempted (`2a271ddf@104`, `c998a064@518`).
   - Action selections with a parenthetical future note mentioning pause (e.g., `9fbc5423@644`: `"Start implementing v4.0.0 right now (note: ... and pause before QA/audit until quota resets)."`) were falsely exempted by `TRAILING_CLOSE_PATTERN`.
4. **Missed `"Let me know..."` and `"confirm how you'd like to proceed"` tails:** `TRAILING_PROMPT_PATTERNS` missed trailing `!`, `let me know what/whether/where/and (i|we) will`, trailing `, let me know.`, `please/just let me know`, and `confirm how you'd like to proceed` (`c237b3c4@218`).

## Created / Modified Files
- [hooks/stop-guard.js](file:///c:/GitHub/antigravity-plugin-suggest-next-steps/hooks/stop-guard.js) (`357` lines)
  - Added `STOP_GUARD_MARKER`, `hasStopGuardMarker()`, and segment-aware `continuationActive` handling so a leftover `continuationActive: true` from an earlier guard fire in the same user turn no longer bypasses protection on subsequent `ask_question` (`A1:`) sub-turns, while still breaking loops after a single retry per segment and respecting third-party Stop hooks.
  - Added `stripParentheticals()` (nested-paren safe) and applied it when testing `TRAILING_CLOSE_PATTERN`.
  - Replaced `LEADING_PAUSE_PATTERN` with `SENTENCE_PAUSE_PATTERN`, added `once` to `PAUSE_FOLLOW`, and added narrow trailing `after ... so i can` support without exempting `stop after visual QA ... so you can approve`.
  - Broadened `TRAILING_PROMPT_PATTERNS` for `"Let me know..."` variants, `!` endings, `confirm (how|whether|if|which)`, and `how you(?:'d| would) like (?:me )?to proceed`.
- [rules/AGENTS.md](file:///c:/GitHub/antigravity-plugin-suggest-next-steps/rules/AGENTS.md)
  - Added `"let me know..."` and `"confirm how you'd like to proceed"` to the plain-text prohibition and `"Pause after..."` / `"Pause once..."` to the clean-exit examples.
- [tests/test_pause_guard.test.js](file:///c:/GitHub/antigravity-plugin-suggest-next-steps/tests/test_pause_guard.test.js) (`395` lines)
  - Added comprehensive regression coverage for `continuationActive: true` across multi-round `ask_question` turns, single-retry loop breaking, third-party continuations, `pause after` / `pause once` positive and negative cases, parenthetical action notes, and `"Let me know..."` / `"confirm how you'd like to proceed"` prompt detection. (`tests/test_plugin.test.js` left untouched at `498` lines.)
- [CHANGELOG.md](file:///c:/GitHub/antigravity-plugin-suggest-next-steps/CHANGELOG.md) & [README.md](file:///c:/GitHub/antigravity-plugin-suggest-next-steps/README.md)
  - Added end-user-friendly `1.2.7` release notes and refined the Guaranteed Prompt Cards feature bullet.
- [package.json](file:///c:/GitHub/antigravity-plugin-suggest-next-steps/package.json) & [plugin.json](file:///c:/GitHub/antigravity-plugin-suggest-next-steps/plugin.json)
  - Bumped version from `1.2.6` to `1.2.7`.
- [.artifacts/2026-12-28_stop-guard-filtering-and-continuation.md](file:///c:/GitHub/antigravity-plugin-suggest-next-steps/.artifacts/2026-12-28_stop-guard-filtering-and-continuation.md)
  - Plan artifact.

## Verification & Release
- `npm test`: **12/12 passing, 0 failed, 0 skipped**.
- Real transcript replay confirmed `decision=continue` (even with `continuationActive: true`) for `31c751dd@81`, `29bafcca@31`, `c237b3c4@218`, `c237b3c4@244`, `c237b3c4@263`, and `efd7b5c4@25`; `continue` for `9fbc5423@644`; `isPause=true` for `2a271ddf@104` and `c998a064@518`; `isPause=false` for `2a271ddf@117`; and `hasTrailingProsePrompt=true` for `c237b3c4@218` and `31c751dd@81`.
- Synced updated files to `C:\Users\domus\.gemini\config\plugins\domush--suggest-next-steps` with SHA-256 hash verification.
- Committed to `main`, pushed `main` to `origin`, and pushed annotated tag `v1.2.7`.
