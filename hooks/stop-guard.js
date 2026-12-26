import fs from "node:fs";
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

const LEADING_FILLER =
  "(?:(?:ok(?:ay)?|alright|yes|yeah|no|thanks?|thank\\s+you|please|just|let'?s|can\\s+you|could\\s+you|would\\s+you|will\\s+you|hey|hi|actually|for\\s+now)[,\\s—–-]+)*";
const SUBJECT_PREFIX =
  "(?:(?:i['’]?ll|i\\s+(?:will|want\\s+to|need\\s+to|would\\s+like\\s+to|'m\\s+going\\s+to|am\\s+going\\s+to)|we['’]?ll|we\\s+(?:will|should|need\\s+to|want\\s+to)|let\\s+me)\\s+)?";
const PAUSE_VERB =
  "(?:pause|wait|stop|hold\\s+(?:on|off|here|tight|up)|hold|stand\\s*by)";
const PAUSE_FOLLOW =
  "(?:[.,!?]*$|\\s+[—–-]\\s+|[—–]|[,;:]|\\s+(?:here|right\\s+here|there|a\\s+(?:sec|second|moment|bit|minute)|for\\s+(?:now|me|my|the|a\\s+(?:sec|second|moment|bit|minute)|it)|until|till|while|before|after|now|everything|work|working|all|this|it|and|so|please|on|up|by|back|off|first|then|right\\s+now|at\\s+this|when)\\b)";
const LEADING_PAUSE_PATTERN = new RegExp(
  `^${LEADING_FILLER}${SUBJECT_PREFIX}${PAUSE_VERB}${PAUSE_FOLLOW}`,
  "i"
);
const STANDALONE_TEST_IT_PATTERN = new RegExp(
  `^${LEADING_FILLER}${SUBJECT_PREFIX}test\\s+it(?:\\s+(?:first|myself|now|manually|locally|here|later|out|for\\s+now|before\\s+\\w+))?[.!?\\s]*$`,
  "i"
);
const TRAILING_PAUSE_PATTERN =
  /(?:[,;.!?]|\band\b|\bthen\b)\s*(?:please\s+|just\s+|let'?s\s+)?(?:pause|wait|stop)(?:\s+(?:here|right\s+here|there|for\s+now|and\s+wait|work|working|everything))?(?:\s+(?:until|till)\b[^.!?\n]*)?[.!?\s]*$/i;

const USER_DONE_ANSWER_LINE_PATTERN = /^A\d+:\s*(.+)$/gm;
const USER_DONE_ANSWER_PATTERN =
  /^(?:(?:user\s+skipped|skipped)\s*|(?:done|finish(?:ed)?|good|all\s+set|set|stop|pause|wait|wrap(?:ping)?\s+up|close)\s+(?:for\s+now|here|with\s+this|the\s+conversation)\b|(?:done|finished|stop|pause|wait|hold\s+(?:on|off|here)|stand\s*by|all\s+done|that(?:'s| is)\s+all|nothing\s+else|no\s+thanks?|skip|cancel|test\s+it)\s*(?:[.!]*$|\s+[—–-]\s+|\s*\())/i;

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
  const raw = fs.readFileSync(filePath, "utf8").replace(/^\uFEFF/, "");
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

function extractUserRequestText(content) {
  const text = String(content || "").trim();
  const match = text.match(/<USER_REQUEST>\s*([\s\S]*?)\s*<\/USER_REQUEST>/i);
  return (match ? match[1] : text).trim();
}

export function isPauseOrOptOutRequest(text) {
  const clean = extractUserRequestText(text);
  if (!clean) return false;
  return (
    OPT_OUT_PATTERN.test(clean) ||
    LEADING_PAUSE_PATTERN.test(clean) ||
    STANDALONE_TEST_IT_PATTERN.test(clean) ||
    TRAILING_PAUSE_PATTERN.test(clean)
  );
}

function isDoneOrSkippedAskQuestionResult(content) {
  if (typeof content !== "string" || !content) return false;
  for (const match of content.matchAll(USER_DONE_ANSWER_LINE_PATTERN)) {
    const answer = match[1].trim().replace(/^\(Recommended\)\s+/i, "");
    if (answer && (USER_DONE_ANSWER_PATTERN.test(answer) || isPauseOrOptOutRequest(answer))) {
      return true;
    }
  }
  return false;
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
  if (!input || typeof input !== "object") return {};
  if (input.terminationReason && input.terminationReason !== "NO_TOOL_CALL") return {};
  if (input.continuationActive === true) return {};
  if (input.fullyIdle === false) return {};

  const transcriptPath = String(input.transcriptPath || "").trim();
  if (!transcriptPath || /[/\\]subagents[/\\]/i.test(transcriptPath)) return {};

  const entries = parseJsonLines(transcriptPath);
  if (entries.length === 0) return {};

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
  if (
    segmentStartIdx >= 0 &&
    entries[segmentStartIdx]?.type === "GENERIC" &&
    isDoneOrSkippedAskQuestionResult(entries[segmentStartIdx].content)
  ) {
    return {};
  }
  const lastUserText =
    String(input.lastUserInput || (lastUserIdx >= 0 ? entries[lastUserIdx]?.content : "") || "").trim();
  if (isPauseOrOptOutRequest(lastUserText)) return {};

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

  if (calledAskQuestion || calledSubagentTool) return {};

  const lastText = lastPlannerWithText ? resolveFullContent(lastPlannerWithText, transcriptPath) : "";
  if (BACKGROUND_WAIT_PATTERN.test(lastText)) return {};

  const trimmedText = lastText.trim();
  if (!trimmedText) return {};

  const missingPromptForProseQuestion = hasTrailingProsePrompt(lastText);
  const missingNextStepsAfterWork = actionToolCount >= 1;

  let reason;
  if (missingPromptForProseQuestion) {
    reason = [
      "Next Steps Suggester Stop-Hook Guard: You ended your response with a question or option prompt in prose",
      "without invoking the `ask_question` tool, leaving the user with no clickable choices.",
      "Do NOT repeat your summary or write another prose question. Immediately invoke `ask_question` now with",
      "at least 2 concrete, actionable options (prefix the best continuation with `(Recommended)`).",
    ].join(" ");
  } else if (missingNextStepsAfterWork) {
    reason = [
      "Next Steps Suggester Stop-Hook Guard: You completed task actions in this turn without calling `ask_question`.",
      "Do NOT repeat your summary. Immediately invoke `ask_question` now to offer at least 2 logical next steps",
      "(prefix the primary continuation with `(Recommended)`).",
    ].join(" ");
  } else {
    reason = [
      "Next Steps Suggester Stop-Hook Guard: You ended your turn with a text reply without calling `ask_question`.",
      "Do NOT repeat your reply or apologize in prose. Immediately invoke `ask_question` now with",
      "at least 2 concrete, actionable options (prefix the primary continuation with `(Recommended)`).",
    ].join(" ");
  }

  return {
    decision: "continue",
    reason,
  };
}

function main() {
  let raw = "";
  try {
    raw = fs.readFileSync(0, "utf8");
  } catch {
    process.stdout.write("{}\n");
    return;
  }

  const cleaned = raw.replace(/^\uFEFF/, "");
  if (!cleaned.trim()) {
    process.stdout.write("{}\n");
    return;
  }

  try {
    const input = JSON.parse(cleaned);
    const result = evaluateStopGuard(input);
    process.stdout.write(`${JSON.stringify(result)}\n`);
  } catch {
    process.stdout.write("{}\n");
  }
}

const isDirectRun =
  process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isDirectRun) {
  main();
}
