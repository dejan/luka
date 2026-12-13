import { autocompletion, closeBrackets, closeBracketsKeymap, type Completion, type CompletionContext, type CompletionResult, completionKeymap } from '@codemirror/autocomplete';
import { defaultKeymap, history, historyKeymap, indentWithTab } from '@codemirror/commands';
import { cpp } from '@codemirror/lang-cpp';
import { bracketMatching, HighlightStyle, indentOnInput, indentUnit, syntaxHighlighting } from '@codemirror/language';
import { type Diagnostic as CmDiagnostic, lintGutter, setDiagnostics } from '@codemirror/lint';
import { highlightSelectionMatches, searchKeymap } from '@codemirror/search';
import { EditorState } from '@codemirror/state';
import { drawSelection, EditorView, highlightActiveLine, highlightActiveLineGutter, keymap, lineNumbers } from '@codemirror/view';
import { tags as t } from '@lezer/highlight';
import { useEffect, useRef } from 'react';
import { ARDUINO_GLOBALS, ARDUINO_MEMBERS, type ApiEntry } from '@/lib/arduino-api';
import type { Diagnostic } from '@/lib/cpp';

const toCompletion = (e: ApiEntry): Completion => ({ label: e.label, detail: e.detail, info: e.info, type: e.type });
const GLOBALS = ARDUINO_GLOBALS.map(toCompletion);
const MEMBERS = Object.fromEntries(Object.entries(ARDUINO_MEMBERS).map(([k, v]) => [k, v.map(toCompletion)]));

/** The type of a name, from how the sketch declares it: `Servo arm;` makes arm a Servo. */
function typeOf(name: string, doc: string): string | null {
  if (name in MEMBERS) return name;
  for (const type of Object.keys(MEMBERS)) {
    if (new RegExp(`\\b${type}\\s+(?:\\w+\\s*,\\s*)*${name}\\b`).test(doc)) return type;
  }
  return null;
}

/** Arduino's functions and constants, the names the sketch itself uses, and what goes after a dot. */
function complete(context: CompletionContext): CompletionResult | null {
  const member = context.matchBefore(/\b\w+\.\w*$/);
  if (member) {
    const dot = member.text.indexOf('.');
    const type = typeOf(member.text.slice(0, dot), context.state.doc.toString());
    if (!type) return null;
    return { from: member.from + dot + 1, options: MEMBERS[type], validFor: /^\w*$/ };
  }
  const word = context.matchBefore(/[A-Za-z_]\w*$/);
  if (!word || (word.from === word.to && !context.explicit)) return null;
  // Names the sketch declares or uses: its own variables and functions.
  const known = new Set(GLOBALS.map((g) => g.label));
  const own: Completion[] = [];
  for (const m of context.state.doc.toString().matchAll(/[A-Za-z_]\w{2,}/g)) {
    if (known.has(m[0]) || (m.index === word.from && m[0] === word.text)) continue;
    known.add(m[0]);
    own.push({ label: m[0], type: 'variable', boost: -1 });
  }
  return { from: word.from, options: [...GLOBALS, ...own], validFor: /^\w*$/ };
}

/** Colours from the app's own (see index.css), so light and dark both follow the theme. */
const highlight = HighlightStyle.define([
  { tag: [t.keyword, t.typeName, t.modifier, t.controlKeyword, t.definitionKeyword], color: 'var(--foreground)', fontWeight: '500' },
  { tag: [t.function(t.variableName), t.function(t.propertyName), t.standard(t.name), t.macroName], color: 'var(--code-name)' },
  { tag: [t.number, t.string, t.bool, t.character, t.atom], color: 'var(--code-value)' },
  { tag: [t.comment, t.lineComment, t.blockComment, t.processingInstruction, t.meta], color: 'var(--muted-foreground)' },
]);

const theme = EditorView.theme({
  '&': { height: '100%', color: 'color-mix(in srgb, var(--foreground) 90%, transparent)', backgroundColor: 'var(--background)', fontSize: '13px' },
  '&.cm-focused': { outline: 'none' },
  '.cm-scroller': { fontFamily: 'var(--font-mono)', lineHeight: '1.6' },
  '.cm-content': { padding: '10px 0 40vh', caretColor: 'var(--foreground)' },
  '.cm-cursor': { borderLeftColor: 'var(--foreground)' },
  '.cm-gutters': { backgroundColor: 'var(--background)', color: 'color-mix(in srgb, var(--muted-foreground) 70%, transparent)', border: 'none' },
  '.cm-lineNumbers .cm-gutterElement': { padding: '0 10px 0 14px', minWidth: '2.5em' },
  '.cm-activeLine': { backgroundColor: 'color-mix(in srgb, var(--foreground) 4%, transparent)' },
  '.cm-activeLineGutter': { backgroundColor: 'transparent', color: 'var(--foreground)' },
  '&.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground, .cm-selectionBackground': {
    backgroundColor: 'color-mix(in srgb, var(--code-name) 22%, transparent)',
  },
  '.cm-selectionMatch': { backgroundColor: 'color-mix(in srgb, var(--code-name) 12%, transparent)' },
  '.cm-matchingBracket, &.cm-focused .cm-matchingBracket': { backgroundColor: 'color-mix(in srgb, var(--foreground) 12%, transparent)', outline: 'none' },
  '.cm-tooltip': {
    backgroundColor: 'var(--popover)',
    color: 'var(--popover-foreground)',
    border: '1px solid var(--border)',
    borderRadius: '8px',
    boxShadow: '0 6px 24px rgb(0 0 0 / 0.12)',
    overflow: 'hidden',
  },
  '.cm-tooltip.cm-tooltip-autocomplete > ul': { fontFamily: 'var(--font-mono)', fontSize: '12px', maxHeight: '16em' },
  '.cm-tooltip.cm-tooltip-autocomplete > ul > li': { padding: '3px 8px' },
  '.cm-tooltip-autocomplete ul li[aria-selected]': { backgroundColor: 'var(--muted)', color: 'var(--foreground)' },
  '.cm-completionDetail': { color: 'var(--muted-foreground)', fontStyle: 'normal', marginLeft: '2px' },
  '.cm-completionInfo': { fontFamily: 'var(--font-sans)', fontSize: '12px', padding: '6px 10px', maxWidth: '22em' },
  '.cm-completionIcon': { display: 'none' },
  '.cm-diagnostic': { fontFamily: 'var(--font-sans)', fontSize: '12px', padding: '5px 10px', borderLeft: 'none' },
  '.cm-diagnostic-error': { borderLeft: '3px solid var(--destructive)' },
  '.cm-diagnostic-warning': { borderLeft: '3px solid var(--code-value)' },
  '.cm-lintRange-error': { backgroundImage: 'none', textDecoration: 'underline wavy var(--destructive)', textDecorationSkipInk: 'none', textUnderlineOffset: '3px' },
  '.cm-lintRange-warning': { backgroundImage: 'none', textDecoration: 'underline wavy var(--code-value)', textDecorationSkipInk: 'none', textUnderlineOffset: '3px' },
  '.cm-gutter-lint': { width: '10px' },
  '.cm-lint-marker': { width: '7px', height: '7px', marginTop: '7px', borderRadius: '50%' },
  '.cm-lint-marker-error': { content: 'none', backgroundColor: 'var(--destructive)' },
  '.cm-lint-marker-warning': { content: 'none', backgroundColor: 'var(--code-value)' },
  '.cm-panels': { backgroundColor: 'var(--background)', color: 'var(--foreground)', borderColor: 'var(--border)' },
  '.cm-textfield, .cm-button': { backgroundColor: 'var(--background)', backgroundImage: 'none', border: '1px solid var(--input)', borderRadius: '6px', color: 'var(--foreground)' },
});

/** The compiler's line and column, as a stretch of the text to underline: the word there. */
function toRange(d: Diagnostic, state: EditorState): CmDiagnostic | null {
  if (d.line < 1 || d.line > state.doc.lines) return null;
  const line = state.doc.line(d.line);
  const from = Math.min(line.to, line.from + Math.max(0, d.column - 1));
  const rest = state.doc.sliceString(from, line.to);
  const word = /^[A-Za-z_]\w*|^\S+/.exec(rest)?.[0].length ?? 0;
  // Nothing at that place (a missing `;` at the end of a line): underline the line's text instead.
  const to = word ? from + word : line.to;
  const start = word ? from : line.from + (line.text.length - line.text.trimStart().length);
  return { from: Math.min(start, to), to, severity: d.severity, message: d.message };
}

type Props = {
  /** The sketch. Changing it from outside (another project opens, an agent writes code) replaces the text. */
  value: string;
  onChange: (code: string) => void;
  /** The compiler's errors and warnings for this text: underlined, with the message on hover. */
  diagnostics: Diagnostic[];
};

/** The editor for a C++ project: Arduino C++ with colours, completions and compile errors in place. */
export function CppEditor({ value, onChange, diagnostics }: Props) {
  const host = useRef<HTMLDivElement>(null);
  const view = useRef<EditorView | null>(null);
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;

  useEffect(() => {
    const v = new EditorView({
      parent: host.current!,
      state: EditorState.create({
        doc: value,
        extensions: [
          lineNumbers(),
          lintGutter(),
          highlightActiveLine(),
          highlightActiveLineGutter(),
          history(),
          drawSelection(),
          indentOnInput(),
          indentUnit.of('  '),
          EditorState.tabSize.of(2),
          bracketMatching(),
          closeBrackets(),
          highlightSelectionMatches(),
          autocompletion({ override: [complete], icons: false }),
          cpp(),
          syntaxHighlighting(highlight),
          theme,
          keymap.of([...closeBracketsKeymap, ...defaultKeymap, ...historyKeymap, ...searchKeymap, ...completionKeymap, indentWithTab]),
          EditorView.updateListener.of((u) => {
            if (u.docChanged) onChangeRef.current(u.state.doc.toString());
          }),
          EditorView.contentAttributes.of({ 'aria-label': 'C++ code', spellcheck: 'false', autocapitalize: 'off' }),
        ],
      }),
    });
    view.current = v;
    return () => {
      v.destroy();
      view.current = null;
    };
    // Made once; later values come in through the effect below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const v = view.current;
    if (!v || v.state.doc.toString() === value) return;
    v.dispatch({ changes: { from: 0, to: v.state.doc.length, insert: value } });
  }, [value]);

  useEffect(() => {
    const v = view.current;
    if (!v) return;
    const ranges = diagnostics.map((d) => toRange(d, v.state)).filter((d): d is CmDiagnostic => !!d);
    v.dispatch(setDiagnostics(v.state, ranges));
  }, [diagnostics, value]);

  return <div ref={host} className="cpp-editor h-full select-text overflow-hidden" />;
}
