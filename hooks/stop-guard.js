import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ACTION_TOOLS = new Set([
  "write_file",
  "edit_file",
  "run_command",
  "call_mcp_tool",
  "run_workflow",
  "swarm",
  "read_file",
  "search_web",
  "invoke_subagent",
  "manage_task",
  "ctx_search",
  "update_steps",
]);

const SUBAGENT_TOOLS = new Set(["send_message"]);

const OPT_OUT_PATTERN =
  /\b(no next steps|don'?t ask|do not ask|skip prompts?|no follow[- ]?up|just answer|without asking)\b/i;

const BACKGROUND_WAIT_PATTERN =
  /\b(?:(?:is|are|still|currently)\s+running\s+in\s+the\s+background|(?:i['’]ll|i\s+will|will|system\s+will)\s+notify\s+you\s+when\s+(?:it|they|the\s+\w+)\s+(?:finishes?|completes?|is\s+done|are\s+done)|waiting\s+for\s+(?:the\s+)?(?:task|build|command|render|job|process|subagent)\s+to\s+(?:finish|complete)|once\s+(?:it|the\s+(?:task|build|render|command|job|process|subagent))\s+(?:finishes|completes)\s*,?\s*(?:i['’]ll|i\s+will)|(?:i['’]ll|i\s+will)\s+report\s+back\s+(?:once|when))/i;

const FORWARD_REFERENCE_PATTERNS = [
  /\b(?:shown|listed|displayed|presented|provided|attached|available)\s+below\b/i,
  /\b(?:i['’]ll|i['’]m\s+(?:going|about)\s+to|i\s+am\s+(?:going|about)\s+to|i\s+will|let\s+me)\s+ask(?:\s+you)?\b/i,
  /\bask\s+you\s+(?:a|some)\s+questions?\b/i,
  /\bmultiple[- ]choice\s+card\b/i,
  /\bclickable\s+(?:options?|choices?|cards?)\b/i,
  /\bprompt\s+card\s+below\b/i,
  /\b(?:in|using|via)\s+the\s+(?:prompt|card|widget|options?)\s+below\b/i,
];

const TRAILING_PROMPT_PATTERNS = [
  /\?\s*$/,
  /\b(how would you like to proceed|what would you like to do next|which option|select an option|choose (?:an option|how|below|your preferences)|would you like (?:to|me to)|ready for me to|let me know (?:how|if|which)|next steps?\s*:)\b[^.!?\n]*[:.?)]?\s*$/i,
  /(?:below|options?|next steps?)\s*[:.]\s*$/i,
  /(?:^|\n)\s*(?:[-*]|\d+\.)\s+\(Recommended\)\s+/i,
];

function writeDebugLog({ decision, reason, actionToolCount = 0, transcriptPath = "" }) {
  if (process.env.SNS_DEBUG !== "1") return;
  try {
    const logPath =
      process.env.SNS_DEBUG_LOG || path.join(os.tmpdir(), "suggest-next-steps-stop-guard.log");
    const record = {
      timestamp: new Date().toISOString(),
      decision,
      reason,
      actionToolCount,
      transcriptFile: transcriptPath ? path.basename(transcriptPath) : "",
    };
    fs.appendFileSync(logPath, `${JSON.stringify(record)}\n`, "utf8");
  } catch {
    // Diagnostic logging must never break fail-open hook execution
  }
}

function extractToolNames(entry) {
  const names = [];
  if (!Array.isArray(entry?.tool_calls)) return names;
  for (const tc of entry.tool_calls) {
    const name = tc?.name || tc?.function?.name || "";
    if (name) names.push(String(name));
  }
  return names;
}

function parseJsonLines(filePath) {
  if (!filePath || !fs.existsSync(filePath)) return [];
  const raw = fs.readFileSync(filePath, "utf8");
  const out = [];
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    try {
      out.push(JSON.parse(trimmed));
    } catch {
      // Ignore partial or malformed log lines to remain fail-open
    }
  }
  return out;
}

function resolveFullContent(entry, transcriptPath) {
  const truncated = Array.isArray(entry?.truncated_fields) && entry.truncated_fields.includes("content");
  if (!truncated || !transcriptPath) return String(entry?.content || "");
  const fullPath = path.join(path.dirname(transcriptPath), "transcript_full.jsonl");
  if (!fs.existsSync(fullPath)) return String(entry?.content || "");
  const entries = parseJsonLines(fullPath);
  const match = entries.find((e) => e.step_index !== undefined && e.step_index === entry.step_index);
  return String(match?.content ?? entry?.content ?? "");
}

function stripMarkdownCodeAndQuotes(text) {
  return String(text || "")
    .replace(/```[\s\S]*?```/g, "")
    .replace(/~~~[\s\S]*?~~~/g, "")
    .replace(/`[^`\n]*`/g, "")
    .replace(/^[ \t]*>.*$/gm, "");
}

export function hasTrailingProsePrompt(text) {
  const clean = String(text || "").trim();
  if (!clean) return false;
  const prose = stripMarkdownCodeAndQuotes(clean);
  if (FORWARD_REFERENCE_PATTERNS.some((re) => re.test(prose))) return true;
  const tail = clean.slice(-2000);
  return TRAILING_PROMPT_PATTERNS.some((re) => re.test(tail));
}

export function evaluateStopGuard(input) {
  const finish = (result, reasonCode, actionToolCount = 0, transcriptPath = "") => {
    writeDebugLog({
      decision: result.decision || "allow",
      reason: reasonCode,
      actionToolCount,
      transcriptPath,
    });
    return result;
  };

  if (!input || typeof input !== "object") return finish({}, "invalid_input");
  if (input.terminationReason && input.terminationReason !== "NO_TOOL_CALL") {
    return finish({}, "termination_reason");
  }
  if (input.continuationActive === true) return finish({}, "continuation_active");
  if (input.fullyIdle === false) return finish({}, "not_fully_idle");

  const transcriptPath = String(input.transcriptPath || "").trim();
  if (!transcriptPath || /[/\\]subagents[/\\]/i.test(transcriptPath)) {
    return finish({}, "subagent_or_missing_transcript", 0, transcriptPath);
  }

  const entries = parseJsonLines(transcriptPath);
  if (entries.length === 0) return finish({}, "empty_transcript", 0, transcriptPath);

  let segmentStartIdx = -1;
  let lastUserIdx = -1;
  for (let i = entries.length - 1; i >= 0; i -= 1) {
    const entry = entries[i];
    if (entry?.type === "USER_INPUT" || entry?.source === "USER_EXPLICIT") {
      lastUserIdx = i;
      segmentStartIdx = Math.max(segmentStartIdx, i);
      break;
    }
    if (
      entry?.type === "GENERIC" &&
      typeof entry.content === "string" &&
      /\nA1:\s/.test(entry.content)
    ) {
      segmentStartIdx = i;
      break;
    }
  }

  const turnEntries = segmentStartIdx >= 0 ? entries.slice(segmentStartIdx + 1) : entries;
  const lastUserText =
    String(input.lastUserInput || (lastUserIdx >= 0 ? entries[lastUserIdx]?.content : "") || "").trim();
  if (OPT_OUT_PATTERN.test(lastUserText)) {
    return finish({}, "user_opt_out", 0, transcriptPath);
  }

  let calledAskQuestion = false;
  let calledSubagentTool = false;
  let actionToolCount = 0;
  let lastPlannerWithText = null;

  for (const entry of turnEntries) {
    if (entry?.type === "ASK_USER_QUESTION" || entry?.type === "USER_QUESTION") {
      calledAskQuestion = true;
    }
    if (entry?.type !== "PLANNER_RESPONSE") continue;

    for (const toolName of extractToolNames(entry)) {
      if (toolName === "ask_question") calledAskQuestion = true;
      if (SUBAGENT_TOOLS.has(toolName)) calledSubagentTool = true;
      if (ACTION_TOOLS.has(toolName)) actionToolCount += 1;
    }
    if (typeof entry.content === "string" && entry.content.trim().length > 0) {
      lastPlannerWithText = entry;
    }
  }

  if (calledAskQuestion) {
    return finish({}, "ask_question_called", actionToolCount, transcriptPath);
  }
  if (calledSubagentTool) {
    return finish({}, "subagent_tool_called", actionToolCount, transcriptPath);
  }

  const lastText = lastPlannerWithText ? resolveFullContent(lastPlannerWithText, transcriptPath) : "";
  if (BACKGROUND_WAIT_PATTERN.test(lastText)) {
    return finish({}, "background_wait", actionToolCount, transcriptPath);
  }

  const missingPromptForProseQuestion = hasTrailingProsePrompt(lastText);
  const missingNextStepsAfterWork = actionToolCount >= 1 && lastText.trim().length > 0;

  if (!missingPromptForProseQuestion && !missingNextStepsAfterWork) {
    return finish({}, "no_trigger", actionToolCount, transcriptPath);
  }

  const triggerCode = missingPromptForProseQuestion
    ? "missing_prompt_for_prose"
    : "missing_next_steps_after_work";

  const reason = missingPromptForProseQuestion
    ? [
        "Next Steps Suggester Stop-Hook Guard: You ended your response with a question or option prompt in prose",
        "without invoking the `ask_question` tool, leaving the user with no clickable choices.",
        "Do NOT repeat your summary or write another prose question. Immediately invoke `ask_question` now with",
        "at least 2 concrete, actionable options (prefix the best continuation with `(Recommended)`).",
      ].join(" ")
    : [
        "Next Steps Suggester Stop-Hook Guard: You completed task actions in this turn without calling `ask_question`.",
        "Do NOT repeat your summary. Immediately invoke `ask_question` now to offer at least 2 logical next steps",
        "(prefix the primary continuation with `(Recommended)`).",
      ].join(" ");

  return finish(
    {
      decision: "continue",
      reason,
    },
    triggerCode,
    actionToolCount,
    transcriptPath
  );
}

function main() {
  let raw = "";
  try {
    raw = fs.readFileSync(0, "utf8");
  } catch {
    writeDebugLog({ decision: "allow", reason: "stdin_read_error" });
    process.stdout.write("{}\n");
    return;
  }

  if (!raw.trim()) {
    writeDebugLog({ decision: "allow", reason: "empty_stdin" });
    process.stdout.write("{}\n");
    return;
  }

  try {
    const input = JSON.parse(raw);
    const result = evaluateStopGuard(input);
    process.stdout.write(`${JSON.stringify(result)}\n`);
  } catch {
    writeDebugLog({ decision: "allow", reason: "handler_error" });
    process.stdout.write("{}\n");
  }
}

const isDirectRun =
  process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isDirectRun) {
  main();
}
