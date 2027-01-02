

export type ChatThinkingMode = 'default' | 'preserve' | 'remove' | 'override';

export interface ChatAttachmentInput {
  kind: 'image' | 'document';
  media_type: string;
  
  data: string;
  filename?: string | null;
}

export interface WorkspaceChatHistoryMessage {
  role: 'user' | 'assistant';
  text: string;
  attachments?: ChatAttachmentInput[];
}

export type ReasoningEffort = 'low' | 'medium' | 'high';

export interface WorkspaceChatInput {
  provider_id: string;
  model: string;
  message: string;
  system_prompt?: string | null;
  thinking_mode?: ChatThinkingMode;
  thinking_override?: string | null;
  attachments?: ChatAttachmentInput[];
  
  history?: WorkspaceChatHistoryMessage[] | null;
  temperature?: number | null;
  top_p?: number | null;
  max_tokens?: number | null;
  reasoning_effort?: ReasoningEffort | null;
}

interface WorkspaceChatUsage {
  input_tokens: number;
  output_tokens: number;
}

export interface WorkspaceChatResult {
  reply: string;
  reasoning?: string | null;
  model: string;
  finish_reason: string;
  usage?: WorkspaceChatUsage | null;
  cost_micro_usd?: number | null;
  duration_ms: number;
}

export interface WorkspaceChatModelOption {
  provider_id: string;
  model: string;
  id: string;
}

export interface WorkspaceChatModelsResult {
  models: WorkspaceChatModelOption[];
  truncated: boolean;
}

export interface ChatConversationMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  reasoning?: string | null;
  model?: string;
  finish_reason?: string;
  usage?: WorkspaceChatUsage | null;
  duration_ms?: number;
  attachmentCount?: number;
  attachments?: ChatAttachmentInput[];
  stopped?: boolean;
  error?: string | null;
  
  edited?: boolean;
}

export interface ChatReplyStats {
  inputTokens: number | null;
  outputTokens: number | null;
  costMicroUsd: number | null;
  durationMs: number;
  firstOutputMs: number | null;
}

export interface SavedChatMessage {
  role: 'user' | 'assistant';
  text: string;
  reasoning?: string;
  error?: boolean;
  stats?: ChatReplyStats;
}

export interface SavedConversationSummary {
  id: string;
  title: string;
  model_label: string;
  pinned: boolean;
  updated_ms: number;
}

export interface SavedConversation extends SavedConversationSummary {
  messages: SavedChatMessage[];
}

export interface SavedConversationInput {
  title: string;
  model_label: string;
  messages: SavedChatMessage[];
}
