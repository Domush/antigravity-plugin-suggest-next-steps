# Release v1.2.5 Summary: Exempt Pause, Wait, Stop, and "Test It" Requests

**Date:** 2026-12-26  
**Version:** `1.2.4` → `1.2.5`

## Files Modified / Created
- `hooks/stop-guard.js` — Added `extractUserRequestText(content)` to unwrap `<USER_REQUEST>...</USER_REQUEST>` transcript wrappers; added anchored `LEADING_PAUSE_PATTERN`, `STANDALONE_TEST_IT_PATTERN`, and `TRAILING_PAUSE_PATTERN` combined into exported `isPauseOrOptOutRequest(text)`; expanded `USER_DONE_ANSWER_PATTERN` and `isDoneOrSkippedAskQuestionResult` to strip leading `(Recommended)` prefixes and accept pause, wait, stop, hold, stand-by, and `"test it"` selections.
- `rules/AGENTS.md` — Updated **Handling Skip** to **Handling Skip, Pause, or Stop** with concise example phrase `"Pause here"` so the primary assistant concludes cleanly without invoking `ask_question`.
- `README.md` — Updated the feature bullet to reflect clean wrap-ups on skip, pause, wait, stop, and `"test it"` requests.
- `CHANGELOG.md` — Added `## [1.2.5] - 2026-12-26` entry describing the fix in end-user-friendly terms using `"Pause here"`.
- `package.json` — Bumped version to `1.2.5` and updated the `test` script to run both `tests/test_plugin.test.js` and `tests/test_pause_guard.test.js`.
- `plugin.json` — Bumped version to `1.2.5`.
- `tests/test_pause_guard.test.js` — Created focused unit and end-to-end tests covering `"Pause here"`, longer quota-reset regression phrasing, wait/stop/hold/`test it` inputs, `<USER_REQUEST>`-wrapped `USER_INPUT` entries, `GENERIC` `A1:` answers, and negative task-prompt cases (kept separate to maintain the 500-line file ceiling).
- `.artifacts/2026-12-26_pause-wait-stop-exemptions.md` — Added implementation plan artifact.
- `.artifacts/2026-12-26_pause-wait-stop-exemptions-summary.md` — Added this final implementation summary artifact.

## Behavior Changed
Direct requests to pause, wait, stop, hold off, stand by, or test it (such as `"Pause here"`, `"wait"`, `"stop"`, or `"test it"`)—whether sent as a chat message or selected from an `ask_question` card—no longer trigger a follow-up `ask_question` prompt or stop-hook continuation. Regular task prompts that merely contain those words (for example, `"Fix stop-guard.js"`, `"Update the pause button and test it"`, `"Wait time is too high"`, or `"Don't stop until the build passes"`) continue to receive next-step prompts as before.

## Verification & Sync
- Ran `npm test` (`node --test tests/test_plugin.test.js tests/test_pause_guard.test.js`): **10/10 passing**, exit code `0`.
- Verified line counts remain below 500 lines (`hooks/stop-guard.js`: 280, `tests/test_plugin.test.js`: 497, `tests/test_pause_guard.test.js`: 129).
- Committed locally on `main` without pushing or tagging.
- Synced updated plugin files to `C:\Users\domus\.gemini\config\plugins\domush--suggest-next-steps` and ran a smoke check against the installed `hooks/stop-guard.js`.
