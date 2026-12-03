import { normalizeAnswerText } from './schema.ts';

export type TextBuffer = {
  readonly text: string;
  /** 光标是 grapheme 序号；边界是内部 UTF-16 切片坐标。 */
  readonly cursor: number;
  readonly boundaries: readonly number[];
};
export type EditDirection = 'left' | 'right' | 'up' | 'down' | 'home' | 'end';

const segmenter = new Intl.Segmenter(undefined, { granularity: 'grapheme' });

export function createBuffer(text: string, position = text.length): TextBuffer {
  const boundaries: number[] = [];
  let cursor = 0;
  // 拼接可能让两侧合为一个 grapheme，此时光标吸附到合并字符的右边界。
  for (const { index } of segmenter.segment(text)) {
    boundaries.push(index);
    if (index < position) cursor++;
  }
  boundaries.push(text.length);
  return { text, cursor, boundaries };
}

function lineStart(buffer: TextBuffer, cursor: number): number {
  while (cursor > 0 && buffer.text[buffer.boundaries[cursor - 1]!] !== '\n') cursor--;
  return cursor;
}

function lineEnd(buffer: TextBuffer, cursor: number): number {
  while (cursor < buffer.boundaries.length - 1 && buffer.text[buffer.boundaries[cursor]!] !== '\n') cursor++;
  return cursor;
}

export function moveCursor<T extends TextBuffer>(buffer: T, direction: EditDirection): T {
  const last = buffer.boundaries.length - 1;
  let cursor = buffer.cursor;
  switch (direction) {
    case 'left': cursor = Math.max(0, cursor - 1); break;
    case 'right': cursor = Math.min(last, cursor + 1); break;
    case 'home': cursor = lineStart(buffer, cursor); break;
    case 'end': cursor = lineEnd(buffer, cursor); break;
    case 'up': {
      const start = lineStart(buffer, cursor);
      if (start > 0) cursor = Math.min(start - 1, lineStart(buffer, start - 1) + cursor - start);
      break;
    }
    case 'down': {
      const end = lineEnd(buffer, cursor);
      if (end < last) cursor = Math.min(lineEnd(buffer, end + 1), end + 1 + cursor - lineStart(buffer, cursor));
      break;
    }
  }
  return cursor === buffer.cursor ? buffer : { ...buffer, cursor };
}

export function deleteText<T extends TextBuffer>(buffer: T, direction: 'backward' | 'forward'): T {
  const start = buffer.cursor - Number(direction === 'backward');
  if (start < 0 || start >= buffer.boundaries.length - 1) return buffer;
  const position = buffer.boundaries[start]!;
  const text = buffer.text.slice(0, position) + buffer.text.slice(buffer.boundaries[start + 1]!);
  return { ...buffer, ...createBuffer(text, position) };
}

type InsertResult<T> = { readonly ok: true; readonly buffer: T }
  | { readonly ok: false; readonly code: 'field_too_large' | 'unsafe_text' };

export function insertText<T extends TextBuffer>(buffer: T, value: string, limit: number): InsertResult<T> {
  if (!value.length) return { ok: true, buffer };
  // 即使 CRLF 折叠，超出两倍 UTF-16 长度的输入也不可能合规。
  if (value.length > limit * 2) return { ok: false, code: 'field_too_large' };
  const normalized = value.includes('\r') ? value.replaceAll('\r\n', '\n') : value;
  if (normalized.length + buffer.text.length > limit) return { ok: false, code: 'field_too_large' };
  const position = buffer.boundaries[buffer.cursor]!;
  const text = buffer.text.slice(0, position) + normalized + buffer.text.slice(position);
  if (Buffer.byteLength(text) > limit) return { ok: false, code: 'field_too_large' };
  // 先独立校验输入块，避免单独的 CR 借用旧缓冲中的 LF 通过校验。
  // 空白草稿合法，追加安全字符仅用于复用最终答案的字符校验。
  const blank = !normalized.trim();
  const probe = blank ? normalized + 'x' : normalized;
  if (normalizeAnswerText(probe, blank ? limit + 1 : limit) !== probe) {
    return { ok: false, code: 'unsafe_text' };
  }
  return { ok: true, buffer: { ...buffer, ...createBuffer(text, position + normalized.length) } };
}
