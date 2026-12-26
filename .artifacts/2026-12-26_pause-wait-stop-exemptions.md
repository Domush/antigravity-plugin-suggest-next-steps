# Plan: Exempt Pause, Wait, Stop, and "Test It" Requests from Next-Step Prompts

**Date:** 2026-12-26

## Goal
Ensure that when a user directly asks the assistant to pause, wait, stop, hold off, or test it (either as a chat message such as `"Pause here"` or as an `ask_question` selection such as `A1: Pause`), neither the agent rule nor the `Stop` hook guard triggers a follow-up `ask_question` prompt.

## Implementation Steps
1. **`hooks/stop-guard.js`**
   - Add `extractUserRequestText(content)` to unwrap `<USER_REQUEST>...</USER_REQUEST>` payloads when present in `USER_INPUT` transcript entries so metadata tags do not interfere with intent matching.
   - Add `PAUSE_OR_HOLD_PATTERN` (leading/standalone directives, polite/first-person prefixes, and explicit trailing pause/wait/stop clauses) and export `isPauseOrOptOutRequest(text)` combining `OPT_OUT_PATTERN` and `PAUSE_OR_HOLD_PATTERN`.
   - Avoid matching hyphenated identifiers (such as `stop-guard`, `stop-hook`, `pause-resume`, `wait-list`) or regular feature prompts that merely mention those nouns/verbs (such as `"Fix the pause button"` or `"Update README and test it"`).
   - Expand `USER_DONE_ANSWER_PATTERN` to recognize `pause`, `wait`, `hold on`, `hold off`, `stand by`/`standby`, `test it`, and extended wrap-up/wait phrases (e.g., `Pause here until your 5-hour quota resets`, `Stop and wait`, `Wait until...`) in `A1:` answers.
2. **`rules/AGENTS.md`**
   - Expand **Handling Skip** to **Handling Skip, Pause, or Stop**, instructing the primary agent not to invoke `ask_question` when the user explicitly asks to pause, wait, stop, hold off, or test it.
3. **Documentation (`README.md`, `CHANGELOG.md`)**
   - Update `README.md` feature list with a concise, end-user-friendly note about respecting pause/wait/stop requests.
   - Add an `## [Unreleased]` entry in `CHANGELOG.md` summarizing the improvement in end-user-friendly terms.
4. **Tests (`tests/test_plugin.test.js`)**
   - Add positive and negative tests for `isPauseOrOptOutRequest`, `USER_INPUT` (plain and `<USER_REQUEST>`-wrapped), and `GENERIC` `A1:` answers covering:
     - `"Pause here until your 5-hour quota resets"`
     - `"pause"`, `"please pause for now"`, `"let's pause"`, `"wait"`, `"wait until quota resets"`, `"hold on"`, `"stand by"`, `"stop"`, `"stop here"`, `"stop for now"`, `"stop and wait"`, `"test it"`, `"let me test it"`, `"I'll test it"`
     - Trailing pause clauses like `"Finish this step and pause here until quota resets"`
     - Negative cases that must still trigger `decision: "continue"`: `"Fix stop-guard.js"`, `"Fix the pause button"`, `"Add a wait timeout and retry"`, `"Update README and test it"`, `"Wait time is too high"`, `"ensure phrases like pause or wait or stop or 'test it' don't trigger a new question"`, and task-oriented `A1:` answers.
5. **Verification**
   - Run `npm test` and confirm exit code `0` with all tests passing.
   - Re-read modified files or inspect `git diff` to verify zero leftover issues, and run the static audit gate if available.
   - Write `.artifacts/2026-12-26_pause-wait-stop-exemptions-summary.md`.

## Edge Cases Considered
- `<USER_REQUEST>` wrapper tags and `<ADDITIONAL_METADATA>` in transcript `USER_INPUT` entries.
- Polite/conversational prefixes (`ok, please pause`, `no, wait`, `actually, stop for now`).
- Hyphenated identifiers (`stop-guard`, `pause-resume`) vs em-dash/en-dash separators (`Pause — quota low`).
- First-person hold-off phrasing (`let me test it`, `I'll test it first`) vs compound task requests (`fix the bug and test it`).
- `ask_question` responses containing `(Recommended)` or parenthetical/dash notes (`A1: (Recommended) Pause for now — wait until quota resets`).
