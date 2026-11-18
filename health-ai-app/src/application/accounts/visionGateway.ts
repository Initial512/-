import { AccountError } from './api.ts';
import type { DeepSeekSuccess } from '../../infrastructure/deepseek/client.ts';

type State = 'accepted' | 'queued' | 'dispatching' | 'succeeded' | 'failed' | 'cancelled' | 'delivery_uncertain';
export type VisionStatus = { state: State; result?: DeepSeekSuccess };
export interface VisionGateway {
  identity(): string | null;
  hashJpeg(base64: string): Promise<string>;
  submit(operation: string, base64: string, sha256: string, description: string | null, intent: 'initial' | 'append' | 'correction'): Promise<VisionStatus>;
  lookup(operation: string): Promise<VisionStatus>;
}

function status(value: unknown): VisionStatus {
  const v = value as { state?: State; result?: { content?: unknown; model?: string; finish_reason?: string; usage?: Record<string, number> } } | null;
  if (!v?.state || !['accepted', 'queued', 'dispatching', 'succeeded', 'failed', 'cancelled', 'delivery_uncertain'].includes(v.state)) {
    throw new AccountError(502, 'invalid_gateway_response');
  }
  if (v.state !== 'succeeded') return { state: v.state };
  const r = v.result;
  if (typeof r?.content !== 'string') throw new AccountError(502, 'invalid_gateway_result');
  const count = (key: string) => {
    const n = r.usage?.[key];
    return typeof n === 'number' && Number.isSafeInteger(n) && n >= 0 ? n : null;
  };
  return { state: v.state, result: { ok: true, httpStatus: 200, content: r.content, model: r.model ?? null,
    finishReason: r.finish_reason ?? null, latencyMs: 0, usage: { promptTokens: count('prompt_tokens'),
      completionTokens: count('completion_tokens'), totalTokens: count('total_tokens'),
      promptCacheHitTokens: count('prompt_cache_hit_tokens'), promptCacheMissTokens: count('prompt_cache_miss_tokens') } } };
}

export function createVisionGateway(identity: VisionGateway['identity'], hashJpeg: VisionGateway['hashJpeg'],
  request: (path: string, body?: unknown, method?: string) => Promise<unknown>): VisionGateway {
  return {
    identity, hashJpeg,
    async submit(operation, base64, sha256, description, intent) {
      return status(await request('/v1/ai/recognitions', {
        operation_id: operation, contract_version: 'v1', consent_version: 'cost-notice-v1',
        image: { mime: 'image/jpeg', base64, sha256 }, user_description: description, intent,
      }, 'POST'));
    },
    async lookup(operation) { return status(await request('/v1/ai/operations/' + operation, undefined, 'GET')); },
  };
}
