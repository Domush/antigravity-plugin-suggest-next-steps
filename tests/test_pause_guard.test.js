import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { evaluateStopGuard, isPauseOrOptOutRequest } from '../hooks/stop-guard.js';

test('stop-guard respects pause, wait, stop, hold, and test-it requests without false positives', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sns-pause-'));
  const evalEntries = (name, entries) => {
    const p = path.join(tmpDir, name);
    fs.writeFileSync(p, entries.map((e) => JSON.stringify(e)).join('\n') + '\n', 'utf8');
    return evaluateStopGuard({
      terminationReason: 'NO_TOOL_CALL',
      continuationActive: false,
      fullyIdle: true,
      transcriptPath: p,
    });
  };

  try {
    const pauseInputs = [
      'Pause here',
      'Pause here until your 5-hour quota resets',
      'pause',
      'Pause.',
      'Please pause for now',
      "Let's pause here",
      'Okay, pause until tomorrow',
      'wait',
      'Wait a minute',
      'Wait until my quota resets',
      'No, wait',
      'Hold on',
      'Hold off for now',
      'Stand by',
      'stop',
      'Stop here',
      'Stop for now',
      'Stop and wait',
      'Please stop working on this',
      'Pause — waiting for quota reset',
      'Finish this step and pause here until your 5-hour quota resets',
      'Run the check and stop for now',
      'test it',
      'Test it.',
      'Just test it',
      "Let's test it",
      'Let me test it first',
      "I'll test it myself",
      '<USER_REQUEST>\nPause here until your 5-hour quota resets\n</USER_REQUEST>\n<ADDITIONAL_METADATA>\ntime\n</ADDITIONAL_METADATA>',
    ];
    for (const phrase of pauseInputs) {
      assert.equal(isPauseOrOptOutRequest(phrase), true, `Expected pause/opt-out match for: ${phrase}`);
    }

    const normalTaskInputs = [
      'Fix stop-guard.js so it skips firing',
      'Stop-hook still triggers after a pause',
      'Fix the pause button in the player',
      'Add a pause-resume toggle',
      'Wait time is too high in the API client',
      'Add a wait-list page',
      'Update README and test it',
      'Run the build and test it',
      "Don't stop until the build passes",
      'Hold the button for two seconds',
      "when an agent is directly requested to pause ensure phrases like pause or wait or stop or 'test it' don't trigger a new question",
      'Test the API endpoint',
    ];
    for (const phrase of normalTaskInputs) {
      assert.equal(isPauseOrOptOutRequest(phrase), false, `Unexpected pause/opt-out match for: ${phrase}`);
    }

    // End-to-end USER_INPUT (with tool call and with <USER_REQUEST> wrapper) -> allow stop
    assert.deepEqual(
      evalEntries('pause-user-input.jsonl', [
        {
          type: 'USER_INPUT',
          source: 'USER_EXPLICIT',
          content:
            '<USER_REQUEST>\nPause here until your 5-hour quota resets\n</USER_REQUEST>\n<ADDITIONAL_METADATA>\nnow\n</ADDITIONAL_METADATA>',
        },
        { type: 'PLANNER_RESPONSE', content: '', tool_calls: [{ name: 'read_file' }] },
        { type: 'PLANNER_RESPONSE', content: 'Paused here until your 5-hour quota resets.' },
      ]),
      {}
    );

    // End-to-end ask_question A1 answers for pause/wait/stop/test it -> allow stop
    const pauseAnswers = [
      'A1: Pause',
      'A1: (Recommended) Pause here until your 5-hour quota resets',
      'A1: Wait until quota resets',
      'A1: Stop and wait',
      'A1: Hold on',
      'A1: Test it',
      'A1: (Recommended) Test it — verify before continuing',
    ];
    pauseAnswers.forEach((ans, idx) => {
      assert.deepEqual(
        evalEntries(`pause-ans-${idx}.jsonl`, [
          { type: 'GENERIC', content: `Created At: t\n${ans}` },
          { type: 'PLANNER_RESPONSE', content: 'Understood.' },
        ]),
        {},
        ans
      );
    });

    // End-to-end negative USER_INPUT & A1 answer -> still triggers continue
    assert.equal(
      evalEntries('neg-user-pause-word.jsonl', [
        { type: 'USER_INPUT', source: 'USER_EXPLICIT', content: 'Update the pause button and test it' },
        { type: 'PLANNER_RESPONSE', content: 'Updated the pause button and ran tests.' },
      ]).decision,
      'continue'
    );
    assert.equal(
      evalEntries('neg-ans-pause-word.jsonl', [
        { type: 'GENERIC', content: 'Created At: t\nA1: Add a pause button and test it' },
        { type: 'PLANNER_RESPONSE', content: 'Added the pause button.' },
      ]).decision,
      'continue'
    );
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
