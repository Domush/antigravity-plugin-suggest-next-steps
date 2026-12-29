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

const OPT_OUT_PATTERN =
  /\b(no next steps|don'?t ask|do not ask|skip prompts?|no follow[- ]?up|just answer|without asking)\b|(?:^|[\s,])don'?t\s+bother(?:[.!?\s]*$|\s+(?:with\s+(?:it|that|this)|for\s+now)\b)/i;

const ACTION_VERB_SOURCE =
  "(?:inspect|check|verify|re-?check|re-?run|re-?render|re-?voice|run|push|tag|test|deploy|review|publish|confirm|poll|retry|fix|update|edit|build|read|audit|open|send|commit|fetch|watch|monitor|query|look|refactor|patch|implement|write|add|remove|delete|debug|diagnose|investigate|create|generate|sync|install|apply|resolve|migrate|split|clean|start|execute|proceed|continue|tackle|draft|switch|stop\\s+the)\\b";

const PAUSE_ACTION_VERB_SOURCE =
  "(?:fix|update|edit|run|build|refactor|patch|implement|write|add|remove|delete|push|commit|tag|deploy|publish|debug|diagnose|investigate|create|generate|sync|install|apply|resolve|migrate|split|clean|re-?run|re-?render|re-?voice)\\b";

const LEADING_FILLER =
  "(?:(?:ok(?:ay)?|alright|yes|yeah|no|thanks?|thank\\s+you|please|just|let'?s|can\\s+you|could\\s+you|would\\s+you|will\\s+you|hey|hi|actually|for\\s+now)[,\\s—–-]+)*";
const SUBJECT_PREFIX =
  "(?:(?:i['’]?ll|i\\s+(?:will|want\\s+to|need\\s+to|would\\s+like\\s+to|'m\\s+going\\s+to|am\\s+going\\s+to)|we['’]?ll|we\\s+(?:will|should|need\\s+to|want\\s+to)|let\\s+me)\\s+)?";
const PAUSE_VERB =
  "(?:pause|wait|stop|hold\\s+(?:on|off|here|tight|up)|hold|stand\\s*by)";
const STOP_GUARD_MARKER = "Next Steps Suggester Stop-Hook Guard:";

const PAUSE_FOLLOW =
  "(?:[.,!?]*$|\\s+[—–-]\\s+|[—–]|[,;:]|\\s+(?:here|right\\s+here|there|a\\s+(?:sec|second|moment|bit|minute)|for\\s+(?:now|me|my|the|a\\s+(?:sec|second|moment|bit|minute)|it)|until|till|while|before|after|once|now|everything|work|working|all|this|it|and|so|please|on|up|by|back|off|first|then|right\\s+now|at\\s+this|when)\\b)";
const SENTENCE_PAUSE_PATTERN = new RegExp(
  `(?:^|[.!?\\n]\\s+)${LEADING_FILLER}${SUBJECT_PREFIX}${PAUSE_VERB}${PAUSE_FOLLOW}`,
  "i"
);
const WAIT_AND_ACT_PATTERN = new RegExp(
  `^${LEADING_FILLER}${SUBJECT_PREFIX}wait\\s+(?:a\\s+(?:sec|second|moment|bit|minute)|~?\\d+\\s*(?:s|sec|secs|second|seconds|m|min|mins|minute|minutes)|briefly|shortly)\\s+(?:and|then)\\s+${ACTION_VERB_SOURCE}`,
  "i"
);
const PAUSE_TO_ACT_PATTERN = new RegExp(
  `^${LEADING_FILLER}${SUBJECT_PREFIX}pause(?:\\s+(?:here|right\\s+here|now|for\\s+now))?\\s+to\\s+${PAUSE_ACTION_VERB_SOURCE}`,
  "i"
);
const CLOSING_DIRECTIVE_PATTERN = new RegExp(
  `^${LEADING_FILLER}${SUBJECT_PREFIX}(?:wrap(?:ping)?\\s+up|end|finish(?:ed)?|close(?:\\s+(?:it|this))?\\s+out|close|conclude)(?:[.!]*$|\\s+[—–-]\\s+|[—–]|\\s*[:;,(]|\\s+(?:here|right\\s+here|now|for\\s+now|for\\s+today|cleanly|as[- ]is|with\\s+(?:this|no\\s+further|no\\s+more|no\\s+additional)|without\\s+(?:further|making|creating|tagging|pushing|running|changing|touching)|(?:the|this)\\s+(?:session|conversation|task|chat|thread)|since|until|till|so\\s+(?:i|you|we)\\s+can|while\\s+(?:i|you|we|github|the))\\b)`,
  "i"
);
const STANDALONE_TEST_IT_PATTERN = new RegExp(
  `^${LEADING_FILLER}${SUBJECT_PREFIX}test\\s+it(?:\\s+(?:first|myself|now|manually|locally|here|later|out|for\\s+now|before\\s+\\w+))?[.!?\\s]*$`,
  "i"
);
const SATISFACTION_CLOSER_PATTERN =
  /^(?:(?:ok(?:ay)?|alright|great|awesome|cool|nice|perfect|thanks?|thank\s+you)[,.\s!—–-]*)*(?:(?:it'?s|that'?s|this\s+is|everything\s+is)\s+)?(?:working\s+(?:great|well|good|now|perfectly)(?:\s*,?\s*now)?|looks?\s+(?:good|great|perfect)(?:\s*,?\s*now)?|all\s+good|sounds?\s+good|got\s+it|that\s+works|that\s+did\s+it)[.!?\s]*$/i;
const CLAUSE_TAIL = "(?:[^.!?\\n]|\\.(?!\\s|$))*";
const TRAILING_CLOSE_PATTERN = new RegExp(
  `(?:[,;.!?]|\\band\\b|\\bthen\\b)\\s*(?:please\\s+|just\\s+|let'?s\\s+)?(?:pause|wait|stop|wrap\\s+up|end|finish|close(?:\\s+(?:it|this))?\\s+out|conclude)(?:\\s+(?:here|right\\s+here|there|now|for\\s+now|for\\s+today|and\\s+wait|work|working|everything|this\\s+(?:session|conversation|task)|the\\s+(?:session|conversation|task)|cleanly))?(?:\\s+(?:(?:until|till|while|so\\s+(?:i|you|we)\\s+can|before|as[- ]is|without|with\\s+(?:no\\s+further|no\\s+more|no\\s+additional)|to\\s+(?:conserve|preserve|save|review|inspect|test|reload))\\b${CLAUSE_TAIL}|after\\s+(?:[^.!?\\n]|\\.(?!\\s|$)){1,80}?\\s+so\\s+i\\s+can\\b${CLAUSE_TAIL}))?[.!?\\s]*$`,
  "i"
);
const NO_FURTHER_ACTION_PATTERN =
  /\b(?:no\s+(?:further|more|additional)\s+(?:actions?|changes?|edits?|work|steps?|checks?)(?:\s+(?:needed|required|necessary))?|no\s+changes?\s+(?:needed|required|necessary)|nothing\s+(?:else|further|more)(?:\s+(?:needed|to\s+do))?)\b/i;
const LEAVE_OR_KEEP_AS_IS_PATTERN =
  /\b(?:leave|keep)\s+(?:(?:the|all|both|these|those|my|your)\s+(?:[^.;!?\n]|\.(?!\s|$)){1,80}?|[A-Za-z0-9_./-]+\s+v?\d+(?:\.\d+)*|it|this|that|everything|all|both)\s+(?:as[- ]is|as\s+(?:they\s+are|it\s+is)|untouched|unchanged)\b/i;
const LEAVE_KEEP_THEN_ACT_PATTERN = new RegExp(
  `\\b(?:leave|keep)\\b[^.!?\n]{0,120}?\\b(?:as[- ]is|as\\s+(?:they\\s+are|it\\s+is)|untouched|unchanged)\\b[^.!?\n]{0,40}?[,;]?\\s*(?:and|then)\\s+${ACTION_VERB_SOURCE}`,
  "i"
);

const USER_DONE_ANSWER_LINE_PATTERN = /^A\d+:\s*(.+)$/gm;
const USER_DONE_ANSWER_PATTERN =
  /^(?:(?:user\s+skipped|skipped)\s*|(?:done|finish(?:ed)?|good|all\s+set|set|stop|pause|wait|end|wrap(?:ping)?\s+up|close(?:\s+out)?|conclude)\s+(?:for\s+now|for\s+today|here|now|with\s+(?:this|no\s+further|no\s+more|no\s+additional)|without\s+(?:further|making|creating|tagging|pushing|running|changing|touching)|the\s+(?:session|conversation|task)|this\s+(?:session|conversation|task))\b|(?:done|finished|stop|pause|wait|end|wrap\s+up|close\s+out|conclude|hold\s+(?:on|off|here)|stand\s*by|all\s+done|that(?:'s| is)\s+all|nothing\s+else|no\s+thanks?|skip|cancel|test\s+it)\s*(?:[.!]*$|\s+[—–-]\s+|\s*[:;,(]))/i;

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
  new RegExp(
    `(?:\\b(?:how\\s+(?:would\\s+you|you(?:'d|\\s+would))\\s+like\\s+(?:me\\s+)?to\\b|what\\s+would\\s+you\\s+like\\s+to\\s+do\\s+next|which\\s+(?:option|of\\s+(?:these|those|the\\s+above))\\b|select\\s+an\\s+option\\b|choose\\s+(?:an\\s+option|how|what|which|one|below|your\\s+preferences)\\b|would\\s+you\\s+like\\s+(?:to|me\\s+to)\\b|ready\\s+(?:for\\s+me\\s+to|to\\s+(?:wrap\\s+up|proceed|start|kick\\s+off)\\s+or\\b)|please\\s+confirm\\b|confirm\\s+(?:how|whether|if|which)\\b|let\\s+me\\s+know\\s+(?:how|if|which|what|whether|where|when|who|to|and\\s+(?:i|we)\\s+will)\\b|next\\s+steps?\\s*:)|(?:^|[.!?\\n]\\s+|[,;—–-]\\s+)(?:just\\s+|first\\s+)?confirm\\s+(?:the|your|our|these|those|before)\\b)${CLAUSE_TAIL}[:.!?)]?\\s*$`,
    "i"
  ),
  new RegExp(
    `(?:,\\s*|\\bplease\\s+|\\bjust\\s+)let\\s+me\\s+know\\b${CLAUSE_TAIL}(?:[:.!?)]|\\.\\s*I\\s+am\\s+prepared\\b${CLAUSE_TAIL}\\.)\\s*$`,
    "i"
  ),
  /(?:below|options?|next steps?)\s*:\s*$/i,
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

function stripParentheticals(text) {
  let current = String(text || "");
  let previous;
  do {
    previous = current;
    current = current.replace(/\([^()\n]*\)/g, "");
  } while (current !== previous);
  return current.replace(/[ \t]{2,}/g, " ").trim();
}

function hasStopGuardMarker(entry) {
  return (
    entry?.type === "SYSTEM_MESSAGE" &&
    typeof entry.content === "string" &&
    entry.content.includes(STOP_GUARD_MARKER)
  );
}

function extractUserRequestText(content) {
  const text = String(content || "").trim();
  const match = text.match(/<USER_REQUEST>\s*([\s\S]*?)\s*<\/USER_REQUEST>/i);
  return (match ? match[1] : text).trim();
}

export function isPauseOrOptOutRequest(text) {
  const clean = extractUserRequestText(text);
  if (!clean) return false;
  if (OPT_OUT_PATTERN.test(clean)) return true;
  if (WAIT_AND_ACT_PATTERN.test(clean) || PAUSE_TO_ACT_PATTERN.test(clean)) return false;
  if (LEAVE_KEEP_THEN_ACT_PATTERN.test(clean)) return false;
  const withoutParentheticals = stripParentheticals(clean);
  return (
    SENTENCE_PAUSE_PATTERN.test(clean) ||
    CLOSING_DIRECTIVE_PATTERN.test(clean) ||
    STANDALONE_TEST_IT_PATTERN.test(clean) ||
    SATISFACTION_CLOSER_PATTERN.test(clean) ||
    TRAILING_CLOSE_PATTERN.test(withoutParentheticals) ||
    NO_FURTHER_ACTION_PATTERN.test(clean)
  );
}

function isDoneOrSkippedAskQuestionResult(content) {
  if (typeof content !== "string" || !content) return false;
  for (const match of content.matchAll(USER_DONE_ANSWER_LINE_PATTERN)) {
    const answer = match[1].trim().replace(/^\(Recommended\)\s+/i, "");
    if (!answer) continue;
    if (
      WAIT_AND_ACT_PATTERN.test(answer) ||
      PAUSE_TO_ACT_PATTERN.test(answer) ||
      LEAVE_KEEP_THEN_ACT_PATTERN.test(answer)
    ) {
      continue;
    }
    if (
      USER_DONE_ANSWER_PATTERN.test(answer) ||
      LEAVE_OR_KEEP_AS_IS_PATTERN.test(answer) ||
      isPauseOrOptOutRequest(answer)
    ) {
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
      if (segmentStartIdx < 0) segmentStartIdx = i;
      break;
    }
    if (
      segmentStartIdx < 0 &&
      entry?.type === "GENERIC" &&
      typeof entry.content === "string" &&
      /\nA1:\s/.test(entry.content)
    ) {
      segmentStartIdx = i;
    }
  }

  const turnEntries = segmentStartIdx >= 0 ? entries.slice(segmentStartIdx + 1) : entries;
  if (input.continuationActive === true) {
    const isAskResponseSegment =
      segmentStartIdx >= 0 && entries[segmentStartIdx]?.type === "GENERIC";
    const priorEntries =
      segmentStartIdx >= 0 ? entries.slice(lastUserIdx + 1, segmentStartIdx) : [];
    const guardFiredInCurrentSegment = turnEntries.some(hasStopGuardMarker);
    const guardFiredEarlierInTurn = priorEntries.some(hasStopGuardMarker);
    if (!isAskResponseSegment || guardFiredInCurrentSegment || !guardFiredEarlierInTurn) {
      return {};
    }
  }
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
  let actionToolCount = 0;
  let lastPlannerWithText = null;

  for (const entry of turnEntries) {
    if (entry?.type === "ASK_USER_QUESTION" || entry?.type === "USER_QUESTION") {
      calledAskQuestion = true;
    }
    if (entry?.type !== "PLANNER_RESPONSE") continue;

    for (const toolName of extractToolNames(entry)) {
      if (toolName === "ask_question") calledAskQuestion = true;
      if (ACTION_TOOLS.has(toolName)) actionToolCount += 1;
    }
    if (typeof entry.content === "string" && entry.content.trim().length > 0) {
      lastPlannerWithText = entry;
    }
  }

  if (calledAskQuestion) return {};

  const lastText = lastPlannerWithText ? resolveFullContent(lastPlannerWithText, transcriptPath) : "";
  const trimmedText = lastText.trim();
  if (!trimmedText) return {};

  const missingPromptForProseQuestion = hasTrailingProsePrompt(lastText);
  if (!missingPromptForProseQuestion && input.fullyIdle === false) return {};
  if (!missingPromptForProseQuestion && BACKGROUND_WAIT_PATTERN.test(lastText)) return {};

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
