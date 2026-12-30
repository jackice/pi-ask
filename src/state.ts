import { createBuffer, deleteText, insertText, moveCursor, type TextBuffer } from './editor.ts';
import { encodeSubmitted, fitsAnswerBudget, type AskAnswer, type SubmittedResult } from './result.ts';
import { askLimits, type AskQuestion } from './schema.ts';

export type AskFocus =
  | { readonly kind: 'option' | 'reviewQuestion'; readonly index: number }
  | { readonly kind: 'other' | 'removeOther' | 'text' | 'next' | 'submit' | 'editor' | 'done' | 'sendDiscuss' };

type AskEditTarget = { readonly kind: 'other' | 'text' | 'discuss' }
  | { readonly kind: 'note'; readonly option: number };

type AskEditor = TextBuffer & {
  readonly target: AskEditTarget;
  readonly multiline: boolean;
  readonly returnFocus: AskFocus;
};

type AskErrorCode = 'required' | 'empty_text' | 'unsafe_text' | 'field_too_large' | 'result_too_large';
type AskError = {
  readonly code: AskErrorCode;
  readonly question: number | 'review';
  readonly focus: AskFocus;
};

type AskDraftState = {
  readonly activeQuestion: number | 'review';
  readonly answers: readonly AskAnswer[];
  readonly focus: AskFocus;
  readonly returnToReview?: true | undefined;
  readonly editing?: AskEditor | undefined;
  readonly discussion?: { readonly text: string; readonly returnFocus: AskFocus } | undefined;
  readonly error?: AskError | undefined;
};

export type AskState = AskDraftState & {
  readonly questions: readonly AskQuestion[];
  readonly revision: number;
  readonly contentRevision: number;
};

export type AskAction =
  | { readonly type: 'move'; readonly direction: 'left' | 'right' | 'up' | 'down' }
  | { readonly type: 'tab'; readonly reverse?: boolean }
  | { readonly type: 'select'; readonly index: number }
  | { readonly type: 'insert'; readonly text: string }
  | { readonly type: 'delete'; readonly direction: 'backward' | 'forward' }
  | { readonly type: 'enter' | 'toggle' | 'note' | 'discuss' | 'saveEdit' | 'cancel' | 'home' | 'end' };

export type AskEffect = { readonly status: 'submitted'; readonly result: SubmittedResult }
  | { readonly status: 'discuss'; readonly text: string }
  | { readonly status: 'cancelled' };

type Transition = { state: AskState; effect?: AskEffect };
const emptyAnswer: AskAnswer = { selected: [] };

function firstFocus(question: AskQuestion, answer?: AskAnswer): AskFocus {
  if (question.type === 'text') return { kind: 'text' };
  const selected = answer?.selected[0];
  if (selected !== undefined) return { kind: 'option', index: selected };
  if (answer?.other !== undefined) return { kind: 'other' };
  return { kind: 'option', index: question.recommended?.[0] ?? 0 };
}

/** 接收已经由 schema 验证的非空问卷。 */
export function createAskState(questions: readonly AskQuestion[]): AskState {
  return {
    questions,
    answers: questions.map(() => emptyAnswer),
    activeQuestion: 0,
    focus: firstFocus(questions[0]!),
    revision: 0,
    contentRevision: 0,
  };
}

function sameFocus(a: AskFocus, b: AskFocus): boolean {
  return a.kind === b.kind && (!('index' in a) || ('index' in b && a.index === b.index));
}

function update(state: AskState, changes: Partial<AskDraftState>, contentChanged = false): AskState {
  return {
    ...state,
    ...changes,
    revision: state.revision + 1,
    contentRevision: state.contentRevision + Number(contentChanged),
  };
}

function setFocus(state: AskState, focus: AskFocus): AskState {
  return sameFocus(state.focus, focus) ? state : update(state, { focus });
}

function errorAt(state: AskState, code: AskErrorCode, focus = state.focus, question = state.activeQuestion): AskState {
  const changedFocus = !sameFocus(state.focus, focus);
  if (!changedFocus && state.error?.code === code && state.error.question === question
    && sameFocus(state.error.focus, focus)) return state;
  return update(state, { focus, error: { code, question, focus } });
}

function confirmationFocus(state: AskState): AskFocus {
  return { kind: state.questions.length === 1 ? 'submit' : 'next' };
}

function reviewFocus(answers: readonly AskAnswer[]): AskFocus {
  const missing = answers.findIndex((answer) => !answered(answer));
  return { kind: 'reviewQuestion', index: missing === -1 ? 0 : missing };
}

type VisitTarget = AskState['activeQuestion'];
type VisitOptions = {
  readonly answers?: readonly AskAnswer[];
  readonly focus?: AskFocus;
  readonly returnToReview?: true;
  readonly error?: AskError;
};

function visit(state: AskState, activeQuestion: VisitTarget, options: VisitOptions = {}): AskState {
  const answers = options.answers ?? state.answers;
  const focus = options.focus ?? (activeQuestion === 'review'
    ? reviewFocus(answers)
    : firstFocus(state.questions[activeQuestion]!, answers[activeQuestion]));
  const error = options.error;
  const returnToReview = options.returnToReview;
  if (state.activeQuestion === activeQuestion && state.answers === answers && sameFocus(state.focus, focus)
    && state.error === error && state.returnToReview === returnToReview) return state;
  return update(state, { activeQuestion, answers, focus, error, returnToReview }, true);
}

function isAnswerFocus(question: AskQuestion, focus: AskFocus): boolean {
  return question.type === 'text'
    ? focus.kind === 'text'
    : focus.kind === 'option' || focus.kind === 'other';
}

function tabFocus(state: AskState, reverse: boolean | undefined): AskState {
  const forward = reverse !== true;
  const index = state.activeQuestion;
  if (index === 'review') {
    const inQuestions = state.focus.kind === 'reviewQuestion';
    return setFocus(state, inQuestions ? { kind: 'submit' } : reviewFocus(state.answers));
  }
  const question = state.questions[index]!;
  const answer = state.answers[index]!;
  const primary = confirmationFocus(state);
  const ring: ('answer' | 'primary' | 'removeOther')[] = answer.other !== undefined
    ? ['answer', 'primary', 'removeOther'] : ['answer', 'primary'];
  const group = state.focus.kind === 'removeOther' ? 'removeOther'
    : sameFocus(state.focus, primary) ? 'primary'
      : isAnswerFocus(question, state.focus) ? 'answer' : 'answer';
  const next = ring[(ring.indexOf(group) + (forward ? 1 : -1) + ring.length) % ring.length]!;
  if (next === 'primary') return setFocus(state, primary);
  if (next === 'removeOther') return setFocus(state, { kind: 'removeOther' });
  return setFocus(state, firstFocus(question, answer));
}

function moveFocus(state: AskState, direction: Extract<AskAction, { type: 'move' }>['direction']): AskState {
  const index = state.activeQuestion;
  const count = state.questions.length;
  if (direction === 'left' || direction === 'right') {
    if (count === 1) return state;
    if (index === 'review') return direction === 'left' ? visit(state, count - 1) : state;
    if (direction === 'left') return index > 0 ? visit(state, index - 1) : state;
    return visit(state, index + 1 < count ? index + 1 : 'review');
  }
  const delta = direction === 'up' ? -1 : 1;
  const focus = state.focus;
  if (index === 'review') {
    const current = focus.kind === 'reviewQuestion' ? focus.index : count;
    const next = Math.min(count, Math.max(0, current + delta));
    return next === count ? setFocus(state, { kind: 'submit' }) : setFocus(state, { kind: 'reviewQuestion', index: next });
  }
  if (focus.kind !== 'option' && focus.kind !== 'other') return state;
  const options = state.questions[index]!.options!.length;
  const next = Math.min(options, Math.max(0, (focus.kind === 'option' ? focus.index : options) + delta));
  return next === options ? setFocus(state, { kind: 'other' }) : setFocus(state, { kind: 'option', index: next });
}

function beginEdit(state: AskState, target: AskEditTarget, text: string, returnFocus: AskFocus): AskState {
  return update(state, {
    editing: {
      ...createBuffer(text), target, returnFocus,
      // Text 和 Discuss 用 Enter 换行；行内 Other/备注接受多行粘贴。
      multiline: target.kind === 'text' || target.kind === 'discuss',
    },
    discussion: undefined,
    focus: { kind: 'editor' },
    error: undefined,
  }, true);
}

function replaceAnswer(state: AskState, index: number, answer: AskAnswer): readonly AskAnswer[] {
  if (state.answers[index] === answer) return state.answers;
  const answers = state.answers.slice();
  answers[index] = answer;
  return answers;
}

function withoutNote(notes: AskAnswer['notes'], index: number): AskAnswer['notes'] {
  return notes?.some(({ option }) => option === index) ? notes.filter(({ option }) => option !== index) : notes;
}

function withNotes(answer: AskAnswer, notes: AskAnswer['notes']): AskAnswer {
  const { notes: _previous, ...rest } = answer;
  return notes?.length ? { ...rest, notes } : rest;
}

function choose(state: AskState, index: number, option: number, toggle: boolean): readonly AskAnswer[] {
  const answer = state.answers[index]!;
  const selected = answer.selected.includes(option);
  if (selected && !toggle) return state.answers;
  if (state.questions[index]!.type === 'single') {
    return replaceAnswer(state, index, selected ? emptyAnswer : { selected: [option] });
  }
  const next = selected ? answer.selected.filter((item) => item !== option) : [...answer.selected, option].sort((a, b) => a - b);
  return replaceAnswer(state, index, withNotes({ ...answer, selected: next }, withoutNote(answer.notes, option)));
}

function changeSelection(state: AskState, answers: readonly AskAnswer[], focus: AskFocus): AskState {
  if (answers === state.answers) return setFocus(state, focus);
  if (!fitsAnswerBudget(state.questions, answers)) return errorAt(state, 'result_too_large', focus);
  return update(state, { answers, focus, error: undefined }, true);
}

function selectOption(state: AskState, index: number, option: number): AskState {
  const options = state.questions[index]!.options;
  if (!options || !Number.isInteger(option) || option < 0 || option > options.length) return state;
  if (option === options.length) {
    return beginEdit(state, { kind: 'other' }, state.answers[index]!.other ?? '', { kind: 'other' });
  }
  return changeSelection(state, choose(state, index, option, false), { kind: 'option', index: option });
}

function beginNote(state: AskState, index: number, option: number): AskState {
  const answer = state.answers[index]!;
  if (!answer.selected.includes(option)) return state;
  const text = answer.notes?.find((note) => note.option === option)?.text ?? '';
  return beginEdit(state, { kind: 'note', option }, text, state.focus);
}

function saveNote(answer: AskAnswer, option: number, text: string): AskAnswer {
  const previous = answer.notes?.find((note) => note.option === option)?.text ?? '';
  if (previous === text) return answer;
  const remaining = withoutNote(answer.notes, option);
  if (!text) return withNotes(answer, remaining);
  return withNotes(answer, [...(remaining ?? []), { option, text }].sort((a, b) => a.option - b.option));
}

function saveEditing(state: AskState, editing: AskEditor): AskState {
  const { target, text } = editing;
  const nonBlank = Boolean(text.trim());
  if (!nonBlank && target.kind !== 'note') return errorAt(state, 'empty_text');
  if (target.kind === 'discuss') {
    return update(state, {
      editing: undefined, error: undefined, focus: { kind: 'sendDiscuss' },
      discussion: { text, returnFocus: editing.returnFocus },
    }, true);
  }
  const index = state.activeQuestion as number;
  const previous = state.answers[index]!;
  let answer: AskAnswer;
  switch (target.kind) {
    case 'text': answer = previous.text === text ? previous : { selected: [], text }; break;
    case 'other':
      answer = previous.other === text ? previous
        : state.questions[index]!.type === 'single' ? { selected: [], other: text } : { ...previous, other: text };
      break;
    case 'note': answer = saveNote(previous, target.option, nonBlank ? text : ''); break;
  }
  const answers = replaceAnswer(state, index, answer);
  if (answers !== state.answers && !fitsAnswerBudget(state.questions, answers)) return errorAt(state, 'result_too_large');
  return update(state, { answers, editing: undefined, error: undefined, focus: confirmationFocus(state) }, true);
}

function editorChanged(state: AskState, editing: AskEditor): AskState {
  if (state.editing === editing) return state;
  const contentChanged = editing.text !== state.editing!.text;
  return update(state, { editing, error: contentChanged ? undefined : state.error }, contentChanged);
}

function insertEditing(state: AskState, editing: AskEditor, text: string): AskState {
  const limit = editing.target.kind === 'note' ? askLimits.note
    : editing.target.kind === 'discuss' ? askLimits.discuss : askLimits.answer;
  const inserted = insertText(editing, text, limit);
  return inserted.ok ? editorChanged(state, inserted.buffer) : errorAt(state, inserted.code);
}

function edit(state: AskState, editing: AskEditor, action: AskAction): AskState {
  const done = state.focus.kind === 'done';
  switch (action.type) {
    case 'cancel': return update(state, { editing: undefined, error: undefined, focus: editing.returnFocus }, true);
    case 'tab': return setFocus(state, { kind: done ? 'editor' : 'done' });
    case 'enter': return done || !editing.multiline ? saveEditing(state, editing) : insertEditing(state, editing, '\n');
    case 'saveEdit': return saveEditing(state, editing);
    case 'insert': return done ? state : insertEditing(state, editing, action.text);
    case 'delete': return done ? state : editorChanged(state, deleteText(editing, action.direction));
    case 'move': return done ? state : editorChanged(state, moveCursor(editing, action.direction));
    case 'home':
    case 'end': return done ? state : editorChanged(state, moveCursor(editing, action.type));
    default: return state;
  }
}

function answered(answer: AskAnswer): boolean {
  return answer.text !== undefined || answer.other !== undefined || answer.selected.length > 0;
}

function submit(state: AskState, answers = state.answers): Transition {
  const missing = answers.findIndex((answer) => !answered(answer));
  if (missing !== -1) {
    const focus = firstFocus(state.questions[missing]!);
    if (state.activeQuestion === missing) return { state: errorAt(state, 'required', focus) };
    const error: AskError = { code: 'required', question: missing, focus };
    if (state.activeQuestion === 'review') {
      return { state: visit(state, missing, { answers, focus, error, returnToReview: true }) };
    }
    return { state: visit(state, missing, { answers, focus, error }) };
  }
  const result = encodeSubmitted(state.questions, answers);
  if (!result) {
    if (state.activeQuestion !== 'review') return { state: errorAt(state, 'result_too_large') };
    // 正常候选在写入前已检查；最终复验失败时定位累计超限的首题。
    const question = Math.max(0, state.questions.findIndex((_, i) =>
      !fitsAnswerBudget(state.questions.slice(0, i + 1), answers.slice(0, i + 1))));
    return { state: errorAt(state, 'result_too_large', { kind: 'reviewQuestion', index: question }, question) };
  }
  const next = answers === state.answers ? state : update(state, { answers, error: undefined }, true);
  return { state: next, effect: { status: 'submitted', result } };
}

function confirmQuestion(state: AskState, index: number, answers = state.answers): Transition {
  if (!answered(answers[index]!)) {
    const focus = state.focus.kind === 'option' ? state.focus : firstFocus(state.questions[index]!);
    return { state: errorAt(state, 'required', focus) };
  }
  if (state.questions.length === 1) return submit(state, answers);
  if (answers !== state.answers && !fitsAnswerBudget(state.questions, answers)) {
    return { state: errorAt(state, 'result_too_large') };
  }
  if (state.returnToReview) {
    return { state: visit(state, 'review', { answers, focus: { kind: 'reviewQuestion', index } }) };
  }
  const next = index + 1;
  return { state: visit(state, next < state.questions.length ? next : 'review', { answers }) };
}

function activate(state: AskState): Transition {
  const focus = state.focus;
  const index = state.activeQuestion;
  if (index === 'review') {
    if (focus.kind === 'submit') return submit(state);
    if (focus.kind === 'reviewQuestion') {
      return { state: visit(state, focus.index, { returnToReview: true }) };
    }
    return { state };
  }
  switch (focus.kind) {
    case 'option': {
      const answers = state.questions[index]!.type === 'single' ? choose(state, index, focus.index, false) : state.answers;
      return confirmQuestion(state, index, answers);
    }
    case 'other': return { state: beginEdit(state, { kind: 'other' }, state.answers[index]!.other ?? '', focus) };
    case 'removeOther': {
      const { other: _removed, ...answer } = state.answers[index]!;
      return { state: changeSelection(state, replaceAnswer(state, index, answer), { kind: 'other' }) };
    }
    case 'text': return { state: beginEdit(state, { kind: 'text' }, state.answers[index]!.text ?? '', focus) };
    case 'next':
    case 'submit': return confirmQuestion(state, index);
    default: return { state };
  }
}

export function reduceAsk(state: AskState, action: AskAction): Transition {
  if (state.editing) return { state: edit(state, state.editing, action) };
  const discussion = state.discussion;
  if (discussion) {
    if (action.type === 'enter') return { state, effect: { status: 'discuss', text: discussion.text } };
    if (action.type === 'cancel') {
      return { state: update(state, { discussion: undefined, focus: discussion.returnFocus, error: undefined }, true) };
    }
    if (action.type === 'discuss') {
      return { state: beginEdit(state, { kind: 'discuss' }, discussion.text, discussion.returnFocus) };
    }
    return { state };
  }
  const index = state.activeQuestion;
  switch (action.type) {
    case 'cancel': return { state, effect: { status: 'cancelled' } };
    case 'enter': return activate(state);
    case 'move': return { state: moveFocus(state, action.direction) };
    case 'tab': return { state: tabFocus(state, action.reverse) };
    case 'discuss': return { state: beginEdit(state, { kind: 'discuss' }, '', state.focus) };
    case 'select': return { state: index === 'review' ? state : selectOption(state, index, action.index) };
    case 'toggle':
      if (index !== 'review') {
        if (state.focus.kind === 'option') {
          return { state: changeSelection(state, choose(state, index, state.focus.index, true), state.focus) };
        }
        if (state.focus.kind === 'other') return activate(state);
      }
      return { state };
    case 'note': {
      if (index === 'review' || state.focus.kind !== 'option') return { state };
      if (!state.answers[index]!.selected.includes(state.focus.index)) return { state };
      return { state: beginNote(state, index, state.focus.index) };
    }
    default: return { state };
  }
}
