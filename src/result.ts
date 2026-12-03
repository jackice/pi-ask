import { askLimits, normalizeAnswerText, type AskQuestion } from './schema.ts';

export type AskAnswer = {
  readonly selected: readonly number[];
  readonly other?: string;
  readonly text?: string;
  readonly notes?: readonly { readonly option: number; readonly text: string }[];
};

type AnswerPayload = {
  selected?: string[];
  other?: string;
  text?: string;
  notes?: { option: string; text: string }[];
};

export type SubmittedResult = {
  content: [{ type: 'text'; text: string }];
  details: { version: 1; status: 'submitted'; questions: { id: string; question: string }[] };
};

function encodeAnswers(
  questions: readonly AskQuestion[], drafts: readonly AskAnswer[], allowUnanswered: boolean,
): string | undefined {
  if (questions.length === 0 || questions.length !== drafts.length) return undefined;
  const answers: Record<string, AnswerPayload> = Object.create(null);
  for (const [index, question] of questions.entries()) {
    const draft = drafts[index];
    if (!draft) return undefined;
    if (allowUnanswered && draft.selected.length === 0 && draft.other === undefined
      && draft.text === undefined && !draft.notes?.length) continue;
    if (question.type === 'text') {
      if (draft.text === undefined || draft.selected.length || draft.other !== undefined || draft.notes?.length) return undefined;
      const text = normalizeAnswerText(draft.text, askLimits.answer);
      if (text === undefined) return undefined;
      answers[question.id] = { text };
      continue;
    }
    const options = question.options;
    if (!options || draft.text !== undefined || draft.selected.length > options.length) return undefined;
    const count = draft.selected.length + Number(draft.other !== undefined);
    if (count === 0 || (question.type === 'single' && count !== 1)) return undefined;
    const selected = new Set<number>();
    for (const option of draft.selected) {
      if (!Number.isInteger(option) || option < 0 || option >= options.length || selected.has(option)) return undefined;
      selected.add(option);
    }
    if (draft.notes && draft.notes.length > selected.size) return undefined;
    const noteText = new Map<number, string>();
    for (const note of draft.notes ?? []) {
      if (!selected.has(note.option) || noteText.has(note.option)) return undefined;
      const text = normalizeAnswerText(note.text, askLimits.note);
      if (text === undefined) return undefined;
      noteText.set(note.option, text);
    }
    const payload: AnswerPayload = {};
    if (selected.size) payload.selected = [];
    if (draft.other !== undefined) {
      const other = normalizeAnswerText(draft.other, askLimits.answer);
      if (other === undefined) return undefined;
      payload.other = other;
    }
    if (noteText.size) payload.notes = [];
    for (const [i, option] of options.entries()) {
      if (!selected.has(i)) continue;
      payload.selected?.push(option.label);
      const note = noteText.get(i);
      if (note !== undefined) payload.notes?.push({ option: option.label, text: note });
    }
    answers[question.id] = payload;
  }
  const text = JSON.stringify({ status: 'submitted', answers });
  return Buffer.byteLength(text) <= askLimits.json ? text : undefined;
}

export function fitsAnswerBudget(questions: readonly AskQuestion[], drafts: readonly AskAnswer[]): boolean {
  return encodeAnswers(questions, drafts, true) !== undefined;
}

export function encodeSubmitted(
  questions: readonly AskQuestion[], drafts: readonly AskAnswer[],
): SubmittedResult | undefined {
  const text = encodeAnswers(questions, drafts, false);
  if (text === undefined) return undefined;
  return {
    content: [{ type: 'text', text }],
    details: { version: 1, status: 'submitted', questions: questions.map(({ id, question }) => ({ id, question })) },
  };
}
