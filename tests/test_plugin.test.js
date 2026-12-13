import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { evaluateStopGuard, hasTrailingProsePrompt } from '../hooks/stop-guard.js';

const ROOT = path.resolve('.');

test('plugin.json exists and is valid', () => {
  const pluginPath = path.join(ROOT, 'plugin.json');
  const pkgPath = path.join(ROOT, 'package.json');
  assert.ok(fs.existsSync(pluginPath), 'plugin.json should exist');
  
  const content = JSON.parse(fs.readFileSync(pluginPath, 'utf8'));
  const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
  assert.equal(content.name, 'suggest-next-steps');
  assert.equal(content.version, pkg.version);
  assert.ok(content.displayName, 'displayName is required');
  assert.ok(content.description, 'description is required');
});

test('rules/AGENTS.md exists and defines the protocol', () => {
  const rulePath = path.join(ROOT, 'rules', 'AGENTS.md');
  assert.ok(fs.existsSync(rulePath), 'rules/AGENTS.md should exist');
  
  const content = fs.readFileSync(rulePath, 'utf8');
  assert.match(content, /# Next Steps Suggestion Protocol/);
  assert.match(content, /Complete & Output Full Response First/);
  assert.match(content, /Zero Tool-Only `ask_question` Turns/);
  assert.match(content, /Mandatory Tool Invocation/);
  assert.match(content, /Zero closing transition lines/);
  assert.match(content, /Stop-hook guard recovery/);
  assert.match(content, /Handling Skip/);
});

test('hooks.json configures the Stop guard hook cleanly', () => {
  const hooksPath = path.join(ROOT, 'hooks.json');
  assert.ok(fs.existsSync(hooksPath), 'hooks.json should exist');
  const hooks = JSON.parse(fs.readFileSync(hooksPath, 'utf8'));
  const stopHandlers = hooks?.['suggest-next-steps']?.Stop;
  assert.ok(Array.isArray(stopHandlers) && stopHandlers.length === 1);
  assert.equal(stopHandlers[0].type, 'command');
  assert.equal(stopHandlers[0].command, 'node ./hooks/stop-guard.js');
});

test('bin/cli.js installer exists and bundles hooks and rules', () => {
  const cliPath = path.join(ROOT, 'bin', 'cli.js');
  assert.ok(fs.existsSync(cliPath), 'bin/cli.js should exist');
  const content = fs.readFileSync(cliPath, 'utf8');
  assert.match(content, /#!\/usr\/bin\/env node/);
  assert.match(content, /"hooks\.json"/);
  assert.match(content, /"hooks"/);
  assert.match(content, /install/);
  assert.match(content, /uninstall/);
});

test('stop-guard catches dropped ask_question turns and respects loop-breakers and valid turns', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sns-hook-'));
  const writeTranscript = (name, entries) => {
    const p = path.join(tmpDir, name);
    fs.writeFileSync(p, entries.map((e) => JSON.stringify(e)).join('\n') + '\n', 'utf8');
    return p;
  };

  try {
    assert.equal(hasTrailingProsePrompt('All done. How would you like to proceed?'), true);
    assert.equal(hasTrailingProsePrompt('Updated files.\n\nSelect an option below:'), true);
    assert.equal(hasTrailingProsePrompt('Everything is pushed to main.'), false);

    // 1. Dropped ask_question after trailing prose question -> continue
    const tDroppedQuestion = writeTranscript('dropped-question.jsonl', [
      { type: 'USER_INPUT', source: 'USER_EXPLICIT', content: 'Update the config' },
      { type: 'PLANNER_RESPONSE', content: 'Updated config.\n\nHow would you like to proceed?' },
    ]);
    const res1 = evaluateStopGuard({
      terminationReason: 'NO_TOOL_CALL',
      continuationActive: false,
      fullyIdle: true,
      transcriptPath: tDroppedQuestion,
    });
    assert.equal(res1.decision, 'continue');
    assert.match(res1.reason, /ask_question/);

    // 2. Completed mutating work without ask_question -> continue
    const tWorkNoPrompt = writeTranscript('work-no-prompt.jsonl', [
      { type: 'USER_INPUT', source: 'USER_EXPLICIT', content: 'Edit file' },
      { type: 'PLANNER_RESPONSE', content: '', tool_calls: [{ name: 'edit_file' }] },
      { type: 'PLANNER_RESPONSE', content: 'Saved the changes cleanly.' },
    ]);
    const res2 = evaluateStopGuard({
      terminationReason: 'NO_TOOL_CALL',
      continuationActive: false,
      fullyIdle: true,
      transcriptPath: tWorkNoPrompt,
    });
    assert.equal(res2.decision, 'continue');

    // 3. Answered ask_question followed by more work and dropped ask_question -> continue
    const tAfterAnswer = writeTranscript('after-answer.jsonl', [
      { type: 'USER_INPUT', source: 'USER_EXPLICIT', content: 'Check and apply' },
      { type: 'PLANNER_RESPONSE', content: 'Here are the options.', tool_calls: [{ name: 'ask_question' }] },
      { type: 'GENERIC', content: 'Created At: 2026-12-13\nA1: (Recommended) Apply all' },
      { type: 'PLANNER_RESPONSE', content: '', tool_calls: [{ name: 'edit_file' }] },
      { type: 'PLANNER_RESPONSE', content: 'Applied all changes. Choose how to proceed below:' },
    ]);
    const res3 = evaluateStopGuard({
      terminationReason: 'NO_TOOL_CALL',
      continuationActive: false,
      fullyIdle: true,
      transcriptPath: tAfterAnswer,
    });
    assert.equal(res3.decision, 'continue');

    // 4. ask_question WAS called in current segment -> allow stop
    const tValid = writeTranscript('valid.jsonl', [
      { type: 'USER_INPUT', source: 'USER_EXPLICIT', content: 'Update and prompt' },
      { type: 'PLANNER_RESPONSE', content: '', tool_calls: [{ name: 'edit_file' }] },
      { type: 'PLANNER_RESPONSE', content: 'All updates are verified.', tool_calls: [{ name: 'ask_question' }] },
    ]);
    assert.deepEqual(
      evaluateStopGuard({ terminationReason: 'NO_TOOL_CALL', continuationActive: false, fullyIdle: true, transcriptPath: tValid }),
      {}
    );

    // 5. continuationActive=true breaks loops -> allow stop
    assert.deepEqual(
      evaluateStopGuard({ terminationReason: 'NO_TOOL_CALL', continuationActive: true, fullyIdle: true, transcriptPath: tDroppedQuestion }),
      {}
    );

    // 6. Background wait / non-idle / subagent / user opt-out -> allow stop
    assert.deepEqual(
      evaluateStopGuard({ terminationReason: 'NO_TOOL_CALL', continuationActive: false, fullyIdle: false, transcriptPath: tDroppedQuestion }),
      {}
    );
    const tSubagent = writeTranscript('subagent.jsonl', [
      { type: 'USER_INPUT', source: 'USER_EXPLICIT', content: 'Task' },
      { type: 'PLANNER_RESPONSE', content: 'Done.', tool_calls: [{ name: 'send_message' }] },
    ]);
    assert.deepEqual(
      evaluateStopGuard({ terminationReason: 'NO_TOOL_CALL', continuationActive: false, fullyIdle: true, transcriptPath: tSubagent }),
      {}
    );
    const tOptOut = writeTranscript('opt-out.jsonl', [
      { type: 'USER_INPUT', source: 'USER_EXPLICIT', content: 'Just answer, no next steps' },
      { type: 'PLANNER_RESPONSE', content: 'Done. Ready?' },
    ]);
    assert.deepEqual(
      evaluateStopGuard({ terminationReason: 'NO_TOOL_CALL', continuationActive: false, fullyIdle: true, transcriptPath: tOptOut }),
      {}
    );

    // 7. CLI stdin/stdout integration test
    const stdout = execFileSync(process.execPath, [path.join(ROOT, 'hooks', 'stop-guard.js')], {
      input: JSON.stringify({
        terminationReason: 'NO_TOOL_CALL',
        continuationActive: false,
        fullyIdle: true,
        transcriptPath: tDroppedQuestion,
      }),
      encoding: 'utf8',
    });
    assert.equal(JSON.parse(stdout).decision, 'continue');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
