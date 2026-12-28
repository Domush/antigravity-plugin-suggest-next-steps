import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  evaluateStopGuard,
  hasTrailingProsePrompt,
  isPauseOrOptOutRequest,
} from '../hooks/stop-guard.js';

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

test('stop-guard remains active across ask_question rounds when continuationActive is true', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sns-cont-'));
  const evalEntries = (name, entries, continuationActive = true) => {
    const p = path.join(tmpDir, name);
    fs.writeFileSync(p, entries.map((e) => JSON.stringify(e)).join('\n') + '\n', 'utf8');
    return evaluateStopGuard({
      terminationReason: 'NO_TOOL_CALL',
      continuationActive,
      fullyIdle: true,
      transcriptPath: p,
    });
  };
  const guardMsg = {
    type: 'SYSTEM_MESSAGE',
    source: 'SYSTEM',
    content: 'Next Steps Suggester Stop-Hook Guard: You ended your turn without calling `ask_question`.',
  };

  try {
    // 1. After guard -> ask_question -> A1 answer, continuationActive stays true in host;
    //    the next completion omitting ask_question MUST still be caught.
    const postAnswerRes = evalEntries('post-answer-missed.jsonl', [
      { type: 'USER_INPUT', source: 'USER_EXPLICIT', content: 'Refresh registry and prepare batch' },
      { type: 'PLANNER_RESPONSE', content: 'Refreshed registry.' },
      guardMsg,
      { type: 'PLANNER_RESPONSE', content: '', tool_calls: [{ name: 'ask_question' }] },
      { type: 'GENERIC', content: 'Created At: t\nA1: Option 2, swap in token-tracker' },
      { type: 'PLANNER_RESPONSE', content: '', tool_calls: [{ name: 'run_command' }] },
      {
        type: 'PLANNER_RESPONSE',
        content: 'One update slot is open. Let me know which update should take slot #4.',
      },
    ]);
    assert.equal(postAnswerRes.decision, 'continue');
    assert.match(postAnswerRes.reason, /question or option prompt in prose/i);

    // 2. If the guard ALREADY fired inside the current A1 segment, break the loop cleanly.
    assert.deepEqual(
      evalEntries('post-answer-loop-break.jsonl', [
        { type: 'USER_INPUT', source: 'USER_EXPLICIT', content: 'Refresh registry' },
        guardMsg,
        { type: 'PLANNER_RESPONSE', content: '', tool_calls: [{ name: 'ask_question' }] },
        { type: 'GENERIC', content: 'Created At: t\nA1: Continue' },
        { type: 'PLANNER_RESPONSE', content: 'Summary without ask_question.' },
        guardMsg,
        { type: 'PLANNER_RESPONSE', content: 'Still no ask_question.' },
      ]),
      {}
    );

    // 3. Multi-round ask_question (guard -> A1 -> guard -> A2 -> missed stop) stays protected.
    const round2Res = evalEntries('round2-missed.jsonl', [
      { type: 'USER_INPUT', source: 'USER_EXPLICIT', content: 'Check the site' },
      guardMsg,
      { type: 'PLANNER_RESPONSE', content: '', tool_calls: [{ name: 'ask_question' }] },
      { type: 'GENERIC', content: 'Created At: t\nA1: Convert image' },
      guardMsg,
      { type: 'PLANNER_RESPONSE', content: '', tool_calls: [{ name: 'ask_question' }] },
      { type: 'GENERIC', content: 'Created At: t\nA1: Push gh-pages' },
      { type: 'PLANNER_RESPONSE', content: 'Pushed gh-pages.' },
    ]);
    assert.equal(round2Res.decision, 'continue');

    // 4. If another plugin's Stop hook set continuationActive=true (no guard marker prior to A1),
    //    do not override it.
    assert.deepEqual(
      evalEntries('foreign-continuation.jsonl', [
        { type: 'USER_INPUT', source: 'USER_EXPLICIT', content: 'Check the site' },
        { type: 'SYSTEM_MESSAGE', source: 'SYSTEM', content: 'Other hook requested continuation.' },
        { type: 'PLANNER_RESPONSE', content: '', tool_calls: [{ name: 'ask_question' }] },
        { type: 'GENERIC', content: 'Created At: t\nA1: Continue' },
        { type: 'PLANNER_RESPONSE', content: 'Done.' },
      ]),
      {}
    );

    // 5. Same USER_INPUT segment with continuationActive=true still allows stopping.
    assert.deepEqual(
      evalEntries('same-user-segment.jsonl', [
        { type: 'USER_INPUT', source: 'USER_EXPLICIT', content: 'Check the site' },
        { type: 'PLANNER_RESPONSE', content: 'Done.' },
        guardMsg,
        { type: 'PLANNER_RESPONSE', content: 'Still done.' },
      ]),
      {}
    );

    // 6. Real transcript pause-after / pause-once phrases and parenthetical action guards.
    assert.equal(
      isPauseOrOptOutRequest(
        'those 15 subagents burned up nearly all of my tokens. pause after these 4 subagents finish so i can buy more tokens'
      ),
      true
    );
    assert.equal(
      isPauseOrOptOutRequest('pause once you finish that as i have code changes incoming'),
      true
    );
    assert.equal(
      isPauseOrOptOutRequest('Finish the build and pause after these checks finish so I can restart'),
      true
    );
    assert.equal(isPauseOrOptOutRequest('token are recharged. no need to pause'), false);
    assert.equal(
      isPauseOrOptOutRequest(
        'Start implementing `v4.0.0` right now (note: with 11.2% remaining 5-hour quota, we will likely finish the recon + partial refactor and pause before QA/audit until quota resets).'
      ),
      false
    );
    assert.equal(
      isPauseOrOptOutRequest(
        'Keep local-only rendering and stop after visual QA of cover.png + storyboard_contact_sheet.jpg so you can approve before YouTube upload'
      ),
      false
    );
    assert.equal(
      evalEntries(
        'parenthetical-action.jsonl',
        [
          {
            type: 'GENERIC',
            content:
              'Created At: t\nA1: Start implementing `v4.0.0` right now (note: with 11.2% remaining 5-hour quota, we will likely finish the recon + partial refactor and pause before QA/audit until quota resets).',
          },
          { type: 'PLANNER_RESPONSE', content: 'Started recon.' },
        ],
        false
      ).decision,
      'continue'
    );

    // 7. Real transcript "Let me know..." and "confirm how you'd like to proceed" prompt tails.
    const promptTails = [
      'One update slot is open. Let me know which update should take slot #4 before I start rendering.',
      "Let me know which direction you'd like to take!",
      "I don't see a mismatch in plugin.json, so let me know what version you expected or how you'd like it fixed.",
      "If you'd prefer a different shade after viewing it live, let me know.",
      'Once the session is reloaded, let me know and we will immediately proceed with Stage 1.',
      "Before I invoke the image-generator subagent, please confirm how you'd like to proceed.",
    ];
    for (const tail of promptTails) {
      assert.equal(hasTrailingProsePrompt(tail), true, `Expected prompt match for: ${tail}`);
    }
    assert.equal(
      hasTrailingProsePrompt('All tests pass cleanly and the helper formats timestamps as expected.'),
      false
    );
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
