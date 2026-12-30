import type { ExtensionToolContext, Theme } from '@earendil-works/pi-coding-agent';
import { AskView, fromPiTheme, type AskDisplayRow, type AskViewModel } from '@jackice/pi-ui';
import type { AskHost, AskInteraction } from './controller.ts';
import type { AskAction, AskFocus, AskState } from './state.ts';

// G0-06 的 40×12 实测保留六行给宿主及底部组件；问答占六行（四行边栏、两行正文）。
const MIN_TERMINAL_ROWS = 12;
const HOST_ROWS = 6;
const EMPTY_LINES: readonly string[] = [];
const CLOSED_COMPONENT = { render: () => EMPTY_LINES, invalidate() {} };

type CustomFactory = Parameters<ExtensionToolContext['ui']['custom']>[0];
type Terminal = Pick<Parameters<CustomFactory>[0]['terminal'], 'columns' | 'rows'>;
type Keybindings = Pick<Parameters<CustomFactory>[2], 'matches'>;

function contentRows(width: number, rows: number): number {
  return rows < MIN_TERMINAL_ROWS ? 0 : AskView.contentRows(width, rows - HOST_ROWS);
}

export function createAskHost(ctx: ExtensionToolContext, surface: object): AskHost & { readonly viewportTooSmall: boolean } {
  let viewportTooSmall = false;
  return {
    surface,
    get viewportTooSmall() { return viewportTooSmall; },
    async show(attach) {
      viewportTooSmall = false;
      let component: AskComponent | undefined;
      try {
        await ctx.ui.custom<void>((tui, theme, keys, done) => {
          let closing = false;
          const close = () => {
            if (closing) return;
            closing = true;
            try {
              component?.stop();
            } finally {
              done(undefined);
            }
          };
          const requestRender = () => tui.requestRender();
          const interaction = attach({ done: close, requestRender });
          const state = interaction?.read();
          if (!interaction || !state) {
            close();
            return CLOSED_COMPONENT;
          }
          try {
            const rows = contentRows(tui.terminal.columns, tui.terminal.rows);
            if (rows === 0) {
              viewportTooSmall = true;
              interaction.dispatch(CANCEL);
              return CLOSED_COMPONENT;
            }
            component = new AskComponent(interaction, tui.terminal, theme, keys, requestRender, state, rows);
            return component;
          } catch {
            interaction.fail();
            return CLOSED_COMPONENT;
          }
        });
      } finally {
        // custom 自行结束或拒绝时也释放视图；只有宿主的 dispose 才通知主动移除。
        component?.stop();
      }
    },
  };
}

type LiveView = {
  interaction: AskInteraction;
  terminal: Terminal;
  keys: Keybindings;
  requestRender(): void;
  view: AskView;
  model: AskViewModel;
  focusKey: string;
  renderedColumns?: number;
  renderedWidth?: number;
};

class AskComponent {
  // Focusable 是 Pi 公开的结构契约，组件仅接收 Pi 分配的焦点，不主动抢占焦点。
  focused = false;
  private live: LiveView | undefined;

  constructor(interaction: AskInteraction, terminal: Terminal, theme: Theme, keys: Keybindings,
    requestRender: () => void, state: AskState, viewportRows: number) {
    const focusKey = rowKey(state.focus);
    const model = viewModel(state, focusKey, viewportRows, 0);
    this.live = { interaction, terminal, keys, requestRender, model, focusKey,
      view: new AskView(fromPiTheme(theme), model) };
  }

  render(width: number): readonly string[] {
    const live = this.live;
    const state = live?.interaction.read();
    if (!live || !state) return EMPTY_LINES;
    try {
      const columns = live.terminal.columns;
      const actualWidth = Math.min(width, columns);
      live.renderedColumns = columns;
      live.renderedWidth = actualWidth;
      syncView(live, state, contentRows(actualWidth, live.terminal.rows));
      return live.view.render(actualWidth);
    } catch {
      live.interaction.fail();
      return EMPTY_LINES;
    }
  }

  handleInput(data: string): void {
    const live = this.live;
    const state = live?.interaction.read();
    if (!this.focused || !live || !state) return;
    try {
      const columns = live.terminal.columns;
      const width = columns === live.renderedColumns ? live.renderedWidth ?? columns : columns;
      const { interaction } = live;
      const rows = contentRows(width, live.terminal.rows);
      const input = decodeInput(data, rows > 0 && state.editing !== undefined);
      if (rows === 0) {
        if (input === CANCEL) interaction.dispatch(CANCEL);
        return;
      }
      if (input === IGNORE) return;
      if (typeof input === 'object') {
        if (input !== ENTER || state.editing || !this.scroll(live, state, width, rows, 0)) interaction.dispatch(input);
        return;
      }
      if (state.editing) {
        if (input !== undefined) interaction.dispatch({ type: 'insert', text: input });
        return;
      }
      switch (input) {
        case '[': case ']': this.scroll(live, state, width, rows, input === '[' ? -1 : 1); return;
        case ' ': if (!this.scroll(live, state, width, rows, 0)) interaction.dispatch(TOGGLE); return;
        case '?': interaction.dispatch(DISCUSS); return;
        case 'n': if (!this.scroll(live, state, width, rows, 0)) interaction.dispatch(NOTE); return;
        default:
          if (input?.length === 1 && input >= '1' && input <= '9') {
            interaction.dispatch({ type: 'select', index: input.charCodeAt(0) - 49 });
          } else if (!live.keys.matches(data, 'app.interrupt')) {
            if (live.keys.matches(data, 'tui.select.up')) interaction.dispatch(UP);
            else if (live.keys.matches(data, 'tui.select.down')) interaction.dispatch(DOWN);
            else if (live.keys.matches(data, 'tui.select.confirm')) {
              if (!this.scroll(live, state, width, rows, 0)) interaction.dispatch(ENTER);
            } else if (live.keys.matches(data, 'tui.select.cancel')) interaction.dispatch(CANCEL);
          }
      }
    } catch {
      live.interaction.fail();
    }
  }

  private scroll(live: LiveView, state: AskState, width: number, rows: number, direction: -1 | 0 | 1): boolean {
    syncView(live, state, rows);
    const viewport = live.view.getViewport(width);
    if (direction === 0 && viewport.focusVisible) return false;
    const offset = direction === 0 ? viewport.revealOffset
      : Math.max(0, Math.min(viewport.maxScrollOffset, viewport.scrollOffset + direction * viewport.viewportRows));
    if (offset !== viewport.scrollOffset) {
      live.model = { ...live.model, scrollOffset: offset };
      live.view.setProps(live.model, { manualScroll: true });
      live.requestRender();
    }
    return true;
  }

  invalidate(): void {
    const live = this.live;
    try {
      live?.view.invalidate();
    } catch {
      live?.interaction.fail();
    }
  }

  stop(): void {
    const live = this.live;
    this.live = undefined;
    this.focused = false;
    try {
      live?.view.dispose();
    } catch {
      // 视图释放异常不得阻断关闭确认或覆盖原始交互结果。
    }
  }

  dispose(): void {
    const interaction = this.live?.interaction;
    try {
      this.stop();
    } finally {
      interaction?.dispose();
    }
  }
}

const PASTE_START = '\x1b[200~';
const PASTE_END = '\x1b[201~';
const CANCEL = { type: 'cancel' } as const;
const ENTER = { type: 'enter' } as const;
const SAVE = { type: 'saveEdit' } as const;
const TAB = { type: 'tab' } as const;
const BACK_TAB = { type: 'tab', reverse: true } as const;
const TOGGLE = { type: 'toggle' } as const;
const DISCUSS = { type: 'discuss' } as const;
const NOTE = { type: 'note' } as const;
const UP = { type: 'move', direction: 'up' } as const;
const DOWN = { type: 'move', direction: 'down' } as const;
const RIGHT = { type: 'move', direction: 'right' } as const;
const LEFT = { type: 'move', direction: 'left' } as const;
const HOME = { type: 'home' } as const;
const END = { type: 'end' } as const;
const BACKSPACE = { type: 'delete', direction: 'backward' } as const;
const DELETE = { type: 'delete', direction: 'forward' } as const;
const IGNORE = Symbol('ignore input');

type Decoded = string | AskAction | typeof IGNORE | undefined;
const letters: Readonly<Record<string, AskAction>> = { A: UP, B: DOWN, C: RIGHT, D: LEFT, H: HOME, F: END };
const tilde = new Map<number, AskAction | typeof IGNORE>([[1, HOME], [3, DELETE], [4, END], [5, IGNORE], [6, IGNORE], [7, HOME], [8, END]]);
const codepoints = new Map<number, AskAction | typeof IGNORE>([
  [27, CANCEL], [9, TAB], [13, ENTER], [127, BACKSPACE], [8, BACKSPACE],
  [57414, ENTER], [57417, LEFT], [57418, RIGHT], [57419, UP], [57420, DOWN],
  [57421, IGNORE], [57422, IGNORE], [57423, HOME], [57424, END], [57426, DELETE],
]);

function decodeInput(data: string, allowPaste: boolean): Decoded {
  // Pi 将 bracketed paste 作为完整事件交给组件；内容不经任何快捷键解释。
  if (data.startsWith(PASTE_START)) {
    return allowPaste && data.endsWith(PASTE_END)
      ? { type: 'insert', text: data.slice(PASTE_START.length, -PASTE_END.length) } : IGNORE;
  }
  switch (data) {
    case '\x1b': return CANCEL;
    case '\r': return ENTER;
    case '\t': return TAB;
    case '\x1b[Z': return BACK_TAB;
    case '\b': case '\x7f': return BACKSPACE;
    case '\x1b[[5~': case '\x1b[[6~': return IGNORE;
  }
  if (!data.startsWith('\x1b')) return /^[^\x00-\x1f\x7f-\x9f]/u.test(data) ? data : undefined;

  const ss3 = /^\x1bO([A-DFHM])$/.exec(data);
  if (ss3) return ss3[1] === 'M' ? ENTER : letters[ss3[1]!];
  // CSI-u 可能带 Shift 键码、布局键码、锁定标志及按压/重复/松开事件。
  const csi = /^\x1b\[(\d*)(?::(\d*))?(?::\d*)?(?:;(\d+)(?::([123]))?)?(?:;([\d:]+))?([u~A-DFHZ])$/.exec(data);
  if (!csi) return undefined;
  const [, first, shifted, modifier, event, extra, final] = csi;
  if (event === '3') return IGNORE;
  const code = Number(first);
  const flags = Number(modifier ?? '1') - 1;
  if (flags < 0 || flags > 255) return IGNORE;
  const mods = flags & ~(64 | 128);
  switch (final) {
    case 'Z': return mods === 0 || mods === 1 ? BACK_TAB : undefined;
    case '~':
      if (code !== 27) return code === 5 || code === 6 || mods === 0 ? tilde.get(code) : undefined;
      // xterm modifyOtherKeys 的 Ctrl+Enter。
      return extra === '13' && mods === 4 ? SAVE : undefined;
    case 'u': {
      if (code === 13 || code === 57414) {
        if (event === '2') return IGNORE;
        if (mods === 4) return SAVE;
        if (mods === 0 || mods === 1) return ENTER;
      }
      if (code === 9 && mods === 1) return BACK_TAB;
      if (code === 57421 || code === 57422) return IGNORE;
      if (mods & ~1) return undefined;
      const control = codepoints.get(code);
      if (control) return mods === 0 ? control : undefined;
      // 私用区是 Kitty 功能键，不作为文本。普通输入优先使用终端明确给出的文本。
      if (code >= 57344 && code <= 63743) {
        return mods === 0 && code >= 57399 && code <= 57408 ? String(code - 57399) : undefined;
      }
      if (extra === undefined) return printable(Number((mods === 1 && shifted) || code));
      let text = '';
      for (const value of extra.split(':')) {
        const char = printable(Number(value));
        if (char === undefined) return IGNORE;
        text += char;
      }
      return text;
    }
    default: return mods === 0 && (code === 0 || code === 1) ? letters[final!] : undefined;
  }
}

function printable(code: number): string | undefined {
  return code >= 32 && code <= 0x10ffff && !(code >= 127 && code <= 159) && !(code >= 0xd800 && code <= 0xdfff)
    ? String.fromCodePoint(code) : undefined;
}

function rowKey(focus: AskFocus): string {
  return 'index' in focus ? `${focus.kind}:${focus.index}` : focus.kind;
}

function syncView(live: LiveView, state: AskState, rows: number): void {
  const previous = live.model;
  if (previous.revision === state.revision) {
    if (previous.viewportRows === rows) return;
    live.model = { ...previous, viewportRows: rows };
  } else {
    const key = rowKey(state.focus);
    live.model = viewModel(state, key, rows, previous.scrollOffset, previous, live.focusKey);
    live.focusKey = key;
  }
  live.view.setProps(live.model);
}

const errors = {
  required: 'Answer this question first.',
  empty_text: 'Enter a non-blank answer.',
  unsafe_text: 'Text contains unsupported characters.',
  field_too_large: 'Text is too long.',
  result_too_large: 'Answers are too long; shorten them.',
};

function viewModel(state: AskState, focusKey: string, viewportRows: number, scrollOffset: number,
  previous?: AskViewModel, previousFocus?: string): AskViewModel {
  const editing = state.editing;
  const active = state.discussion || editing?.target.kind === 'discuss' ? 'discuss' : state.activeQuestion;
  const reuse = previous?.active === active && previous.contentRevision === state.contentRevision;
  const rows = reuse ? focusKey === previousFocus ? previous.rows : previous.rows.map(row =>
    row.key === focusKey || row.focused ? { ...row, focused: row.key === focusKey } : row)
    : displayRows(state, focusKey);
  return {
    title: 'Ask', revision: state.revision, contentRevision: state.contentRevision, active, rows, viewportRows, scrollOffset,
    tabs: reuse ? previous.tabs : state.questions.map((question, i) => {
      const answer = state.answers[i]!;
      return { label: question.header?.trim() || `Q${i + 1}`, answered: answer.selected.length > 0
        || answer.other !== undefined || answer.text !== undefined };
    }),
    help: helpText(state),
    ...(state.error && { error: errors[state.error.code] }),
    ...(editing && { cursor: { rowKey: 'editor', graphemeOffset: editing.cursor } }),
  };
}

function displayRows(state: AskState, focusKey: string): AskDisplayRow[] {
  const rows: AskDisplayRow[] = [];
  const add = (key: string, kind: AskDisplayRow['kind'], text: string, description?: string) => {
    rows.push({ key, kind, text, focused: key === focusKey, ...(description !== undefined && { description }) });
  };
  const index = state.activeQuestion;
  const question = index === 'review' ? undefined : state.questions[index];
  const editing = state.editing;
  if (editing || state.discussion) {
    add('prompt', 'heading', question?.question ?? 'Review');
    if (editing) {
      const target = editing.target;
      const purpose = target.kind === 'note' ? `Note · ${question?.options?.[target.option]?.label}`
        : target.kind === 'other' ? 'Other (custom)' : target.kind === 'discuss' ? 'Discuss' : 'Answer';
      add('purpose', 'note', purpose);
      add('editor', 'text', editing.text);
      add('done', 'action', 'Done');
    } else {
      add('discussion', 'text', state.discussion!.text);
      add('sendDiscuss', 'action', 'Send Discuss');
    }
    return rows;
  }
  if (index === 'review') {
    state.questions.forEach((item, i) => {
      const answer = state.answers[i]!;
      add(`reviewQuestion:${i}`, 'heading', `${i + 1}. ${item.question}`);
      for (const option of answer.selected) {
        const label = item.options![option]!.label;
        add(`review:${i}:option:${option}`, 'text', `✓ ${label}`);
        const note = answer.notes?.find(entry => entry.option === option);
        if (note) add(`review:${i}:note:${option}`, 'note', `Note · ${label}: ${note.text}`);
      }
      if (answer.other !== undefined) add(`review:${i}:other`, 'text', `Other: ${answer.other}`);
      if (answer.text !== undefined) add(`review:${i}:text`, 'text', answer.text);
      if (!answer.selected.length && answer.other === undefined && answer.text === undefined) {
        add(`review:${i}:unanswered`, 'note', '(unanswered)');
      }
    });
    add('submit', 'action', 'Submit answers');
    return rows;
  }
  const item = state.questions[index]!;
  const answer = state.answers[index]!;
  add('prompt', 'heading', item.question);
  if (item.type === 'text') {
    add('text', 'action', answer.text === undefined ? 'Enter answer' : 'Edit answer', answer.text);
  } else {
    const choiceMode = item.type;
    const options = item.options!;
    options.forEach((option, i) => {
      const key = `option:${i}`;
      rows.push({ key, kind: 'choice', choiceMode, text: `${i + 1}. ${option.label}`, focused: key === focusKey,
        ...(option.description !== undefined && { description: option.description }), selected: answer.selected.includes(i),
        recommended: item.recommended?.includes(i) ?? false, hasNote: answer.notes?.some(note => note.option === i) ?? false });
      const note = answer.notes?.find(entry => entry.option === i);
      if (note) add(`optionNote:${i}`, 'note', `Note: ${note.text}`);
    });
    rows.push({ key: 'other', kind: 'choice', choiceMode, text: `${options.length + 1}. Other (custom)`, focused: focusKey === 'other',
      selected: answer.other !== undefined, ...(answer.other !== undefined && { description: answer.other }) });
    if (answer.other !== undefined) add('removeOther', 'action', 'Remove Other');
  }
  if (state.questions.length === 1) add('submit', 'action', 'Submit');
  else add('next', 'action', primaryLabel(state));
  return rows;
}

function primaryLabel(state: AskState): string {
  if (state.questions.length === 1) return 'Submit';
  return state.returnToReview || state.activeQuestion === state.questions.length - 1 ? 'Review' : 'Next';
}

function helpText(state: AskState): string {
  const focus = state.focus;
  if (state.editing) {
    if (focus.kind === 'done') return 'Enter save · Esc discard · Tab edit';
    if (state.editing.multiline) return 'Ctrl+Enter save · Esc discard · Tab Done · Enter newline';
    if (state.editing.target.kind === 'note') return 'Enter save · Esc discard · Tab Done · Clear to delete';
    return 'Enter save · Esc discard · Tab Done';
  }
  if (state.discussion) return 'Enter send · Esc back · ? edit';
  const questionNav = state.questions.length > 1 ? ['←→ question'] : [];
  const page = ['[ ] page'];
  if (state.activeQuestion === 'review') {
    return (focus.kind === 'submit'
      ? ['Enter submit', 'Esc cancel', 'Tab question', '↑ return', '← back', '? discuss', ...page]
      : ['Enter edit', 'Esc cancel', 'Tab submit', '↑↓ move', '← back', '? discuss', ...page]).join(' · ');
  }
  const index = state.activeQuestion;
  const question = state.questions[index]!;
  const answer = state.answers[index]!;
  const action = primaryLabel(state).toLowerCase();
  if (focus.kind === 'option') {
    const options = question.options!;
    const selected = answer.selected.includes(focus.index);
    const noted = answer.notes?.some((note) => note.option === focus.index) ?? false;
    const noteHint = selected ? [noted ? 'n edit note' : 'n add note'] : [];
    const numeric = [`1–${options.length + 1} select`];
    return (question.type === 'multi'
      ? ['Enter ' + action, 'Esc cancel', 'Space toggle', '↑↓ move', ...questionNav,
        'Tab action', ...noteHint, ...numeric, '? discuss', ...page]
      : ['Enter ' + action, 'Esc cancel', '↑↓ select', ...questionNav,
        'Tab action', ...numeric, 'Space toggle', ...noteHint, '? discuss', ...page]).join(' · ');
  }
  if (focus.kind === 'other') {
    return ['Enter edit', 'Esc cancel', 'Tab action', ...questionNav, '↑↓ move', 'Space edit', '? discuss', ...page].join(' · ');
  }
  if (focus.kind === 'text') {
    return ['Enter edit', 'Esc cancel', 'Tab action', ...questionNav, '? discuss', ...page].join(' · ');
  }
  if (focus.kind === 'removeOther') {
    return ['Enter remove', 'Esc cancel', 'Tab answer', 'Shift+Tab action', ...questionNav, '? discuss'].join(' · ');
  }
  const remove = answer.other !== undefined ? ['Tab remove'] : [];
  return ['Enter ' + action, 'Esc cancel', 'Shift+Tab answer', ...questionNav, ...remove, '? discuss', ...page].join(' · ');
}
