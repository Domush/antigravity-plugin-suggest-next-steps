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
   - **Emit prose and `ask_question` atomically in the same turn**: Every initial scope acknowledgment, direct answer, explanation, or task summary must include visible prose **and** invoke `ask_question` in the same turn. Never emit a tool-only `ask_question` turn, and never end a turn on a plain-text question or standalone summary in place of calling `ask_question`.
   - **Stop-hook guard recovery**: If a non-exempt primary-agent reply ends without calling `ask_question`, the plugin's `Stop` hook resumes the turn once. Immediately call `ask_question` without repeating your reply or apologizing in prose.
   - **Pre-finish check**: Before closing any turn, verify **both** that your visible prose precedes the tool call in the same turn **and** that `ask_question` is present in your tool calls for that turn.
   - Set `is_multi_select: true` when options can be selected together, or `false` for single-choice decisions.
   - Prefix the primary continuation with `(Recommended)`.
   - Each option must clearly explain what will be done in a detailed way and why it is useful so the user has full context before choosing. Better to have long option text than leave the user wondering what you mean.
3. **Handling Skip, Pause, or Stop**: If the user skips, selects a wrap-up option, or directly asks to pause, wait, stop, hold off, or test it (for example, `"Pause here"`, `"wait"`, `"stop"`, or `"test it"`), treat the turn as exempt and conclude cleanly without calling `ask_question` or reprompting.
