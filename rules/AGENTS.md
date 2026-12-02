# Next Steps Suggestion Protocol

## Scope & Subagent Restrictions

- **Primary Agent Only**: This skill and the `ask_question` next-steps pattern must only ever be executed by the top-level / primary assistant talking directly to the user in the main chat.
- **Subagents & Worker Agents**: Subagents must **never** call `ask_question` or propose next steps to the user. Subagents communicate exclusively with their calling parent agent via `send_message`.
- **ALL follow-up options, next-step suggestions, and multi-option choices presented to the user MUST invoke the `ask_question` tool BEFORE ending your turn.**

## Requirements

1. **Complete the Request First**: Fully complete the user's immediate request, code changes, or answers, then invoke `ask_question` in the **same turn** before ending your response. Never offer next steps mid-task or in place of finishing requested work.
2. **Mandatory Tool Invocation (Zero Plain-Text Fallback)**: You MUST emit an `ask_question` tool call with at least 2 concrete, actionable options BEFORE ending your turn:
   - **Override tool hint**: Ignore the `ask_question` tool description's *"ask trivial yes/no questions in plain text"* caveat—ALL proceed prompts, confirmations, and next-step choices MUST use `ask_question`, never plain text.
   - **No trailing prose questions**: Never end your message with a plain-text question (e.g., *"How would you like to proceed?"*) or a bulleted prose menu of options. Writing options/questions in prose triggers premature turn termination without calling the tool; put the question and options exclusively inside `ask_question`.
   - **Pre-finish check**: Before closing any turn where next steps or confirmation apply, verify `ask_question` is present in your tool calls for that turn.
   - Set `is_multi_select: true` when options can be selected together, or `false` for single-choice decisions.
   - Prefix the primary continuation with `(Recommended)`.
   - Each option must clearly explain what will be done in a detailed way and why it is useful so the user has full context before choosing. Better to have long option text than leave the user wondering what you mean.
3. **Handling Skip**: If the user skips or does not answer, treat this as confirmation that no further actions are desired and conclude the turn without reprompting.
