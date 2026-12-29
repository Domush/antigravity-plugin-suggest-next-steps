import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import {
  evaluateStopGuard,
  hasTrailingProsePrompt,
} from '../hooks/stop-guard.js';

function createTempDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'suggest-next-steps-prompt-filter-'));
}

function writeTranscript(dir, name, entries) {
  const filePath = path.join(dir, name);
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(
    filePath,
    `${entries.map((entry) => JSON.stringify(entry)).join('\n')}\n`,
    'utf8'
  );
  return filePath;
}

test('hasTrailingProsePrompt catches dot-containing versions, confirms, chooses, and ready-to prompts', () => {
  const positiveCases = [
    // 31c751dd@932: dots inside v4.1.1 / v4.1.2 previously broke [^.!?\n]*
    'You can install ffmpeg in `.github/workflows/publish.yml`.\n\nLet me know whether to move the unpublished `v4.1.1` tag or bump to `v4.1.2`.',
    // c3f11be4@58: "Please confirm the exact ..."
    'All runtimes are ready.\n\nPlease confirm the exact plugin lineup, publishing privacy/schedule, and review checkpoint before I write the batch plan and start producing the videos.',
    // 31c751dd@785: "Choose what you'd like to do next."
    'Benchmark complete (`--workers 12`: `38.57s`).\n\nChoose what you\'d like to do next.',
    // 31c751dd@958: "Ready to wrap up or kick off the next task."
    'All checks passed.\n\nReady to wrap up or kick off the next task.',
    // 31c751dd@916: "Let me know if you'd like to wrap up here or start the next batch."
    '*(All updated artifacts synced.)*\n\nLet me know if you\'d like to wrap up here or start the next batch.',
    // 31c751dd@81: pre-v1.2.7 missed prompt
    'One update slot is open. Let me know which update should take slot #4 before I start authoring and rendering the batch locally (with YouTube `--dry-run` validation at the end).',
    // c3f11be4@236: background note + direct question
    '*(Meanwhile, **Re-Voice, Build & Gate Engineer** is still running cleanly in the background on all 5 rewritten end-user episodes.)* Which of these permanent safeguards do you want me to implement after (or alongside) the current batch?',
    // c3f11be4@263: background note + direct question on new line
    '*(Meanwhile, **Re-Voice, Build & Gate Engineer** is almost done finishing the 5 rewritten end-user episodes right here.)*\n\nHow would you like to sequence finishing these 5 videos vs. moving those safeguards upstream into VCT?',
    // 31c751dd@691: "Let me know how you'd like to handle ..."
    'Let me know how you\'d like to handle the **8 Shorts** once `task-667` finishes in ~2–3 minutes.',
    // Imperative confirm without "please"
    'Everything is staged. Confirm the target branch before I push.',
    // Colon-terminated introducers still match
    'Here are the next steps:',
    'Available options:',
  ];

  for (const sample of positiveCases) {
    assert.equal(hasTrailingProsePrompt(sample), true, `Expected prompt match for: ${sample}`);
  }
});

test('hasTrailingProsePrompt rejects declarative status lines mentioning next steps or confirm', () => {
  const negativeCases = [
    // 31c751dd@779: declarative wait line ending in "presenting next steps."
    'All **8 Shorts finished rendering (`exit=0`)** and passed `--dry-run`.\n\nWaiting on the **10-second worker benchmark** (`task-775`: `--workers 3`, `6`, `10`, `12` at full quality `30fps`, CRF 16) before writing the final summary artifact and presenting next steps.',
    // c3f11be4@261: background wait update with no prompt
    'The thumbnail already looks awesome! Once it finishes, I\'ll strip the leftover `episode.json` color overrides and render all 5 at 12 workers.',
    // Narrative "to confirm the ..." must not falsely trigger
    'I ran the full test suite to confirm the fix works on Node 20.',
    'Waiting for GitHub Actions to confirm the release artifact uploaded cleanly.',
    // Declarative "ready to use" / "ready to publish"
    'The plugin package is verified and ready to use.',
    'Release v1.2.8 is tagged and ready to publish.',
  ];

  for (const sample of negativeCases) {
    assert.equal(hasTrailingProsePrompt(sample), false, `Expected non-prompt for: ${sample}`);
  }
});

test('evaluateStopGuard blocks explicit prompts even after send_message or when fullyIdle is false', () => {
  const tmpDir = createTempDir();
  try {
    // c3f11be4@383: primary agent sent a subagent message earlier, killed subagent, then asked user a question
    const tAfterSendMessageQuestion = writeTranscript(tmpDir, 'after-send-question.jsonl', [
      { type: 'USER_INPUT', source: 'USER_EXPLICIT', content: 'Update auditor rules and run delta audit.' },
      { type: 'PLANNER_RESPONSE', content: '', tool_calls: [{ name: 'send_message' }, { name: 'invoke_subagent' }] },
      { type: 'PLANNER_RESPONSE', content: '', tool_calls: [{ name: 'manage_subagents' }, { name: 'write_file' }] },
      {
        type: 'PLANNER_RESPONSE',
        content: '*(Note: Remaining 5-hour quota is ~7% before resuming any large production batch; resets in ~2h35m.)* How would you like to proceed?',
      },
    ]);
    const res383 = evaluateStopGuard({
      terminationReason: 'NO_TOOL_CALL',
      continuationActive: false,
      fullyIdle: true,
      transcriptPath: tAfterSendMessageQuestion,
    });
    assert.equal(res383.decision, 'continue');
    assert.match(res383.reason, /question or option prompt/i);

    // 31c751dd@916: primary agent sent messages earlier in an A1 segment, then wrote "Let me know..."
    const tAfterSendMessageLetMeKnow = writeTranscript(tmpDir, 'after-send-lmk.jsonl', [
      { type: 'USER_INPUT', source: 'USER_EXPLICIT', content: 'Finish rendering and publishing the batch.' },
      { type: 'PLANNER_RESPONSE', content: 'Benchmark done.', tool_calls: [{ name: 'ask_question' }] },
      { type: 'GENERIC', content: 'Created At: 2026-12-28\nA1: (Recommended) Publish all 8 Shorts' },
      { type: 'PLANNER_RESPONSE', content: '', tool_calls: [{ name: 'send_message' }, { name: 'manage_subagents' }] },
      {
        type: 'PLANNER_RESPONSE',
        content: 'Everything is published.\n\nLet me know if you\'d like to wrap up here or start the next batch.',
      },
    ]);
    const res916 = evaluateStopGuard({
      terminationReason: 'NO_TOOL_CALL',
      continuationActive: false,
      fullyIdle: true,
      transcriptPath: tAfterSendMessageLetMeKnow,
    });
    assert.equal(res916.decision, 'continue');
    assert.match(res916.reason, /question or option prompt/i);

    // c3f11be4@236: background subagent still running (fullyIdle: false) AND text mentions background,
    // yet ends with a direct question for the user -> MUST still block
    const tNonIdleExplicitPrompt = writeTranscript(tmpDir, 'non-idle-prompt.jsonl', [
      { type: 'USER_INPUT', source: 'USER_EXPLICIT', content: 'How can this kind of shortcut be prevented?' },
      {
        type: 'PLANNER_RESPONSE',
        content:
          'Hard gates prevent shortcuts.\n\n*(Meanwhile, **Re-Voice, Build & Gate Engineer** is still running cleanly in the background on all 5 rewritten end-user episodes.)* Which of these permanent safeguards do you want me to implement after (or alongside) the current batch?',
      },
    ]);
    const res236 = evaluateStopGuard({
      terminationReason: 'NO_TOOL_CALL',
      continuationActive: false,
      fullyIdle: false,
      transcriptPath: tNonIdleExplicitPrompt,
    });
    assert.equal(res236.decision, 'continue');
    assert.match(res236.reason, /question or option prompt/i);

    // 31c751dd@691: fullyIdle: false with "Let me know how you'd like to handle ..." -> MUST still block
    const tNonIdleLetMeKnow = writeTranscript(tmpDir, 'non-idle-lmk.jsonl', [
      { type: 'USER_INPUT', source: 'USER_EXPLICIT', content: 'Why does rendering take so long?' },
      {
        type: 'PLANNER_RESPONSE',
        content: 'Single-threaded capture was the bottleneck.\n\nLet me know how you\'d like to handle the **8 Shorts** once `task-667` finishes in ~2–3 minutes.',
      },
    ]);
    const res691 = evaluateStopGuard({
      terminationReason: 'NO_TOOL_CALL',
      continuationActive: false,
      fullyIdle: false,
      transcriptPath: tNonIdleLetMeKnow,
    });
    assert.equal(res691.decision, 'continue');

    // 31c751dd@779: fullyIdle: false with pure wait status ending in "presenting next steps." -> MUST allow
    const tNonIdlePureWait = writeTranscript(tmpDir, 'non-idle-wait.jsonl', [
      { type: 'USER_INPUT', source: 'USER_EXPLICIT', content: 'Benchmark workers without quality loss.' },
      { type: 'PLANNER_RESPONSE', content: '', tool_calls: [{ name: 'run_command' }] },
      {
        type: 'PLANNER_RESPONSE',
        content: 'Waiting on the **10-second worker benchmark** (`task-775`) before writing the final summary artifact and presenting next steps.',
      },
    ]);
    assert.deepEqual(
      evaluateStopGuard({
        terminationReason: 'NO_TOOL_CALL',
        continuationActive: false,
        fullyIdle: false,
        transcriptPath: tNonIdlePureWait,
      }),
      {}
    );

    // Subagent transcript path remains strictly exempt even with a trailing question
    const tSubagentPath = writeTranscript(tmpDir, path.join('subagents', 'worker.jsonl'), [
      { type: 'USER_INPUT', source: 'USER_EXPLICIT', content: 'Check files' },
      { type: 'PLANNER_RESPONSE', content: 'Done. How would you like to proceed?' },
    ]);
    assert.deepEqual(
      evaluateStopGuard({
        terminationReason: 'NO_TOOL_CALL',
        continuationActive: false,
        fullyIdle: true,
        transcriptPath: tSubagentPath,
      }),
      {}
    );

    // Pause/opt-out exemption still wins over trailing question text
    const tPausedWithQuote = writeTranscript(tmpDir, 'paused-quote.jsonl', [
      { type: 'USER_INPUT', source: 'USER_EXPLICIT', content: 'Pause here until tomorrow.' },
      { type: 'PLANNER_RESPONSE', content: 'Paused cleanly. Ready when you want to ask "how should we proceed?"' },
    ]);
    assert.deepEqual(
      evaluateStopGuard({
        terminationReason: 'NO_TOOL_CALL',
        continuationActive: false,
        fullyIdle: true,
        transcriptPath: tPausedWithQuote,
      }),
      {}
    );
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('evaluateStopGuard keeps single-retry loop breaking for elevated prose prompts', () => {
  const tmpDir = createTempDir();
  try {
    const tAlreadyRetried = writeTranscript(tmpDir, 'already-retried.jsonl', [
      { type: 'USER_INPUT', source: 'USER_EXPLICIT', content: 'Fix the tag.' },
      { type: 'PLANNER_RESPONSE', content: 'Let me know whether to move `v4.1.1` or bump to `v4.1.2`.' },
      {
        type: 'SYSTEM_MESSAGE',
        content: 'Stop hook blocked termination: Next Steps Suggester Stop-Hook Guard: You ended your response with a question or option prompt in prose.',
      },
      { type: 'PLANNER_RESPONSE', content: 'Still waiting on input. How would you like to proceed?' },
    ]);
    assert.deepEqual(
      evaluateStopGuard({
        terminationReason: 'NO_TOOL_CALL',
        continuationActive: true,
        fullyIdle: false,
        transcriptPath: tAlreadyRetried,
      }),
      {}
    );
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
