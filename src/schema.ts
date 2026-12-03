export const askLimits = {
  questions: 8, options: 8, id: 48, question: 1024, header: 80, label: 160, description: 512,
  answer: 2048, note: 512, discuss: 2048, json: 32 * 1024,
} as const;

export type AskQuestionType = 'single' | 'multi' | 'text';
export type AskOption = { readonly label: string; readonly description?: string };
export type AskQuestion = {
  readonly id: string;
  readonly question: string;
  readonly type: AskQuestionType;
  readonly header?: string;
  readonly options?: readonly AskOption[];
  readonly recommended?: readonly number[];
};

export const askParameters = {
  type: 'object', additionalProperties: false, required: ['questions'], properties: {
    questions: { type: 'array', minItems: 1, maxItems: askLimits.questions, items: {
      type: 'object', additionalProperties: false, required: ['id', 'question'], properties: {
        id: { type: 'string' }, question: { type: 'string' }, header: { type: 'string' },
        type: { type: 'string', enum: ['single', 'multi', 'text'] },
        options: { type: 'array', minItems: 2, maxItems: askLimits.options, items: {
          type: 'object', additionalProperties: false, required: ['label'], properties: {
            label: { type: 'string' }, description: { type: 'string' },
          },
        } },
        recommended: { type: 'array', maxItems: askLimits.options, items: { type: 'integer', minimum: 0 } },
      },
    } },
  },
} as const;

const unsafeCharacter = /[\p{Cc}\p{Cs}\u061c\u200e\u200f\u202a-\u202e\u2066-\u206f]/u;
const multilineUnsafeCharacter = /[\x00-\x09\x0b-\x1f\x7f-\x9f\p{Cs}\u061c\u200e\u200f\u202a-\u202e\u2066-\u206f]/u;
const identifier = /^[A-Za-z][A-Za-z0-9_-]*$/u;
const questionFields = askParameters.properties.questions.items.properties;
const optionFields = questionFields.options.items.properties;

type ValidationCode = 'expected_object' | 'unknown_field' | 'unexpected_field' | 'invalid_count' | 'invalid_id'
  | 'duplicate_id' | 'invalid_type' | 'expected_text' | 'empty_text' | 'unsafe_text' | 'field_too_large'
  | 'duplicate_label' | 'invalid_index' | 'duplicate_index' | 'params_too_large';
type Invalid = { readonly ok: false; readonly code: ValidationCode; readonly path: string };
export type AskParamsValidation = Invalid | { readonly ok: true; readonly questions: readonly AskQuestion[] };

function invalid(code: ValidationCode, path: string): Invalid {
  return { ok: false, code, path };
}

export function isAskId(value: unknown): value is string {
  return typeof value === 'string' && value.length <= askLimits.id && identifier.test(value)
    && value !== 'constructor' && value !== 'prototype';
}

export function normalizeAnswerText(value: string, limit: number): string | undefined {
  if (value.length > limit * 2) return undefined;
  const normalized = value.includes('\r') ? value.replaceAll('\r\n', '\n') : value;
  if (!normalized.trim() || multilineUnsafeCharacter.test(normalized) || Buffer.byteLength(normalized) > limit) {
    return undefined;
  }
  return normalized;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  if (value === null || typeof value !== 'object') return false;
  const prototype: unknown = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

function readText(value: unknown, path: string, limit: number, multiline = false, required = false): string | Invalid {
  if (typeof value !== 'string') return invalid('expected_text', path);
  if (value.length > limit || Buffer.byteLength(value) > limit) return invalid('field_too_large', path);
  if ((multiline ? multilineUnsafeCharacter : unsafeCharacter).test(value)) return invalid('unsafe_text', path);
  if (required && !value.trim()) return invalid('empty_text', path);
  return value;
}

export function validateAskParams(value: unknown): AskParamsValidation {
  if (!isRecord(value)) return invalid('expected_object', 'questions');
  if (Object.keys(value).some((key) => key !== 'questions')) return invalid('unknown_field', 'questions');
  if (!Array.isArray(value.questions) || value.questions.length < 1 || value.questions.length > askLimits.questions) {
    return invalid('invalid_count', 'questions');
  }

  const ids = new Set<string>();
  const questions: AskQuestion[] = [];
  for (let i = 0; i < value.questions.length; i++) {
    const raw: unknown = value.questions[i];
    const path = `questions[${i}]`;
    if (!isRecord(raw)) return invalid('expected_object', path);
    if (Object.keys(raw).some((key) => !Object.hasOwn(questionFields, key))) return invalid('unknown_field', path);
    if (!isAskId(raw.id)) return invalid('invalid_id', `${path}.id`);
    if (ids.has(raw.id)) return invalid('duplicate_id', `${path}.id`);
    const type = raw.type === undefined ? 'single' : raw.type;
    if (type !== 'single' && type !== 'multi' && type !== 'text') return invalid('invalid_type', `${path}.type`);
    const question = readText(raw.question, `${path}.question`, askLimits.question, true, true);
    if (typeof question !== 'string') return question;
    const header = raw.header === undefined ? undefined : readText(raw.header, `${path}.header`, askLimits.header);
    if (header !== undefined && typeof header !== 'string') return header;
    const common: AskQuestion = { id: raw.id, question, type, ...(header === undefined ? {} : { header }) };
    ids.add(raw.id);

    if (type === 'text') {
      if (Object.hasOwn(raw, 'options')) return invalid('unexpected_field', `${path}.options`);
      if (Object.hasOwn(raw, 'recommended')) return invalid('unexpected_field', `${path}.recommended`);
      questions.push(common);
      continue;
    }
    if (!Array.isArray(raw.options) || raw.options.length < 2 || raw.options.length > askLimits.options) {
      return invalid('invalid_count', `${path}.options`);
    }
    const options: AskOption[] = [];
    const labels = new Set<string>();
    for (let j = 0; j < raw.options.length; j++) {
      const option: unknown = raw.options[j];
      const optionPath = `${path}.options[${j}]`;
      if (!isRecord(option)) return invalid('expected_object', optionPath);
      if (Object.keys(option).some((key) => !Object.hasOwn(optionFields, key))) return invalid('unknown_field', optionPath);
      const label = readText(option.label, `${optionPath}.label`, askLimits.label, false, true);
      if (typeof label !== 'string') return label;
      const identity = label.trim();
      if (labels.has(identity)) return invalid('duplicate_label', `${optionPath}.label`);
      labels.add(identity);
      const description = option.description === undefined ? undefined
        : readText(option.description, `${optionPath}.description`, askLimits.description, true);
      if (description !== undefined && typeof description !== 'string') return description;
      options.push(description === undefined ? { label } : { label, description });
    }
    if (raw.recommended === undefined) {
      questions.push({ ...common, options });
      continue;
    }
    if (!Array.isArray(raw.recommended) || raw.recommended.length > (type === 'single' ? 1 : options.length)) {
      return invalid('invalid_count', `${path}.recommended`);
    }
    const recommended: number[] = [];
    for (let j = 0; j < raw.recommended.length; j++) {
      const index: unknown = raw.recommended[j];
      const indexPath = `${path}.recommended[${j}]`;
      if (typeof index !== 'number' || !Number.isInteger(index) || index < 0 || index >= options.length) {
        return invalid('invalid_index', indexPath);
      }
      if (recommended.includes(index)) return invalid('duplicate_index', indexPath);
      recommended.push(index);
    }
    questions.push({ ...common, options, recommended });
  }
  // 只按原始 JSON 计费，不把规范化时补入的默认字段计入请求预算。
  if (Buffer.byteLength(JSON.stringify(value)) > askLimits.json) return invalid('params_too_large', 'questions');
  return { ok: true, questions };
}
