# Plan: Stop-Guard Continuation Fix & Transcript Filter Improvements

**Date:** 2026-12-28  
**Repository:** `antigravity-plugin-suggest-next-steps`

## Goal
Resolve three root causes identified from reviewing the previous 5 primary conversations (`31c751dd`, `a162af19`, `29bafcca`, `c237b3c4`, `9fbc5423`) and all historical `"you didn't call"` / `"you still didn't"` / `"use the ask_question"` transcripts:

1. **Missed guards after `ask_question` answers (`continuationActive: true`):** Per Antigravity's `Stop` hook contract, `continuationActive` remains `true` until a new typed `USER_INPUT` message starts a turn. Because `ask_question` answers are recorded as `GENERIC` `A1:` entries rather than `USER_INPUT`, a single Stop-hook fire early in a turn silently disabled the guard for every subsequent completion after `ask_question` (observed in `31c751dd@81`, `29bafcca@31`, `c237b3c4@218`, `c237b3c4@244`, `c237b3c4@263`, and `efd7b5c4@25`).
2. **Pause/wrap-up filter precision (`"Pause after..."` & parenthetical remarks):**
   - Sentence-initial `"pause after ..."` and `"pause once ..."` (and trailing `pause after ... so I can ...`) were missed when preceded by context sentences (e.g., `2a271ddf@104`, `c998a064@518`).
   - Action selections containing a parenthetical future note mentioning pause (e.g., `9fbc5423@644`: `"Start implementing v4.0.0 right now (note: ... and pause before QA/audit until quota resets)."`) were falsely exempted by `TRAILING_CLOSE_PATTERN`.
3. **Prose-prompt detection (`"Let me know..."` & `"confirm how you'd like to proceed"`):**
   - `TRAILING_PROMPT_PATTERNS` missed `"Let me know which ...!"` (trailing `!`), `"let me know what/whether/where ..."`, `", let me know."`, `"let me know and we will ..."`, and `"confirm how you'd like to proceed"` (`c237b3c4@218`).

## Implementation Steps
1. **`hooks/stop-guard.js`**
   - Add `STOP_GUARD_MARKER` constant (`"Next Steps Suggester Stop-Hook Guard:"`).
   - Add `stripParentheticals(text)` helper (handles nested parentheses) and apply it only when checking `TRAILING_CLOSE_PATTERN` so parenthetical future notes never suppress active task selections.
   - Add `once` to `PAUSE_FOLLOW`, allow sentence-initial pause/wait/stop/hold directives (`SENTENCE_PAUSE_PATTERN`), and support trailing `pause after ... so I can ...` without exempting `stop after visual QA ... so you can approve`.
   - Broaden `TRAILING_PROMPT_PATTERNS` to catch `!` endings, `let me know (how|if|which|what|whether|where|and (i|we) will)`, trailing `, let me know.`, `please/just let me know`, `confirm (how|whether|if|which)`, and `how you(?:'d| would) like (?:me )?to proceed`.
   - Replace the unconditional `if (input.continuationActive === true) return {};` early exit with segment-aware loop breaking:
     - Continue scanning past a `GENERIC` `A1:` entry to record `lastUserIdx`.
     - If `continuationActive === true`, return `{}` unless `segmentStartIdx` is a `GENERIC` `A1:` entry, no `STOP_GUARD_MARKER` appears inside `turnEntries` (after `segmentStartIdx`), **and** a prior `STOP_GUARD_MARKER` appears between `lastUserIdx + 1` and `segmentStartIdx`.
     - Guarantee strict single-retry loop breaking inside every turn segment and zero interference with other plugins' `Stop` hooks.
2. **`rules/AGENTS.md`**
   - Note `"pause after..."` and `"pause once..."` in the clean-exit guidance, and remind the primary assistant not to end turns with prose invitations such as `"let me know..."` or `"confirm how you'd like to proceed"`.
3. **`tests/test_pause_guard.test.js`**
   - Leave `tests/test_plugin.test.js` untouched (currently 498/500 lines).
   - Add regression tests for:
     - `continuationActive: true` after a `Stop` hook → `ask_question` → `A1:` answer still guards the next completion, stops after 1 retry inside the same segment, and still respects `continuationActive: true` when no prior marker exists or on a `USER_INPUT` segment.
     - `"Pause after..."` / `"Pause once..."` positive cases and negative guards (`"no need to pause"`, `"Keep local-only rendering and stop after visual QA ... so you can approve"`, parenthetical `"Start implementing ... (note: ... and pause before QA/audit until quota resets)."`).
     - `hasTrailingProsePrompt` coverage for `"Let me know..."` variants and `"please confirm how you'd like to proceed."` while keeping factual sentences false.
4. **Documentation (`README.md`, `CHANGELOG.md`)**
   - Make targeted, end-user-friendly, present-tense updates describing the improved follow-up guard reliability and smarter pause detection (no internal identifiers, no historical references).
5. **Artifact & Verification**
   - Write `.artifacts/2026-12-28_stop-guard-filtering-and-continuation-summary.md`.
   - Run `npm test` and confirm all tests pass with zero warnings/errors.
   - Do not commit, push, or tag without user confirmation.

## Edge Cases
- **Multi-round `ask_question` in one user turn:** `guard@1` → `A1:` → `guard@2` → `A2:` → `guard@3` continues to guard each new sub-turn while breaking loops on any single retry.
- **Third-party `Stop` hook sets `continuationActive: true`:** Without `STOP_GUARD_MARKER` before `segmentStartIdx`, `stop-guard.js` fails open `{}`.
- **Nested parentheses in `A1:` options:** `stripParentheticals` loops until fixed point so inner `(~3h43m)` never breaks outer stripping.
- **Historical `efd7b5c4` nudges (2026-12-25 14:48–15:00):** Confirmed those occurred prior to `v1.2.3` (16:00) before the zero-tool fallback branch existed, and `efd7b5c4@25` additionally hit the `continuationActive: true` bug fixed here.

## Verification Strategy
- `npm test` (runs both `tests/test_plugin.test.js` and `tests/test_pause_guard.test.js`).
- Replay verification script against the real previous 5 transcripts (`31c751dd@81`, `29bafcca@31`, `c237b3c4@218`, `c237b3c4@244`, `9fbc5423@644`) with `continuationActive: true`.
