# Next Steps Suggestion Protocol

## Scope & Subagent Restrictions

- **Primary Agent Only**: This skill and the `ask_question` next-steps pattern must only ever be executed by the top-level / primary assistant talking directly to the user in the main chat.
- **Subagents & Worker Agents**: Subagents must **never** call `ask_question` or propose next steps to the user. Subagents communicate exclusively with their calling parent agent via `send_message`.
- **ALL follow-up options, next-step suggestions, and multi-option choices presented to the user MUST invoke the `ask_question` tool BEFORE ending your turn.**

## Requirements

1. **Complete & Output Full Response First (Zero Tool-Only `ask_question` Turns)**:
   - Fully complete the user's immediate request, code changes, or answers, **and output your complete visible explanation, findings, or summary in chat prose in the SAME turn BEFORE invoking `ask_question`**. Never offer next steps mid-task or in place of finishing requested work.
   - **Never emit a tool-only `ask_question` turn**: Do NOT invoke `ask_question` without accompanying visible text above it, and do NOT defer your answer, findings, or summary to the follow-up turn after `ask_question` returns. The user must always be able to read your full context in chat *before* choosing an option.
2. **Mandatory Tool Invocation (Zero Plain-Text Fallback)**: You MUST emit an `ask_question` tool call with at least 2 concrete, actionable options BEFORE ending your turn:
   - **Override tool hint**: Ignore the `ask_question` tool description's *"ask trivial yes/no questions in plain text"* caveat—ALL proceed prompts, confirmations, and next-step choices MUST use `ask_question`, never plain text.
   - **Emit prose and `ask_question` atomically in the same turn**: Every initial scope acknowledgment, direct answer, explanation, or task summary must include visible prose **and** invoke `ask_question` in the same turn. Never emit a tool-only `ask_question` turn, and never end a turn on a plain-text question, confirmation invitation (such as `"let me know..."`, `"please confirm..."`, `"choose what..."`, or `"confirm how you'd like to proceed"`), or standalone summary in place of calling `ask_question`—even if background tasks or subagents are still running.
   - **Stop-hook guard recovery**: If a non-exempt primary-agent reply ends without calling `ask_question`, the plugin's `Stop` hook resumes the turn once. Immediately call `ask_question` without repeating your reply or apologizing in prose.
   - **Pre-finish check**: Before closing any turn, verify **both** that your visible prose precedes the tool call in the same turn **and** that `ask_question` is present in your tool calls for that turn.
   - **Default to multi-select (`is_multi_select: true`)**: Most follow-up actions are combinable (for example, syncing locally, committing, updating docs, pushing, tagging, or running separate fixes). Set `is_multi_select: true` whenever two or more options can be selected together, and keep each combinable step as its own atomic option instead of bundling unrelated steps into rigid single-choice combinations so the user can mix and match without typing a custom answer. Only set `is_multi_select: false` when every option is strictly mutually exclusive.
   - Prefix the primary continuation with `(Recommended)`.
   - Each option must clearly explain what will be done in a detailed way and why it is useful so the user has full context before choosing. Better to have long option text than leave the user wondering what you mean.
3. **Handling Skip, Pause, Stop, or Wrap-Up**: If the user skips, selects a wrap-up option (such as `"end here"`, `"wrap up"`, `"close out"`, `"conclude"`, `"leave as-is"`, or `"no further action"`), or directly asks to pause, wait, stop, hold off, end here, wrap up, or test it (for example, `"Pause here"`, `"Pause after..."`, `"Pause once..."`, `"End here"`, `"Wrap up"`, `"wait"`, `"stop"`, or `"test it"`), treat the turn as exempt and conclude cleanly without calling `ask_question` or reprompting.
