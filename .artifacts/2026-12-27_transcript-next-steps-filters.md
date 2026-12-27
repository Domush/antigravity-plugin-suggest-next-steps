# Plan: Transcript-Derived Next-Steps Filters & v1.2.6 Release

**Date:** 2026-12-27

## Goal
Expand and tighten the turn-end `Stop`-hook prompt guard and assistant protocol guidance based on real `ask_question` prompts, answers, and Stop-hook events audited across the 1,150 most recent Antigravity conversations (60 primary conversations, 527 `ask_question` calls, 72 guard triggers). Eliminate missed wrap-up / `"end here"` / `"leave as-is"` exemptions while fixing two live false-positive pause exemptions (`"Wait a moment and inspect..."` and `"Pause here to fix..."`). Prepare local patch release **v1.2.6** without pushing or tagging.

## Implementation Steps
1. **`hooks/stop-guard.js`**
   - Add negative guard patterns (**AGAINST** false exemptions):
     - `WAIT_AND_ACT_PATTERN`: Do not treat `wait (a moment|a sec|a minute|~?\d+s) and <action verb>` (e.g., `inspect`, `check`, `verify`, `run`, `push`, `test`, `deploy`, `review`) as a pause.
     - `PAUSE_TO_ACT_PATTERN`: Do not treat `pause (here|now|for now)? to <immediate engineering action verb>` (e.g., `fix`, `update`, `run`, `edit`, `build`, `push`, `commit`, `tag`) as a pause, while still exempting `pause here to conserve quota` and `pause here so I can review`.
     - `LEAVE_KEEP_THEN_ACT_PATTERN`: Do not treat `leave/keep ... as-is/untouched/unchanged` as a closer when followed by an agent follow-up action (`and review`, `stop the local preview server, and commit`, `and write`, etc.).
   - Add/expand positive exemption patterns (**FOR** clean wrap-up):
     - Expand `USER_DONE_ANSWER_PATTERN` to support `end`, `wrap up` (standalone or with `with no further ...` / `without ...`), `finish without ...`, `close out`, `conclude`, and `:` / `,` / `;` delimiters (fixes `"All done for now: keep..."` and `"Wrap up with no further actions"`).
     - Add `CLOSING_DIRECTIVE_PATTERN` for leading `wrap up`, `end here/now/for now/this session`, `finish here/for now/without ...`, `close out`, and `conclude` (without matching object-taking commands like `"end the process"` or `"close the PR"`).
     - Replace `TRAILING_PAUSE_PATTERN` with `TRAILING_CLOSE_PATTERN` matching trailing `pause`, `wait`, `stop`, `wrap up`, `end`, `finish`, `close out`, and `conclude` clauses, including `so I/you/we can ...`, `until/till ...`, `without ...`, and `with no further ...`.
     - Add `NO_FURTHER_ACTION_PATTERN` (for `no further action(s)/changes needed`, `nothing else needed`, and `ask_question` answers selecting `leave/keep ... as-is/as they are/untouched/unchanged` when not overridden by `LEAVE_KEEP_THEN_ACT_PATTERN`).
     - Add narrow `don't bother` opt-out (`(?:^|[\s,])don'?t\s+bother(?:[.!?\s]*$|\s+(?:with\s+(?:it|that|this)|for\s+now)\b)`) and standalone `SATISFACTION_CLOSER_PATTERN` (e.g., `"it's working great, now."` — must NOT match `"looks good, publish it"` or `"sounds good, do it"`).
2. **`rules/AGENTS.md`**
   - Update **Handling Skip, Pause, or Stop** to include `end here`, `wrap up`, `close out`, `conclude`, `leave as-is`, and `no further action` so the primary assistant wraps up cleanly without even needing the Stop hook.
3. **Tests (`tests/test_pause_guard.test.js`)**
   - Add regression tests covering every real transcript positive and negative case discovered in the audit (including `f381d43b`, `acf032de`, `66f5c8d3`, `561d3b50`, `ce640a0d`, `6c047ddf`, `9d90c50c`, `4a9e3acc`, `8406dbb6`, `efd7b5c4`, `7d5acbd9`, `51c7268d`).
4. **Release Prep (v1.2.6, local only)**
   - Bump `version` to `"1.2.6"` in `package.json` and `plugin.json`.
   - Update `CHANGELOG.md` and `README.md` with concise, end-user-friendly, zero-historical-reference wording.
5. **Verification**
   - Run `npm test` (must exit 0 with 0 failures).
   - Re-evaluate the saved scratch transcript dataset against the updated `hooks/stop-guard.js` to confirm zero regressions and verify every targeted case flipped as expected.
   - Run `git status` and `git diff --stat`, and write `.artifacts/2026-12-27_transcript-next-steps-filters-summary.md`.

## Edge Cases Considered
- Colon delimiter after `"All done for now:"` (`66f5c8d3`).
- Em-dash / en-dash / hyphen / comma / semicolon / parenthesis delimiters.
- Compound options ending with `"and wrap up here"` (`f381d43b` L486), `"and close out the task"`, `"and conclude"`.
- Trailing rationale `"so I can inspect/review..."` (`f381d43b`).
- Action-taking lookalikes: `"Wait a moment and inspect npm..."`, `"Wait ~60s and check..."`, `"Pause here to fix..."`, `"Leave PR #5 as-is for now and review the other open PR #6"`, `"looks good, publish it"`, `"sounds good, do it"`, `"Close the PR with a comment and implement..."`.
- Object-taking verbs: `"End the process"`, `"Stop the local preview server, commit and push..."`, `"Finish the remaining tasks"`.
- Keep `hooks/stop-guard.js` cleanly structured and well under the 500-line ceiling.
