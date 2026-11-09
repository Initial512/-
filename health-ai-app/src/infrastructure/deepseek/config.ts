/**
 * DeepSeek 接入常量。核对来源（2026-10-26）：
 * - https://api-docs.deepseek.com/zh-cn/guides/vision/
 * - https://api-docs.deepseek.com/zh-cn/api/create-chat-completion
 * 真实可用性必须以真机 + 用户自有 Key 的成功调用为准。
 */
export const DEEPSEEK_CHAT_COMPLETIONS_URL = 'https://api.deepseek.com/chat/completions';
export const DEEPSEEK_VISION_MODEL = 'deepseek-flash';
export const PROMPT_VERSION = 'food-portion-v5';

export const DEFAULT_TIMEOUT_MS = 60_000;
/** 保持 2048，避免未经批准提高单次输出费用；截断由 finish_reason=length 明确失败。 */
export const MAX_COMPLETION_TOKENS = 2048;

/** 上传前压缩参数：DeepSeek 会把大图缩至约 1300×1300 总像素，再大只浪费带宽 */
export const UPLOAD_MAX_EDGE_PX = 1280;
export const UPLOAD_JPEG_QUALITY = 0.7;
/** 自定的单图上限（远低于官方 32 MiB 内联上限），超过则拒绝发送 */
export const UPLOAD_MAX_BASE64_CHARS = 6 * 1024 * 1024;
