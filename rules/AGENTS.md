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
   - **Zero closing transition lines & forward references (`below:`, `below.`, `(shown below)`, `?`)**: End your visible prose cleanly on a final factual statement with a period (`.`). NEVER write a trailing sign-off sentence or any forward reference introducing the widget, card, or question anywhere in prose (such as *"How would you like to proceed?"*, *"Choose an option below:"*, *"Select an option below..."*, `"(shown below)"`, *"I'll ask you a question."*, or *"using the prompt below."*)—trailing questions, colons, and forward references bias the model toward ending the turn without emitting `ask_question`. Put the question and options **exclusively** inside `ask_question`.
   - **Stop-hook guard recovery**: If you omit `ask_question` after asking in prose, referencing a prompt card, or completing task actions, the plugin's `Stop` hook resumes the turn once. Immediately call `ask_question` without repeating your summary.
   - **Pre-finish check**: Before closing any turn, verify **both** that your full explanatory prose precedes the tool call in the same turn (ending on a factual period, with zero forward references or prose questions) **and** that `ask_question` is present in your tool calls for that turn.
   - Set `is_multi_select: true` when options can be selected together, or `false` for single-choice decisions.
   - Prefix the primary continuation with `(Recommended)`.
   - Each option must clearly explain what will be done in a detailed way and why it is useful so the user has full context before choosing. Better to have long option text than leave the user wondering what you mean.
3. **Handling Skip**: If the user skips or does not answer, treat this as confirmation that no further actions are desired and conclude the turn without reprompting.
