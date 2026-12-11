import type { ToolDefinition } from '@earendil-works/pi-coding-agent';
import { AskResultView, Inset, fromPiTheme, normalizeWidth, truncate, type AskResultViewModel } from '@jackice/pi-ui';
import type { AskOutcome } from './controller.ts';
import type { SubmittedResult } from './result.ts';
import { askLimits, isAskId, normalizeAnswerText, validateAskParams, type AskParamsValidation, type AskQuestion } from './schema.ts';

type Invalid = Extract<AskParamsValidation, { ok: false }>;
type HostUnavailable = { status: 'unavailable'; code: 'unsupported_mode' | 'child_agent' | 'viewport_too_small' };
type HistoryStatus = AskResultViewModel['status'];
type PlainDetails = { version: 1; status: Exclude<HistoryStatus, 'submitted'> };
type Encoded = (SubmittedResult | { content: SubmittedResult['content']; details: PlainDetails }) & { isError: boolean };
type HistoryQuestion = AskResultViewModel['questions'][number];
type HistoryAnswer = HistoryQuestion['answers'][number];
type Decoded = { status: 'submitted'; answers: Map<string, HistoryAnswer[]> }
  | { status: Exclude<HistoryStatus, 'submitted'>; message?: string };

const labels: Readonly<Record<HistoryStatus, string>> = {
  submitted: 'Submitted', discuss: 'Discuss', cancelled: 'Cancelled', unavailable: 'Unavailable',
  busy: 'Busy', invalid: 'Invalid', failed: 'Failed',
};
const unavailable = {
  unsupported_mode: 'Interactive questions are not supported in this mode.',
  child_agent: 'Interactive questions are not available to a child agent.',
  surface_unavailable: 'The interactive surface is unavailable.',
  viewport_too_small: 'The terminal is too small for an interactive question.',
} satisfies Record<Extract<AskOutcome | HostUnavailable, { status: 'unavailable' }>['code'], string>;
const invalid = {
  expected_object: 'Expected an object.',
  unknown_field: 'Contains an unknown field.',
  unexpected_field: 'This field is not allowed for this question type.',
  invalid_count: 'Contains an invalid number of items.',
  invalid_id: 'The question ID is invalid.',
  duplicate_id: 'The question ID is already in use.',
  invalid_type: 'The question type is invalid.',
  expected_text: 'Expected text.',
  empty_text: 'Text cannot be empty.',
  unsafe_text: 'Text contains unsafe characters.',
  field_too_large: 'The field exceeds its size limit.',
  duplicate_label: 'The option label is already in use.',
  invalid_index: 'The option index is invalid.',
  duplicate_index: 'The option index is already in use.',
  params_too_large: 'The parameters exceed the total size limit.',
} satisfies Record<Invalid['code'], string>;
const failed = {
  host_error: 'The host could not complete the interaction.',
  ui_error: 'The question interface could not complete the interaction.',
  result_error: 'The result could not be encoded.',
} satisfies Record<Extract<AskOutcome, { status: 'failed' }>['code'], string>;

function isInvalidPath(path: unknown): path is string {
  return typeof path === 'string' && path.length <= 40
    && /^questions(?:\[[0-7]\](?:\.(?:id|type|question|header|options(?:\[[0-7]\](?:\.(?:label|description))?)?|recommended(?:\[[0-7]\])?))?)?$/u.test(path);
}

function isErrorStatus(status: HistoryStatus): boolean {
  return status === 'invalid' || status === 'failed';
}

function encodeTerminal(payload: { status: PlainDetails['status']; code?: string; path?: string; text?: string }): Encoded {
  const { status } = payload;
  return {
    content: [{ type: 'text', text: JSON.stringify(payload) }],
    details: { version: 1, status },
    isError: isErrorStatus(status),
  };
}

export function encodeAskOutcome(outcome: AskOutcome | Invalid | HostUnavailable): Encoded {
  if ('ok' in outcome) {
    return encodeTerminal({ status: 'invalid', code: outcome.code, ...(isInvalidPath(outcome.path) ? { path: outcome.path } : {}) });
  }
  switch (outcome.status) {
    case 'submitted': return { ...outcome.result, isError: false };
    case 'discuss': {
      const text = normalizeAnswerText(outcome.text, askLimits.discuss);
      return text === undefined ? encodeTerminal({ status: 'failed', code: 'result_error' })
        : encodeTerminal({ status: 'discuss', text });
    }
    case 'cancelled':
    case 'busy': return encodeTerminal({ status: outcome.status });
    case 'unavailable':
    case 'failed': return encodeTerminal({ status: outcome.status, code: outcome.code });
  }
}

function ownValue(value: object, key: PropertyKey): unknown {
  return Object.getOwnPropertyDescriptor(value, key)?.value;
}

function isDataProperty(value: object, key: PropertyKey): boolean {
  const descriptor = Object.getOwnPropertyDescriptor(value, key);
  return descriptor?.enumerable === true && Object.hasOwn(descriptor, 'value');
}

function isDataRecord(value: unknown, maxFields: number): value is Record<string, unknown> {
  if (value === null || typeof value !== 'object') return false;
  const prototype: unknown = Object.getPrototypeOf(value);
  if (prototype !== Object.prototype && prototype !== null) return false;
  const keys = Reflect.ownKeys(value);
  return keys.length <= maxFields && keys.every(key => typeof key === 'string' && isDataProperty(value, key));
}

function isDataArray(value: unknown, maxItems: number): value is readonly unknown[] {
  if (!Array.isArray(value) || Object.getPrototypeOf(value) !== Array.prototype || value.length > maxItems
    || Reflect.ownKeys(value).length !== value.length + 1) return false;
  for (let i = 0; i < value.length; i++) if (!isDataProperty(value, i)) return false;
  return true;
}

// 只让普通、有界的 JSON 数据进入参数校验器，避免读取历史对象上的 getter 或 toJSON。
function isArgsData(value: unknown, depth = 5): boolean {
  if (value === null || typeof value === 'string' || typeof value === 'boolean' || typeof value === 'number') return true;
  if (depth === 0) return false;
  if (isDataArray(value, askLimits.options)) return value.every(item => isArgsData(item, depth - 1));
  return isDataRecord(value, 6) && Object.values(value).every(item => isArgsData(item, depth - 1));
}

function exactKeys(value: Record<string, unknown>, ...keys: string[]): boolean {
  return Object.keys(value).length === keys.length && keys.every(key => Object.hasOwn(value, key));
}

function isCode<K extends string>(value: unknown, messages: Record<K, string>): value is K {
  return typeof value === 'string' && Object.hasOwn(messages, value);
}

function isWireText(value: unknown, limit: number, multiline = true): value is string {
  return typeof value === 'string' && value.length <= limit && (multiline || !value.includes('\n'))
    && normalizeAnswerText(value, limit) === value;
}

// JSON.parse 会吞掉重复字段。只扫描已通过语法与形状校验的有界 JSON，拒绝有歧义的历史。
function hasUniqueJsonKeys(json: string): boolean {
  const objects: Set<string>[] = [];
  for (const [token, key] of json.matchAll(/("(?:[^"\\]|\\.)*")\s*:|"(?:[^"\\]|\\.)*"|[{}]/gu)) {
    if (token === '{') {
      if (objects.length === 4) return false;
      objects.push(new Set());
    } else if (token === '}') {
      objects.pop();
    } else if (key !== undefined) {
      const fields = objects.at(-1);
      const decoded: unknown = key.includes('\\') ? JSON.parse(key) : key.slice(1, -1);
      if (fields === undefined || typeof decoded !== 'string' || fields.has(decoded)) return false;
      fields.add(decoded);
    }
  }
  return true;
}

function decodeAnswer(value: unknown): HistoryAnswer[] | undefined {
  if (!isDataRecord(value, 3)) return undefined;
  if (Object.hasOwn(value, 'text')) {
    return exactKeys(value, 'text') && isWireText(value.text, askLimits.answer) ? [{ kind: 'text', text: value.text }] : undefined;
  }
  if (Object.keys(value).some(key => key !== 'selected' && key !== 'other' && key !== 'notes')) return undefined;
  const answers: HistoryAnswer[] = [];
  const labels = new Set<string>();
  const selected: unknown = Object.hasOwn(value, 'selected') ? value.selected : undefined;
  if (selected !== undefined) {
    if (!Array.isArray(selected) || selected.length === 0 || selected.length > askLimits.options) return undefined;
    for (const label of selected) {
      if (!isWireText(label, askLimits.label, false)) return undefined;
      const identity = label.trim();
      if (labels.has(identity)) return undefined;
      labels.add(identity);
      answers.push({ kind: 'option', text: label });
    }
  }
  const notes: unknown = Object.hasOwn(value, 'notes') ? value.notes : undefined;
  if (notes !== undefined) {
    if (!Array.isArray(notes) || notes.length === 0 || notes.length > answers.length) return undefined;
    let previous = -1;
    for (const note of notes) {
      if (!isDataRecord(note, 2) || !exactKeys(note, 'option', 'text') || !isWireText(note.text, askLimits.note)) return undefined;
      const index = answers.findIndex((answer, i) => i > previous && answer.text === note.option);
      const answer = answers[index];
      if (!answer) return undefined;
      answers[index] = { ...answer, note: note.text };
      previous = index;
    }
  }
  if (Object.hasOwn(value, 'other')) {
    if (!isWireText(value.other, askLimits.answer)) return undefined;
    answers.push({ kind: 'other', text: value.other });
  }
  return answers.length ? answers : undefined;
}

function decodePayload(value: unknown): Decoded | undefined {
  if (!isDataRecord(value, 3) || !Object.hasOwn(value, 'status')) return undefined;
  switch (value.status) {
    case 'submitted': {
      if (!exactKeys(value, 'status', 'answers') || !isDataRecord(value.answers, askLimits.questions)) return undefined;
      const ids = Object.keys(value.answers);
      if (ids.length === 0) return undefined;
      const answers = new Map<string, HistoryAnswer[]>();
      for (const id of ids) {
        if (!isAskId(id)) return undefined;
        const answer = decodeAnswer(value.answers[id]);
        if (!answer) return undefined;
        answers.set(id, answer);
      }
      return { status: value.status, answers };
    }
    case 'discuss':
      return exactKeys(value, 'status', 'text') && isWireText(value.text, askLimits.discuss)
        ? { status: value.status, message: value.text } : undefined;
    case 'cancelled':
    case 'busy':
      return exactKeys(value, 'status') ? { status: value.status } : undefined;
    case 'unavailable':
      return exactKeys(value, 'status', 'code') && isCode(value.code, unavailable)
        ? { status: value.status, message: unavailable[value.code] } : undefined;
    case 'failed':
      return exactKeys(value, 'status', 'code') && isCode(value.code, failed)
        ? { status: value.status, message: failed[value.code] } : undefined;
    case 'invalid': {
      if (!isCode(value.code, invalid)) return undefined;
      if (exactKeys(value, 'status', 'code')) return { status: value.status, message: invalid[value.code] };
      if (!exactKeys(value, 'status', 'code', 'path') || !isInvalidPath(value.path)) return undefined;
      return { status: value.status, message: `${value.path}: ${invalid[value.code]}` };
    }
    default: return undefined;
  }
}

function decodeContent(result: object, contextError: boolean | undefined): Decoded | undefined {
  const content = ownValue(result, 'content');
  if (!isDataArray(content, 1) || content.length !== 1) return undefined;
  const block = content[0];
  if (!isDataRecord(block, 2) || !exactKeys(block, 'type', 'text') || block.type !== 'text') return undefined;
  const { text } = block;
  if (typeof text !== 'string' || text.length > askLimits.json || Buffer.byteLength(text) > askLimits.json) return undefined;
  const decoded = decodePayload(JSON.parse(text));
  if (!decoded) return undefined;
  const resultError = ownValue(result, 'isError');
  const expected = isErrorStatus(decoded.status);
  if ((resultError !== undefined && resultError !== expected) || (contextError !== undefined && contextError !== expected)) return undefined;
  return hasUniqueJsonKeys(text) ? decoded : undefined;
}

function matchesArgs(question: AskQuestion, detail: HistoryQuestion): boolean {
  if (question.id !== detail.id || question.question !== detail.question) return false;
  if (question.type === 'text') return detail.answers[0]?.kind === 'text';
  if (detail.answers[0]?.kind === 'text' || (question.type === 'single' && detail.answers.length !== 1)) return false;
  const options = question.options ?? [];
  let previous = -1;
  for (const answer of detail.answers) {
    if (answer.kind !== 'option') continue;
    const index = options.findIndex((option, i) => i > previous && option.label === answer.text);
    if (index === -1) return false;
    previous = index;
  }
  return true;
}

function decodeDetails(details: unknown, outcome: Decoded, args: unknown): readonly HistoryQuestion[] | undefined {
  if (!isDataRecord(details, 3) || details.version !== 1 || details.status !== outcome.status) return undefined;
  if (outcome.status !== 'submitted') return exactKeys(details, 'version', 'status') ? [] : undefined;
  if (!exactKeys(details, 'version', 'status', 'questions')) return undefined;
  const raw = details.questions;
  if (!isDataArray(raw, askLimits.questions) || raw.length !== outcome.answers.size) return undefined;
  const questions: HistoryQuestion[] = [];
  const ids = new Set<string>();
  for (const item of raw) {
    if (!isDataRecord(item, 2) || !exactKeys(item, 'id', 'question') || !isAskId(item.id)
      || ids.has(item.id) || !isWireText(item.question, askLimits.question)) return undefined;
    const answers = outcome.answers.get(item.id);
    if (!answers) return undefined;
    ids.add(item.id);
    questions.push({ id: item.id, question: item.question, answers });
  }
  if (args !== undefined) {
    if (!isArgsData(args)) return undefined;
    const validation = validateAskParams(args);
    if (!validation.ok || validation.questions.length !== questions.length) return undefined;
    for (const [i, question] of validation.questions.entries()) {
      const detail = questions[i];
      if (!detail || !matchesArgs(question, detail)) return undefined;
    }
  }
  return questions;
}

type CallRenderer = NonNullable<ToolDefinition['renderCall']>;
type ResultRenderer = NonNullable<ToolDefinition['renderResult']>;

const emptyResult = { render: () => [], invalidate() {} };
const askCall = {
  render: (width: number) => normalizeWidth(width) ? [truncate('Ask', width)] : [],
  invalidate() {},
};

function renderFallback(width: number, outcome: Decoded | undefined): string[] {
  const limit = normalizeWidth(width);
  if (!limit) return [];
  if (!outcome) return [truncate('Ask · Historical result unreadable.', limit)];
  const title = truncate(`Ask · ${labels[outcome.status]}`, limit);
  const message = outcome.status === 'submitted' ? 'Question details unavailable.'
    : outcome.status === 'discuss' ? 'Discussion was submitted.' : outcome.message;
  return message ? [title, truncate(message, limit)] : [title];
}

// G0 冻结的短调用行适用于 TUI 和 HTML；不读取流式参数，也不依赖宿主默认渲染。
export const renderAskCall: CallRenderer = () => askCall;

export const renderAskResult: ResultRenderer = (result, options, theme, context) => {
  if (options.isPartial) return emptyResult;
  let outcome: Decoded | undefined;
  try {
    outcome = decodeContent(result, context.isError);
    if (outcome) {
      const questions = decodeDetails(ownValue(result, 'details'), outcome, context.args);
      if (!questions && ownValue(result, 'details') !== undefined) outcome = undefined;
      if (questions && outcome) {
        const message = outcome.status === 'submitted' ? undefined : outcome.message;
        const view = new AskResultView(fromPiTheme(theme), {
          status: outcome.status, questions, ...(message === undefined ? {} : { message }),
          expanded: options.expanded, framed: true,
        });
        const pad = context.outputPad ?? 1;
        const framed = new Inset(view, pad);
        const fallback = new Inset({ render: (width: number) => renderFallback(width, outcome) }, pad);
        return {
          render(width) {
            try {
              // Pi 需要可变行数组；缓存及其只读行归 pi-ui 组件所有。
              return [...framed.render(width)];
            } catch {
              return [...fallback.render(width)];
            }
          },
          invalidate() { framed.invalidate(); },
        };
      }
    }
  } catch {
    // 无论是 JSON 损坏还是宿主传入异常对象，都不能退回原始参数或结果。
  }
  const fallback = new Inset({ render: (width: number) => renderFallback(width, outcome) }, context.outputPad ?? 1);
  return { render: (width) => [...fallback.render(width)], invalidate() {} };
};
