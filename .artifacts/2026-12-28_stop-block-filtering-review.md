# Review: Stop-Block Filtering & `ask_question` Audit (Previous 2 Conversations)

**Date:** 2026-12-28
**Reviewed Conversations:**
- `c3f11be4-75e7-45ce-ba69-4d1d780e9fb8` (*Domush Plugin Overview Videos*, 2026-12-29T00:02Z–02:26Z — after `v1.2.7`)
- `31c751dd-36fb-4589-9045-10574b1c9d4f` (*Plugin And Update Review Shorts*, 2026-12-28T16:26Z–20:10Z — started before `v1.2.7` commit `053c5b5` at `16:52:54Z`, finished after)

**Code Under Review:** [hooks/stop-guard.js](file:///c:/GitHub/antigravity-plugin-suggest-next-steps/hooks/stop-guard.js) (`357` lines, SHA-256 matches installed plugin copy).

## Conversation Summary

| Conversation | User Inputs | `ask_question` Calls | Stop-Hook Blocks | Notes |
| --- | :---: | :---: | :---: | --- |
| `c3f11be4` | 12 | 4 (`@60`, `@200`, `@389`, `@394`) | 3 (`@59`, `@388`, `@393`) | 3 of 4 `ask_question` calls required Stop-hook rescue; `@390` was canceled by user follow-up `@391` |
| `31c751dd` | 11 | 6 (`@67`, `@277`, `@402`, `@787`, `@934`, `@960`) | 4 (`@66`, `@786`, `@933`, `@959`) | 4 of 6 `ask_question` calls required Stop-hook rescue; `@278` interleaved with background Job #205 |

In total, **7 of 10** `ask_question` cards across the two conversations only appeared because the Stop hook caught a missed call.

## Concrete Findings

### 1. `calledSubagentTool` (`send_message`) silently bypasses the Stop hook on idle turns ending with direct questions
- **Location:** [hooks/stop-guard.js:L20](file:///c:/GitHub/antigravity-plugin-suggest-next-steps/hooks/stop-guard.js#L20), [L274](file:///c:/GitHub/antigravity-plugin-suggest-next-steps/hooks/stop-guard.js#L274), [L282](file:///c:/GitHub/antigravity-plugin-suggest-next-steps/hooks/stop-guard.js#L282)
- **Evidence (both occurred after `v1.2.7`):**
  - `c3f11be4@383` (`fullyIdle: true`, subagent already killed at `@380`): ended with `"*(Note: Remaining 5-hour quota is ~7% before resuming any large production batch; resets in ~2h35m.)* How would you like to proceed?"`. `hasTrailingProsePrompt` returned `true`, yet `evaluateStopGuard` returned `{}` (ALLOW) solely because `send_message` ran at `@359`.
  - `31c751dd@916` (`fullyIdle: true`, all subagents finished/managed at `@907`): ended with `"Let me know if you'd like to wrap up here or start the next batch."`. `hasTrailingProsePrompt` returned `true`, yet `evaluateStopGuard` returned `{}` (ALLOW) solely because `send_message` ran earlier in the segment (`@820`, `@854`, `@871`, `@883`).
- **Root cause:** Any `send_message` call anywhere in a turn/segment sets `calledSubagentTool = true` permanently for the rest of that segment, even after the subagent completes or is killed and the primary agent stops directly to ask the user for input. (Subagents themselves are already excluded by the `/[/\\]subagents[/\\]/i` path guard at [L222](file:///c:/GitHub/antigravity-plugin-suggest-next-steps/hooks/stop-guard.js#L222).)

### 2. Unconditional `fullyIdle === false` bailout lets explicit user-facing questions escape while background work runs
- **Location:** [hooks/stop-guard.js:L219](file:///c:/GitHub/antigravity-plugin-suggest-next-steps/hooks/stop-guard.js#L219)
- **Evidence (all 4 occurred after `v1.2.7` while a background subagent or task was active):**
  - `c3f11be4@198`: `"Note: I haven't uploaded anything to YouTube yet. How would you like to proceed?"` (Stop hook did not fire; `ask_question` only happened at `@200` after a subagent message arrived 61 seconds later.)
  - `c3f11be4@236`: `"Which of these permanent safeguards do you want me to implement after (or alongside) the current batch?"` (User had to reply freeform.)
  - `c3f11be4@263`: `"How would you like to sequence finishing these 5 videos vs. moving those safeguards upstream into VCT?"` (User had to reply freeform.)
  - `31c751dd@691`: `"Let me know how you'd like to handle the **8 Shorts** once `task-667` finishes in ~2–3 minutes."` (No `ask_question` card shown.)
- **Root cause:** Returning `{}` immediately when `input.fullyIdle === false` makes sense for pure background-wait status updates, but skips the guard even when the assistant explicitly asks the user a question or requests input in prose.

### 3. `TRAILING_PROMPT_PATTERNS` misses real prompts and breaks on dots inside versions/filenames
- **Location:** [hooks/stop-guard.js:L88-L94](file:///c:/GitHub/antigravity-plugin-suggest-next-steps/hooks/stop-guard.js#L88-L94)
- **Evidence (currently returning `hasTrailingProsePrompt === false`):**
  - `31c751dd@932`: `"Let me know whether to move the unpublished `v4.1.1` tag or bump to `v4.1.2`."` — `[^.!?\n]*` terminates at the `.` inside `v4.1.1` and `v4.1.2` instead of using `(?:[^.!?\n]|\.(?!\s|$))*` (as `TRAILING_CLOSE_PATTERN` already does).
  - `c3f11be4@58`: `"Please confirm the exact plugin lineup, publishing privacy/schedule, and review checkpoint before I write the batch plan and start producing the videos."` — `confirm\s+(?:how|whether|if|which)` misses `please confirm ...` / `confirm the ...`.
  - `31c751dd@785`: `"Choose what you'd like to do next."` — `choose\s+(?:an option|how|below|your preferences)` misses `choose what` / `choose which`.
  - `31c751dd@958`: `"Ready to wrap up or kick off the next task."` — `ready for me to` misses `ready to wrap up or ...`.
  - (Also note: `c3f11be4@58`, `31c751dd@785`, `31c751dd@932`, and `31c751dd@958` were only caught by the fallback `actionToolCount >= 1` branch, which means they would have been silently allowed under `fullyIdle === false` or `calledSubagentTool === true`.)

### 4. False positive in `TRAILING_PROMPT_PATTERNS` on `"presenting next steps."`
- **Location:** [hooks/stop-guard.js:L92](file:///c:/GitHub/antigravity-plugin-suggest-next-steps/hooks/stop-guard.js#L92)
- **Evidence:** `31c751dd@779` — `"Waiting on the **10-second worker benchmark** (`task-775`: ...) before writing the final summary artifact and presenting next steps."`
- **Root cause:** `/(?:below|options?|next steps?)\s*[:.]\s*$/i` allows a trailing period after `"next steps"` instead of requiring a colon (`:`) when introducing options/next steps. If `hasTrailingProsePrompt` is elevated ahead of `fullyIdle === false` or `calledSubagentTool`, this bug would cause a false block on background-wait updates.

### 5. Earlier live miss confirmed already fixed by `v1.2.7`
- `31c751dd@81` (`16:34:10Z`): `"Let me know which update should take slot #4 before I start authoring and rendering the batch locally (with YouTube --dry-run validation at the end)."` occurred 18 minutes before commit `053c5b5` (`v1.2.7`, `16:52:54Z`). Replaying against current `hooks/stop-guard.js` returns `decision: "continue"` even with `continuationActive: true`.

## Recommended Next Steps

1. **Elevate `hasTrailingProsePrompt` ahead of `fullyIdle === false` and `calledSubagentTool`:** Wait-state bailouts (`fullyIdle === false`, `send_message` in the turn) should suppress the fallback "offer next steps after work" reminder — **not** an explicit prose question or `"Let me know..."` request directed at the user. Also ensure pure wait lines (no trailing prompt) remain allowed.
2. **Replace `[^.!?\n]*` with dot-safe `(?:[^.!?\n]|\.(?!\s|$))*` in `TRAILING_PROMPT_PATTERNS`** so version numbers (`v4.1.1`), decimals (`0.72`), and filenames (`publish.yml`, `README.md`) no longer truncate matches.
3. **Broaden `TRAILING_PROMPT_PATTERNS`** to catch:
   - `please confirm ...` / `confirm (the|your|our|these|those|which|how|whether|if|before)`
   - `choose (what|which|how|an option|one|below|your preferences)`
   - `let me know` variants even when not preceded by comma/`please`/`just` (while keeping negative tests for `"I'll let you know"` / pure narrative mentions)
   - `ready to wrap up or ...` / `how you'd like to ...` / `which of these ...`
4. **Tighten `/(?:below|options?|next steps?)\s*[:.]\s*$/i`** so `options:` / `next steps:` / `below:` (colon) trigger, while trailing declarative phrases like `"before ... presenting next steps."` do not.
5. **Add regression tests in [tests/test_pause_guard.test.js](file:///c:/GitHub/antigravity-plugin-suggest-next-steps/tests/test_pause_guard.test.js)** (or split into a dedicated test file to stay well under the 500-line ceiling) replaying every case above (`c3f11be4@58`, `198`, `236`, `263`, `383`; `31c751dd@81`, `691`, `779` negative, `785`, `916`, `932`, `958`).
6. **Consider removing `calledSubagentTool` suppression entirely (or scoping it to pending waits only)** after confirming whether any remaining wait case relies on it once `fullyIdle === false` + `BACKGROUND_WAIT_PATTERN` cover active waits.
7. **Sync installed plugin copy, bump to `v1.2.8`, update `README.md`/`CHANGELOG.md`, commit, push, and tag** after verification passes.
