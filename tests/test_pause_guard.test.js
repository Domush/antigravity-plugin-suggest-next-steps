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

test('stop-guard handles transcript-derived wrap-up/end-here exemptions and blocks action false positives', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sns-transcript-'));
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
    // Positive USER_INPUT exemptions (FOR)
    const userExemptions = [
      'End here',
      'End now',
      'Wrap up',
      'Wrap up.',
      'Wrap up here',
      'Close out',
      'Conclude',
      'No further action needed',
      'No changes needed',
      "if it's not a real problem, don't bother",
      "it's working great, now.",
      'looks good',
      'all good',
      'Pause here to conserve remaining weekly quota (~10.7%)',
    ];
    for (const phrase of userExemptions) {
      assert.equal(isPauseOrOptOutRequest(phrase), true, `Expected exemption for user input: ${phrase}`);
    }

    // Negative USER_INPUT guards (AGAINST false exemptions)
    const userActions = [
      'Wait a moment and inspect npm to verify the package is live',
      'Wait ~60s and check the live GitHub Pages URLs',
      'Pause here to fix the registration bug and the upstream bug first',
      'Stop the local preview server, commit and push v1.1.4 to main, and push the v1.1.4 tag',
      'Close the PR with a comment and implement the changes in main',
      'End the process and rerun the build',
      'Finish the remaining tasks before committing',
      'looks good, publish it',
      'sounds good, do it',
      "don't bother fixing X, do Y instead",
      'Leave PR #5 as-is for now and review the other open PR #6',
      'Keep the current ranking formula as-is, stop the local preview server, and commit/push all changes to main',
    ];
    for (const phrase of userActions) {
      assert.equal(isPauseOrOptOutRequest(phrase), false, `Unexpected exemption for action input: ${phrase}`);
    }

    // End-to-end A1 answers that MUST allow stopping (real transcript cases)
    const closingAnswers = [
      '(Recommended) Leave the crawler as-is and wrap up here',
      '(Recommended) All done for now: keep v1.5.1 as released on origin and synced locally with no further changes.',
      'Wrap up with no further actions — Keep v2.1.0 as released on main and origin.',
      'Finish without further checks — Wrap up here with the v1.1.1 commit and tag already pushed to origin.',
      '(Recommended) Finish here — keep the updated template, tests, and docs ready for the next video build',
      '(Recommended) Finish here without tagging — keep main (26a0e5a) and gh-pages (bc9b7ba) pushed and clean',
      'End here',
      'Wrap up',
      'Leave it as-is',
      'No further action needed — keep the four completed utility mounts and scripts as-is',
      'Keep the current implementation as-is and close out the task without changing blueprint glyph spacing.',
      'Leave both local commits (VCT v3.2.0 and agent-team v1.0.9) as-is until you review them in git',
      'Leave the commit local for now and conclude',
      'Keep the local preview running and pause here so I can inspect http://127.0.0.1:4173 myself first',
      'Stop the local preview server and pause here so I can review git diff before committing',
      'All done — leave everything as-is',
      'All set for now — finish here without pushing',
      'Leave VCT presets as they are for now (no changes needed)',
    ];
    closingAnswers.forEach((ans, idx) => {
      assert.deepEqual(
        evalEntries(`close-ans-${idx}.jsonl`, [
          { type: 'GENERIC', content: `Created At: t\nA1: ${ans}` },
          { type: 'PLANNER_RESPONSE', content: 'All set.' },
        ]),
        {},
        `Expected stop for answer: ${ans}`
      );
    });

    // End-to-end A1 answers that MUST continue (including previously false-positive pause/wait answers)
    const actionAnswers = [
      'Wait a moment and inspect npm to verify antigravity-plugin-agent-team@1.0.10 is live',
      'Wait ~60s and check the live GitHub Pages URLs',
      'Pause here to fix the pipeline registration bug and the upstream bug first',
      'Stop the preview server, commit and push v1.1.4 to main, and push the v1.1.4 tag',
      'Leave PR #5 as-is for now and review the other open PR #6',
      'Keep the current ranking formula as-is, stop the local preview server, and commit/push all changes to main',
    ];
    actionAnswers.forEach((ans, idx) => {
      assert.equal(
        evalEntries(`action-ans-${idx}.jsonl`, [
          { type: 'GENERIC', content: `Created At: t\nA1: ${ans}` },
          { type: 'PLANNER_RESPONSE', content: 'Done.' },
        ]).decision,
        'continue',
        `Expected continue for answer: ${ans}`
      );
    });
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
