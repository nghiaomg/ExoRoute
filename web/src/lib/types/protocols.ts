
export type Protocol = 'chat_completions' | 'responses' | 'messages';

export type UpstreamProtocol = Protocol | 'google_generate_content';

/** Client protocols a combo can accept; Gemini clients use generateContent. */
export type ComboProtocol = Protocol | 'google_generate_content';

export type Collection<T> = T[] | { data: T[]; total?: number };
