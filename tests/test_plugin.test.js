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
  assert.match(content, /Emit prose and `ask_question` atomically in the same turn/);
  assert.match(content, /Stop-hook guard recovery/);
  assert.match(content, /Default to multi-select/);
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

test('stop-guard regression checks: forward references, research turns, background wait, read-only hook', () => {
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

    // 5. CLI execution returns clean JSON without performing filesystem writes
    const stdoutContinue = execFileSync(process.execPath, [path.join(ROOT, 'hooks', 'stop-guard.js')], {
      input: JSON.stringify({
        terminationReason: 'NO_TOOL_CALL',
        continuationActive: false,
        fullyIdle: true,
        transcriptPath: tResearchOnly,
      }),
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
      encoding: 'utf8',
    });
    assert.deepEqual(JSON.parse(stdoutAllow), {});

    // 6. Hook source contains no filesystem write/delete or debug logging code
    const hookSource = fs.readFileSync(path.join(ROOT, 'hooks', 'stop-guard.js'), 'utf8');
    assert.doesNotMatch(
      hookSource,
      /\b(?:appendFileSync|writeFileSync|rmSync|mkdirSync|unlinkSync|writeDebugLog|SNS_DEBUG)\b/
    );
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

test('stop-guard catches zero-tool text replies and strips UTF-8 BOM on stdin', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sns-broad-'));
  const subagentsDir = path.join(tmpDir, 'subagents');
  fs.mkdirSync(subagentsDir, { recursive: true });
  const writeTranscript = (dir, name, entries) => {
    const p = path.join(dir, name);
    fs.writeFileSync(p, entries.map((e) => JSON.stringify(e)).join('\n') + '\n', 'utf8');
    return p;
  };

  try {
    // 1. Turn-1 zero-tool factual reply -> continue
    const tFactualReply = writeTranscript(tmpDir, 'turn1-factual.jsonl', [
      { type: 'USER_INPUT', source: 'USER_EXPLICIT', content: 'Explain the scope' },
      { type: 'PLANNER_RESPONSE', content: 'I will handle this as a Quick documentation update.' },
    ]);
    const factualRes = evaluateStopGuard({
      terminationReason: 'NO_TOOL_CALL',
      continuationActive: false,
      fullyIdle: true,
      transcriptPath: tFactualReply,
    });
    assert.equal(factualRes.decision, 'continue');
    assert.match(factualRes.reason, /text reply without calling `ask_question`/);

    // 2. Turn-2 zero-tool meta-apology -> continue
    const tApologyReply = writeTranscript(tmpDir, 'turn2-apology.jsonl', [
      { type: 'USER_INPUT', source: 'USER_EXPLICIT', content: 'Continue' },
      {
        type: 'PLANNER_RESPONSE',
        content: 'I accidentally ended the previous turn without invoking ask_question.',
      },
    ]);
    const apologyRes = evaluateStopGuard({
      terminationReason: 'NO_TOOL_CALL',
      continuationActive: false,
      fullyIdle: true,
      transcriptPath: tApologyReply,
    });
    assert.equal(apologyRes.decision, 'continue');
    assert.match(apologyRes.reason, /Do NOT repeat your reply or apologize in prose/);

    // 3. Empty/whitespace-only reply -> allow stop
    const tEmptyReply = writeTranscript(tmpDir, 'empty-reply.jsonl', [
      { type: 'USER_INPUT', source: 'USER_EXPLICIT', content: 'Ping' },
      { type: 'PLANNER_RESPONSE', content: '   ' },
    ]);
    assert.deepEqual(
      evaluateStopGuard({
        terminationReason: 'NO_TOOL_CALL',
        continuationActive: false,
        fullyIdle: true,
        transcriptPath: tEmptyReply,
      }),
      {}
    );

    // 4. Subagent transcript path exemption -> allow stop
    const tSubagentPath = writeTranscript(subagentsDir, 'worker.jsonl', [
      { type: 'USER_INPUT', source: 'USER_EXPLICIT', content: 'Do task' },
      { type: 'PLANNER_RESPONSE', content: 'Completed the delegated task.' },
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

    // 5. continuationActive=true loop-breaker on zero-tool reply -> allow stop
    assert.deepEqual(
      evaluateStopGuard({
        terminationReason: 'NO_TOOL_CALL',
        continuationActive: true,
        fullyIdle: true,
        transcriptPath: tFactualReply,
      }),
      {}
    );

    // 6. UTF-8 BOM-prefixed stdin parses cleanly (Windows PowerShell 5.1 piping)
    const bomPayload = `\uFEFF${JSON.stringify({
      terminationReason: 'NO_TOOL_CALL',
      continuationActive: false,
      fullyIdle: true,
      transcriptPath: tFactualReply,
    })}`;
    const bomStdout = execFileSync(process.execPath, [path.join(ROOT, 'hooks', 'stop-guard.js')], {
      input: bomPayload,
      encoding: 'utf8',
    });
    assert.equal(JSON.parse(bomStdout).decision, 'continue');

    // 7. UTF-8 BOM-only stdin returns empty object cleanly
    const bomOnlyStdout = execFileSync(process.execPath, [path.join(ROOT, 'hooks', 'stop-guard.js')], {
      input: '\uFEFF   \n',
      encoding: 'utf8',
    });
    assert.deepEqual(JSON.parse(bomOnlyStdout), {});
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('stop-guard allows closing reply after User Skipped or done/finish/stop ask_question answer', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sns-done-'));
  const evalEntries = (name, entries) => {
    const p = path.join(tmpDir, name);
    fs.writeFileSync(p, entries.map((e) => JSON.stringify(e)).join('\n') + '\n', 'utf8');
    return evaluateStopGuard({ terminationReason: 'NO_TOOL_CALL', continuationActive: false, fullyIdle: true, transcriptPath: p });
  };
  try {
    const done = [
      ['skipped.jsonl', 'A1: User Skipped'],
      ['done-rec.jsonl', 'A1: (Recommended) Done for now — close the conversation'],
      ['finish-rec.jsonl', 'A1: (Recommended) Finish for now (I will review the local commits in git first)'],
      ['stop.jsonl', 'A1: stop'], ['finished.jsonl', 'A1: finished'],
    ];
    for (const [file, ans] of done) assert.deepEqual(evalEntries(file, [{ type: 'GENERIC', content: `Created At: t\n${ans}` }, { type: 'PLANNER_RESPONSE', content: 'All set.' }]), {}, file);
    assert.equal(evalEntries('neg-task.jsonl', [{ type: 'GENERIC', content: 'Created At: t\nA1: Fix stop-guard.js so it skips firing' }, { type: 'PLANNER_RESPONSE', content: 'Fixed.' }]).decision, 'continue');
    assert.equal(evalEntries('neg-new-user.jsonl', [{ type: 'GENERIC', content: 'Created At: t\nA1: User Skipped' }, { type: 'USER_INPUT', source: 'USER_EXPLICIT', content: 'Also check tests' }, { type: 'PLANNER_RESPONSE', content: 'Checked.' }]).decision, 'continue');
  } finally { fs.rmSync(tmpDir, { recursive: true, force: true }); }
});
