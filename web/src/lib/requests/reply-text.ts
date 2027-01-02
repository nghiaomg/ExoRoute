// Pulls the assistant's text out of a gateway reply, streamed or not.

type Json = Record<string, unknown>;

const asObject = (value: unknown): Json => (value && typeof value === 'object' ? value as Json : {});
const asList = (value: unknown): Json[] => (Array.isArray(value) ? value.map(asObject) : []);
const asText = (value: unknown): string => (typeof value === 'string' ? value : '');

function parse(raw: string): Json | null {
  try {
    return asObject(JSON.parse(raw));
  } catch {
    return null;
  }
}

function frameText(frame: Json): string {
  const choice = asObject(asList(frame.choices)[0]);
  const chat = asText(asObject(choice.message).content) || asText(asObject(choice.delta).content);
  if (chat) return chat;
  if (frame.type === 'response.output_text.delta') return asText(frame.delta);
  if (frame.type === 'content_block_delta') return asText(asObject(frame.delta).text);
  const parts = [...asList(frame.output).flatMap((item) => asList(item.content)), ...asList(frame.content)];
  return parts.map((part) => asText(part.text)).join('');
}

export function replyText(raw: string): string {
  const whole = parse(raw);
  if (whole) return frameText(whole);
  return raw
    .split(/\r?\n/)
    .filter((line) => line.startsWith('data:'))
    .map((line) => frameText(parse(line.slice(5).trim()) ?? {}))
    .join('');
}
