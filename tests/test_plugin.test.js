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

test('stop-guard regression checks: forward references, research turns, background wait, debug logging', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sns-regression-'));
  const writeTranscript = (name, entries) => {
    const p = path.join(tmpDir, name);
    fs.writeFileSync(p, entries.map((e) => JSON.stringify(e)).join('\n') + '\n', 'utf8');
    return p;
  };

  try {
    // 1. "(shown below)" placed more than 600 chars before the end of the message
    const longFiller = 'Factual explanation sentence with details. '.repeat(25);
    assert.ok(longFiller.length > 600);
    assert.equal(
      hasTrailingProsePrompt(`Choose one approach (shown below). ${longFiller}Everything is complete.`),
      true
    );
    const tEarlyForwardRef = writeTranscript('early-forward-ref.jsonl', [
      { type: 'USER_INPUT', source: 'USER_EXPLICIT', content: 'Explain the options' },
      {
        type: 'PLANNER_RESPONSE',
        content: `I have prepared two options (shown below). ${longFiller}Summary complete.`,
      },
    ]);
    assert.equal(
      evaluateStopGuard({
        terminationReason: 'NO_TOOL_CALL',
        continuationActive: false,
        fullyIdle: true,
        transcriptPath: tEarlyForwardRef,
      }).decision,
      'continue'
    );

    // 2. Prose promises with factual period endings
    assert.equal(hasTrailingProsePrompt("I'm going to ask you a question."), true);
    assert.equal(hasTrailingProsePrompt('Select from the multiple-choice card below.'), true);
    assert.equal(hasTrailingProsePrompt('Pick one of the clickable options.'), true);

    // 3. Research-only turn using read_file / search_web without ask_question -> continue
    const tResearchOnly = writeTranscript('research-only.jsonl', [
      { type: 'USER_INPUT', source: 'USER_EXPLICIT', content: 'How does auth work?' },
      { type: 'PLANNER_RESPONSE', content: '', tool_calls: [{ name: 'read_file' }] },
      { type: 'PLANNER_RESPONSE', content: '', tool_calls: [{ name: 'search_web' }] },
      { type: 'PLANNER_RESPONSE', content: 'Auth uses JWT tokens validated on each request.' },
    ]);
    assert.equal(
      evaluateStopGuard({
        terminationReason: 'NO_TOOL_CALL',
        continuationActive: false,
        fullyIdle: true,
        transcriptPath: tResearchOnly,
      }).decision,
      'continue'
    );

    // 4. Conceptual mention of "background task" still triggers; active wait allows stop
    const tConceptualBg = writeTranscript('conceptual-bg.jsonl', [
      { type: 'USER_INPUT', source: 'USER_EXPLICIT', content: 'Explain worker queues' },
      { type: 'PLANNER_RESPONSE', content: '', tool_calls: [{ name: 'read_file' }] },
      {
        type: 'PLANNER_RESPONSE',
        content: 'A background task runs asynchronously and can notify you when an event occurs.',
      },
    ]);
    assert.equal(
      evaluateStopGuard({
        terminationReason: 'NO_TOOL_CALL',
        continuationActive: false,
        fullyIdle: true,
        transcriptPath: tConceptualBg,
      }).decision,
      'continue'
    );

    const tActiveWait = writeTranscript('active-wait.jsonl', [
      { type: 'USER_INPUT', source: 'USER_EXPLICIT', content: 'Run the build' },
      { type: 'PLANNER_RESPONSE', content: '', tool_calls: [{ name: 'run_command' }] },
      {
        type: 'PLANNER_RESPONSE',
        content: 'The build is running in the background and I will notify you when it finishes.',
      },
    ]);
    assert.deepEqual(
      evaluateStopGuard({
        terminationReason: 'NO_TOOL_CALL',
        continuationActive: false,
        fullyIdle: true,
        transcriptPath: tActiveWait,
      }),
      {}
    );

    // 5. Opt-in SNS_DEBUG=1 writes a compact JSON line without altering stdout
    const debugLogPath = path.join(tmpDir, 'stop-guard-debug.log');
    const stdoutContinue = execFileSync(process.execPath, [path.join(ROOT, 'hooks', 'stop-guard.js')], {
      input: JSON.stringify({
        terminationReason: 'NO_TOOL_CALL',
        continuationActive: false,
        fullyIdle: true,
        transcriptPath: tResearchOnly,
      }),
      env: { ...process.env, SNS_DEBUG: '1', SNS_DEBUG_LOG: debugLogPath },
      encoding: 'utf8',
    });
    assert.equal(JSON.parse(stdoutContinue).decision, 'continue');

    const stdoutAllow = execFileSync(process.execPath, [path.join(ROOT, 'hooks', 'stop-guard.js')], {
      input: JSON.stringify({
        terminationReason: 'NO_TOOL_CALL',
        continuationActive: false,
        fullyIdle: true,
        transcriptPath: tActiveWait,
      }),
      env: { ...process.env, SNS_DEBUG: '1', SNS_DEBUG_LOG: debugLogPath },
      encoding: 'utf8',
    });
    assert.deepEqual(JSON.parse(stdoutAllow), {});

    const logLines = fs
      .readFileSync(debugLogPath, 'utf8')
      .trim()
      .split(/\r?\n/)
      .map((line) => JSON.parse(line));
    assert.equal(logLines.length, 2);
    assert.equal(logLines[0].decision, 'continue');
    assert.equal(logLines[0].reason, 'missing_next_steps_after_work');
    assert.equal(logLines[0].actionToolCount, 2);
    assert.equal(logLines[0].transcriptFile, 'research-only.jsonl');
    assert.ok(typeof logLines[0].timestamp === 'string');
    assert.equal(logLines[1].decision, 'allow');
    assert.equal(logLines[1].reason, 'background_wait');
    assert.equal(logLines[1].transcriptFile, 'active-wait.jsonl');

    // 6. When SNS_DEBUG is unset, no debug log file is written
    const unusedLogPath = path.join(tmpDir, 'should-not-exist.log');
    const envWithoutDebug = { ...process.env, SNS_DEBUG_LOG: unusedLogPath };
    delete envWithoutDebug.SNS_DEBUG;
    const stdoutNoDebug = execFileSync(process.execPath, [path.join(ROOT, 'hooks', 'stop-guard.js')], {
      input: JSON.stringify({
        terminationReason: 'NO_TOOL_CALL',
        continuationActive: false,
        fullyIdle: true,
        transcriptPath: tResearchOnly,
      }),
      env: envWithoutDebug,
      encoding: 'utf8',
    });
    assert.equal(JSON.parse(stdoutNoDebug).decision, 'continue');
    assert.equal(fs.existsSync(unusedLogPath), false);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('stop-guard covers coordination/search tools, 2000-char window, and false-positive guards', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sns-tighten-'));
  const writeTranscript = (name, entries) => {
    const p = path.join(tmpDir, name);
    fs.writeFileSync(p, entries.map((e) => JSON.stringify(e)).join('\n') + '\n', 'utf8');
    return p;
  };

  try {
    // 1. Newly added ACTION_TOOLS trigger decision: 'continue' when ask_question is omitted
    for (const toolName of ['invoke_subagent', 'manage_task', 'ctx_search', 'update_steps']) {
      const transcript = writeTranscript(`${toolName}.jsonl`, [
        { type: 'USER_INPUT', source: 'USER_EXPLICIT', content: `Run ${toolName}` },
        { type: 'PLANNER_RESPONSE', content: '', tool_calls: [{ name: toolName }] },
        { type: 'PLANNER_RESPONSE', content: `Completed step using ${toolName}.` },
      ]);
      const result = evaluateStopGuard({
        terminationReason: 'NO_TOOL_CALL',
        continuationActive: false,
        fullyIdle: true,
        transcriptPath: transcript,
      });
      assert.equal(result.decision, 'continue', `Expected continue for ACTION_TOOL ${toolName}`);
    }

    // 2. Expanded 2000-char TRAILING_PROMPT_PATTERNS window catches (Recommended) bullet >600 chars from end
    const mediumFiller = 'Detailed verification note with context. '.repeat(20);
    assert.ok(mediumFiller.length > 600 && mediumFiller.length < 1800);
    assert.equal(
      hasTrailingProsePrompt(`Options summary:\n- (Recommended) Run the full audit\n${mediumFiller}Done.`),
      true
    );

    // 3. Forward-reference keywords inside fenced code blocks, inline code, or blockquotes do NOT trigger
    assert.equal(
      hasTrailingProsePrompt('Rule example:\n```md\nAvoid phrases like "shown below".\n```\nSummary complete.'),
      false
    );
    assert.equal(
      hasTrailingProsePrompt('Alternative fence:\n~~~\nLet me ask you first.\n~~~\nSummary complete.'),
      false
    );
    assert.equal(
      hasTrailingProsePrompt('The linter checks for `shown below` and `let me ask` in prose.'),
      false
    );
    assert.equal(
      hasTrailingProsePrompt('Quoted text:\n> Never write "(shown below)" in final prose.\nSummary complete.'),
      false
    );

    // 4. Neutral third-person "will ask" does NOT trigger hasTrailingProsePrompt
    assert.equal(hasTrailingProsePrompt('The CLI will ask for confirmation.'), false);
    assert.equal(hasTrailingProsePrompt("I'll ask you to pick a target branch."), true);

    // 5. "ill notify" does NOT match BACKGROUND_WAIT_PATTERN (missing apostrophe)
    const tIllNotify = writeTranscript('ill-notify.jsonl', [
      { type: 'USER_INPUT', source: 'USER_EXPLICIT', content: 'Check the process' },
      { type: 'PLANNER_RESPONSE', content: '', tool_calls: [{ name: 'run_command' }] },
      { type: 'PLANNER_RESPONSE', content: 'The process is ill notify you when it finishes.' },
    ]);
    assert.equal(
      evaluateStopGuard({
        terminationReason: 'NO_TOOL_CALL',
        continuationActive: false,
        fullyIdle: true,
        transcriptPath: tIllNotify,
      }).decision,
      'continue'
    );
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
