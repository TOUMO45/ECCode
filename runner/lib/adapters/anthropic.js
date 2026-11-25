'use strict';
// The Anthropic Messages API adapter. Capabilities it needs from the model:
// native tool use with the Anthropic-defined bash and text-editor tools. Models
// without them are refused here with an explicit error, never run degraded.
//
// Every configuration gets the same request: the same tools, effort, and
// automatic prompt caching (a cost saving that changes no output). No refusal
// fallback is configured: a fallback would answer with a different model than
// the one under test, so a refusal ends the run and is reported as such.

const AnthropicSDK = require('@anthropic-ai/sdk');
const { costOf, priceOf } = require('../pricing');
const { UnsupportedError } = require('../configs');

const Anthropic = AnthropicSDK.default || AnthropicSDK.Anthropic;

// Models this adapter has been written for. Others fail fast with UNSUPPORTED.
const SUPPORTED = new Set(['claude-haiku-5-5', 'claude-sonnet-5-5', 'claude-opus-5-5']);

const TOOLS = [
  { type: 'bash_20250124', name: 'bash' },
  { type: 'text_editor_20250728', name: 'str_replace_based_edit_tool' },
];

function create({ model, effort = 'medium', maxTokens = 64000, client = null, priceOverride = null }) {
  if (!SUPPORTED.has(model)) throw new UnsupportedError(`the anthropic adapter does not support ${model} (supported: ${[...SUPPORTED].join(', ')})`);
  if (!priceOf(model, priceOverride)) throw new UnsupportedError(`no price is known for ${model}; spending cannot be tracked`);
  const api = client || new Anthropic({ maxRetries: 4, timeout: 20 * 60 * 1000 });
  return {
    name: 'anthropic',
    model,
    effort,
    tools: TOOLS,
    capabilities: { nativeToolUse: true, tools: TOOLS.map((t) => t.type) },
    costOf: (usage) => costOf(model, usage || {}, priceOverride),
    async send({ system, messages, tools }) {
      // Streaming keeps a long turn under the HTTP timeouts; finalMessage() gives the whole message.
      const stream = api.messages.stream({
        model,
        max_tokens: maxTokens,
        system,
        messages,
        tools,
        cache_control: { type: 'ephemeral' },
        ...(effort ? { output_config: { effort } } : {}),
      });
      const msg = await stream.finalMessage();
      return { content: msg.content, stop_reason: msg.stop_reason, stop_details: msg.stop_details || null, usage: msg.usage, model: msg.model };
    },
  };
}

module.exports = { create, SUPPORTED, TOOLS };
