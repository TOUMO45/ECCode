'use strict';
// The agent loop: send the conversation, run the tool calls the model asks for,
// send the results back, until the model says DONE or a stop condition holds.
// Model-agnostic: an adapter turns a provider's API into this conversation
// format (the Anthropic Messages format, kept as the internal one) and back.
//
// Stop conditions, each reported in `stop`:
//   done          the model's final message says DONE
//   quit          it ended its turn without DONE after maxAutoReplies replies
//   fuse_calls    it reached the per-run tool-call fuse
//   fuse_time     it reached the per-run wall-clock fuse
//   ceiling       the spending ledger plus this run reached the ceiling
//   refusal       the model declined (stop_reason "refusal")
//   api_error     the provider failed after the adapter's retries
//   cancelled     the run was cancelled (SIGINT/SIGTERM)
//
// onDone (optional): a configuration's done gate, called when the model says
// DONE; it returns {message} to refuse (the message goes back to the model)
// or no message to accept, with any usage it spent (added to the run's).

const { AUTO_REPLY, saysDone } = require('./configs');

const context = require('./context');

function textOf(content) {
  return (content || []).filter((b) => b.type === 'text').map((b) => b.text).join('\n').trim();
}

function addUsage(total, usage) {
  for (const k of ['input_tokens', 'output_tokens', 'cache_read_input_tokens', 'cache_creation_input_tokens']) {
    total[k] = (total[k] || 0) + Number((usage && usage[k]) || 0);
  }
}

/**
 * Run one task. Options:
 *   adapter       {model, tools, send({system, messages, tools}), costOf(usage)}
 *   system, task  the configuration's system text and the task text
 *   execute       async (name, input) => {content, isError, full, meta}
 *   fuse          {maxCalls, maxMs}
 *   maxAutoReplies, budget ({spentBefore, ceilingUsd} or null), log(event), signal ({cancelled})
 */
// The endpoint may cap a reply far below what was asked (inference.dahl.global: 8,192
// tokens) and its reasoning is not sent back: a model that plans a whole task in one
// reply is cut off, then plans again from scratch (GLM, Web-Bench task 11: seven cut-offs,
// no change made). The message says so, for every configuration.
const CUT_OFF = 'Your previous response was cut off at the output length limit before it finished, and your reasoning in it is lost. Keep your reasoning short: take the next step now (one tool call), and work in small steps.';
const EMPTY = 'Your previous response was empty. Continue.';
const HARD_STOP = 'Not run: this step has used its whole budget of tool calls. Reply DONE now, and say what is left undone.';
const softNote = (n) => `\n\n[Step budget: you have made ${n} tool calls, which is this step's budget. Finish what you are doing in the next few calls, then reply DONE and say what is left undone, if anything. Do not start new improvements.]`;

async function runTask({ adapter, system, task, execute, fuse, maxAutoReplies = 3, maxContinues = 6, budget = null, log = () => {}, signal = { cancelled: false }, now = Date.now, onDone = null, contextBudget = 0, contextWindow = 0, softCalls = 0, hardCalls = 0 }) {
  const started = now();
  const messages = [{ role: 'user', content: task }];
  const usage = {};
  const result = {
    stop: null, turns: 0, toolCalls: 0, malformedCalls: 0, toolErrors: 0, autoReplies: 0, questions: [],
    truncations: 0, emptyReplies: 0, recoveredCalls: 0, gate: null, contextClears: 0, softBudgetAt: null, hardBudgetAt: null,
    finalText: '', costUsd: 0, refusal: null, error: null, commands: [],
  };
  // A soft budget of tool calls: past it every tool result ends with a note to wrap up. The
  // conversation is not cut (a done gate still runs on DONE); a gate's refusal renews half of it.
  let softLimit = softCalls > 0 ? softCalls : Infinity;
  // A hard budget behind the soft one, for a model that does not heed the note: past it calls are
  // refused with a request to reply DONE; after three refused turns the step is ended as if it had
  // said DONE (so its done gate still runs). A gate's refusal renews half of it, like the soft one.
  let hardLimit = hardCalls > 0 ? hardCalls : Infinity;
  let refusedTurns = 0;
  log({ type: 'start', model: adapter.model, system, task });
  const tokensSoFar = () => ['input_tokens', 'output_tokens', 'cache_read_input_tokens', 'cache_creation_input_tokens'].reduce((n, k) => n + (usage[k] || 0), 0);

  // Time the provider made the run wait (rate limits, capacity): not the model's time.
  let providerWaitMs = 0;
  const over = () => {
    if (signal.cancelled) return 'cancelled';
    if (now() - started - providerWaitMs >= fuse.maxMs) return 'fuse_time';
    if (budget && budget.ceilingUsd > 0 && budget.spentBefore + result.costUsd >= budget.ceilingUsd) return 'ceiling';
    if (budget && budget.ceilingTokens > 0 && (budget.tokensBefore || 0) + tokensSoFar() >= budget.ceilingTokens) return 'ceiling';
    return null;
  };

  // DONE: a configuration's done gate (SENIOR) may refuse it. Its message then goes back to the
  // model with half of each budget renewed, and the conversation goes on ('again').
  const finish = async (text) => {
    if (!onDone) return 'done';
    let g;
    try {
      g = await onDone(text);
    } catch (err) {
      // A gate that cannot run (its tester's or referee's call refused: a spent quota) ends the step
      // as an API error, so the run still writes its result and its final snapshot.
      result.error = { status: err.status || null, type: err.constructor && err.constructor.name, message: String(err.message || err).slice(0, 500) };
      log({ ...result.error, type: 'gate_error', errorType: result.error.type });
      return 'error';
    }
    if (g && g.usage) addUsage(usage, g.usage);
    if (g && g.costUsd) result.costUsd += g.costUsd;
    if (g && g.report) result.gate = g.report;
    if (g && g.message) {
      log({ type: 'gate_reply', round: g.report ? g.report.rounds : null });
      messages.push({ role: 'user', content: g.message });
      if (softCalls > 0) softLimit = result.toolCalls + Math.ceil(softCalls / 2);
      result.softNotedAt = 0;
      if (hardCalls > 0) hardLimit = result.toolCalls + Math.ceil(hardCalls / 2);
      refusedTurns = 0;
      return 'again';
    }
    return 'done';
  };

  // A step that ends without DONE (it gave up, or kept being cut off) still meets its done gate,
  // so the checks of earlier slices run before it is recorded as built (A53). A refusal goes back
  // to the model like any other; the gate's own rounds bound how often.
  const endThroughGate = async (stop) => {
    if (!onDone) { result.stop = stop; return stop; }
    const g = await finish(`DONE (the step ended: ${stop})`);
    if (g === 'again') { result.truncations = 0; result.emptyReplies = 0; result.autoReplies = 0; return 'again'; }
    result.stop = g === 'error' ? 'api_error' : stop;
    return result.stop;
  };

  while (true) {
    const reason = over();
    if (reason) { result.stop = reason; break; }

    // Old tool results are cleared when the history passes the budget (lib/context.js); 0 = never.
    if (contextBudget > 0) {
      const c = context.compact(messages, { budgetChars: contextBudget });
      if (c.cleared || c.reasoning) {
        result.contextClears += c.cleared;
        log({ type: 'context_cleared', results: c.cleared, reasoning: c.reasoning, before: c.before, after: c.after });
      }
    }
    // A fixed window of recent results and writes (lib/context.js mask); 0 = off.
    if (contextWindow > 0) {
      const w = context.mask(messages, { window: contextWindow });
      if (w.results || w.writes) { result.contextClears += w.results; log({ type: 'context_masked', results: w.results, writes: w.writes }); }
    }
    let resp;
    try {
      resp = await adapter.send({ system, messages, tools: adapter.tools });
    } catch (err) {
      result.stop = 'api_error';
      result.error = { status: err.status || null, type: err.constructor && err.constructor.name, message: String(err.message || err).slice(0, 500) };
      // The event's type last: the error's own "type" (its class name) must not replace it.
      log({ ...result.error, type: 'api_error', errorType: result.error.type });
      break;
    }
    result.turns += 1;
    providerWaitMs += Number(resp.waited_ms || 0);
    addUsage(usage, resp.usage);
    const cost = adapter.costOf(resp.usage);
    if (cost !== null) result.costUsd += cost;
    log({ type: 'response', turn: result.turns, stop_reason: resp.stop_reason, content: resp.content, usage: resp.usage, costUsd: cost, tokensSoFar: tokensSoFar() });
    messages.push({ role: 'assistant', content: resp.content });

    if (resp.stop_reason === 'refusal') {
      result.stop = 'refusal';
      result.refusal = resp.stop_details || null;
      break;
    }
    if (resp.stop_reason === 'pause_turn') continue;

    const calls = (resp.content || []).filter((b) => b.type === 'tool_use');
    if (calls.length) {
      const results = [];
      let fused = false;
      let refused = false;
      if (resp.stop_reason === 'max_tokens') {
        // A turn whose calls were cut off counts like a cut-off reply: without this a model that
        // keeps sending a too-long write loops until the time fuse (A53).
        result.truncations += 1;
        log({ type: 'continue', kind: 'truncations', n: result.truncations, calls: calls.length });
      }
      for (const call of calls) {
        if (resp.stop_reason === 'max_tokens') {
          // A call cut off at the output limit may parse as a partial input: never run it.
          results.push({ type: 'tool_result', tool_use_id: call.id, is_error: true, content: 'Your response reached the output token limit and this tool call was cut off, so it was not run. Send it again in smaller pieces: create a long file short first, then add the rest with further edits.' });
          continue;
        }
        if (result.toolCalls >= fuse.maxCalls || over()) {
          fused = true;
          results.push({ type: 'tool_result', tool_use_id: call.id, is_error: true, content: 'Not run: the run reached its limit.' });
          continue;
        }
        if (result.toolCalls >= hardLimit) {
          refused = true;
          results.push({ type: 'tool_result', tool_use_id: call.id, is_error: true, content: HARD_STOP });
          continue;
        }
        result.toolCalls += 1;
        if (call.recovered) result.recoveredCalls += 1;
        if (call.name === 'bash' && call.input && typeof call.input.command === 'string') result.commands.push(call.input.command.slice(0, 2000));
        const out = await execute(call.name, call.input);
        if (out.isError) {
          result.toolErrors += 1;
          if (out.meta && out.meta.malformed) result.malformedCalls += 1;
        }
        log({ type: 'tool', n: result.toolCalls, name: call.name, input: call.input, isError: out.isError, output: out.full, meta: out.meta || null });
        results.push({ type: 'tool_result', tool_use_id: call.id, content: out.content, ...(out.isError ? { is_error: true } : {}) });
      }
      if (result.toolCalls >= softLimit && !fused) {
        const lastResult = results[results.length - 1];
        // Once, then every 10 calls: each note stays in the history and is sent again every turn (A53).
        const noteDue = !result.softNotedAt || result.toolCalls - result.softNotedAt >= 10;
        if (noteDue && lastResult && typeof lastResult.content === 'string') { lastResult.content += softNote(result.toolCalls); result.softNotedAt = result.toolCalls; }
        if (!result.softBudgetAt) { result.softBudgetAt = result.toolCalls; log({ type: 'soft_budget', calls: result.toolCalls }); }
      }
      messages.push({ role: 'user', content: results });
      if (fused) { result.stop = over() || 'fuse_calls'; break; }
      if (resp.stop_reason === 'max_tokens' && result.truncations + result.emptyReplies > maxContinues) {
        const g = await endThroughGate('truncated');
        if (g === 'again') continue;
        break;
      }
      if (refused) {
        refusedTurns += 1;
        if (!result.hardBudgetAt) { result.hardBudgetAt = result.toolCalls; log({ type: 'hard_budget', calls: result.toolCalls }); }
        if (refusedTurns >= 3) {
          // The model keeps calling tools: the step ends here, through its done gate when it has one.
          const g = await finish('DONE (the step used its budget of tool calls)');
          if (g === 'again') continue;
          result.stop = g === 'error' ? 'api_error' : 'budget_calls';
          break;
        }
      }
      continue;
    }

    // The model ended its turn without calling a tool.
    const text = textOf(resp.content);
    result.finalText = text;
    // Cut off at the output limit before it acted, or an empty reply: not a decision to stop.
    // A neutral continue, counted apart from the auto-replies (a provider's output cap or
    // a serving glitch is not the model asking a question or giving up).
    if (resp.stop_reason === 'max_tokens' || !text) {
      const kind = resp.stop_reason === 'max_tokens' ? 'truncations' : 'emptyReplies';
      result[kind] += 1;
      if (result.truncations + result.emptyReplies > maxContinues) {
        const g = await endThroughGate(kind === 'truncations' ? 'truncated' : 'empty');
        if (g === 'again') continue;
        break;
      }
      log({ type: 'continue', kind, n: result[kind] });
      messages.push({ role: 'user', content: kind === 'truncations' ? CUT_OFF : EMPTY });
      continue;
    }
    if (saysDone(text)) {
      const f = await finish(text);
      if (f === 'again') continue;
      result.stop = f === 'error' ? 'api_error' : 'done';
      break;
    }
    if (result.autoReplies >= maxAutoReplies) {
      const g = await endThroughGate('quit');
      if (g === 'again') continue;
      break;
    }
    result.autoReplies += 1;
    result.questions.push(text.slice(0, 1000));
    log({ type: 'auto_reply', n: result.autoReplies, after: text.slice(0, 1000) });
    messages.push({ role: 'user', content: AUTO_REPLY });
  }

  result.usage = usage;
  result.tokens = tokensSoFar();
  result.durationMs = now() - started;
  result.providerWaitMs = providerWaitMs;
  log({ type: 'end', ...result });
  return result;
}

module.exports = { runTask, textOf };
