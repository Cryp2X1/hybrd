// HYBRD Staff › Code: the code editor (CodeMirror 6). Loaded only after the Code lock is opened.
import { useEffect, useRef } from 'react';
import { EditorState, Compartment, type Extension } from '@codemirror/state';
import { EditorView, keymap, lineNumbers, highlightActiveLine, highlightActiveLineGutter, drawSelection, highlightSpecialChars, rectangularSelection } from '@codemirror/view';
import { defaultKeymap, history, historyKeymap, indentWithTab } from '@codemirror/commands';
import { search, searchKeymap, highlightSelectionMatches, openSearchPanel } from '@codemirror/search';
import { HighlightStyle, syntaxHighlighting, bracketMatching, indentOnInput, foldGutter, foldKeymap } from '@codemirror/language';
import { tags as t } from '@lezer/highlight';
import { javascript } from '@codemirror/lang-javascript';
import { css } from '@codemirror/lang-css';
import { html } from '@codemirror/lang-html';
import { json } from '@codemirror/lang-json';
import { markdown } from '@codemirror/lang-markdown';
import { sql, PostgreSQL } from '@codemirror/lang-sql';
import { langOf } from './codeCore';

const theme = EditorView.theme({
  '&': { height: '100%', fontSize: '13px', backgroundColor: 'var(--inset)', color: 'var(--fg)' },
  '.cm-scroller': { fontFamily: 'var(--mono)', lineHeight: '1.6', overscrollBehavior: 'contain' },
  '.cm-content': { caretColor: 'var(--y)', padding: '10px 0' },
  '.cm-gutters': { backgroundColor: 'var(--bg2)', color: 'var(--mut2)', border: 'none', borderRight: '1px solid var(--line)' },
  '.cm-lineNumbers .cm-gutterElement': { padding: '0 10px 0 12px', minWidth: '44px' },
  '.cm-activeLine': { backgroundColor: 'rgba(var(--ovrgb), .045)' },
  '.cm-activeLineGutter': { backgroundColor: 'rgba(var(--ovrgb), .07)', color: 'var(--fg)' },
  '&.cm-focused': { outline: 'none' },
  '.cm-cursor, .cm-dropCursor': { borderLeftColor: 'var(--y)', borderLeftWidth: '2px' },
  '&.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground, .cm-selectionBackground, .cm-content ::selection': { backgroundColor: 'rgba(var(--yrgb), .24) !important' },
  '.cm-selectionMatch': { backgroundColor: 'rgba(var(--yrgb), .12)' },
  '.cm-searchMatch': { backgroundColor: 'rgba(var(--yrgb), .22)', outline: '1px solid rgba(var(--yrgb), .55)', borderRadius: '2px' },
  '.cm-searchMatch.cm-searchMatch-selected': { backgroundColor: 'rgba(var(--yrgb), .45)' },
  '.cm-matchingBracket': { backgroundColor: 'rgba(var(--yrgb), .18)', outline: '1px solid rgba(var(--yrgb), .4)' },
  '.cm-foldGutter .cm-gutterElement': { padding: '0 4px', cursor: 'pointer' },
  '.cm-panels': { backgroundColor: 'var(--card)', color: 'var(--fg)' },
  '.cm-panels.cm-panels-top': { borderBottom: '1px solid var(--line)' },
  '.cm-panels.cm-panels-bottom': { borderTop: '1px solid var(--line)' },
  '.cm-panel.cm-search': { padding: '8px 10px', fontFamily: 'var(--body)', fontSize: '13px' },
  '.cm-panel.cm-search input, .cm-panel.cm-search button': { fontFamily: 'var(--body)', fontSize: '13px' },
  '.cm-textfield': { backgroundColor: 'var(--inset)', border: '1px solid var(--line2)', borderRadius: '8px', padding: '4px 8px', color: 'var(--fg)' },
  '.cm-button': { backgroundImage: 'none', backgroundColor: 'var(--card2)', border: '1px solid var(--line2)', borderRadius: '8px', padding: '4px 10px', color: 'var(--fg)' },
  '.cm-panel.cm-search label': { color: 'var(--mut)' },
  '.cm-panel button[name=close]': { color: 'var(--mut)', fontSize: '18px' },
  '.cm-tooltip': { backgroundColor: 'var(--card)', border: '1px solid var(--line2)', color: 'var(--fg)' },
});
const highlight = HighlightStyle.define([
  { tag: [t.keyword, t.controlKeyword, t.moduleKeyword, t.operatorKeyword, t.definitionKeyword, t.modifier], color: 'var(--code-kw)' },
  { tag: [t.string, t.special(t.string), t.regexp, t.inserted], color: 'var(--code-str)' },
  { tag: [t.number, t.bool, t.null, t.atom, t.unit], color: 'var(--code-num)' },
  { tag: [t.comment, t.lineComment, t.blockComment, t.docComment], color: 'var(--code-com)', fontStyle: 'italic' },
  { tag: [t.function(t.variableName), t.function(t.propertyName), t.macroName], color: 'var(--code-fn)' },
  { tag: [t.typeName, t.className, t.namespace, t.standard(t.tagName)], color: 'var(--code-type)' },
  { tag: [t.tagName, t.deleted, t.invalid], color: 'var(--code-tag)' },
  { tag: [t.attributeName, t.propertyName, t.labelName], color: 'var(--code-prop)' },
  { tag: [t.heading, t.strong], color: 'var(--code-kw)', fontWeight: '700' },
  { tag: [t.link, t.url], color: 'var(--code-fn)', textDecoration: 'underline' },
  { tag: [t.emphasis], fontStyle: 'italic' },
  { tag: [t.operator, t.punctuation, t.bracket, t.separator], color: 'var(--code-punc)' },
  { tag: [t.meta, t.processingInstruction], color: 'var(--code-com)' },
]);
function language(path: string): Extension {
  switch (langOf(path)) {
    case 'ts': return javascript({ typescript: true });
    case 'tsx': return javascript({ typescript: true, jsx: true });
    case 'js': return javascript();
    case 'jsx': return javascript({ jsx: true });
    case 'css': return css();
    case 'html': return html();
    case 'json': return json();
    case 'md': return markdown();
    case 'sql': return sql({ dialect: PostgreSQL });
    default: return [];
  }
}

export interface CodeEditorProps {
  path: string; value: string; readOnly: boolean; wrap: boolean;
  onChange?: (v: string) => void;
  /** 1-based line to reveal (search hits). */
  line?: number | null;
  /** Open the find panel (Cmd/Ctrl+F also works). */
  findSignal?: number;
}
export default function CodeEditor({ path, value, readOnly, wrap, onChange, line, findSignal }: CodeEditorProps) {
  const host = useRef<HTMLDivElement>(null);
  const view = useRef<EditorView | null>(null);
  const onChangeRef = useRef(onChange); onChangeRef.current = onChange;
  const ro = useRef(new Compartment()), wr = useRef(new Compartment());
  useEffect(() => {
    const state = EditorState.create({
      doc: value,
      extensions: [
        lineNumbers(), foldGutter(), highlightActiveLineGutter(), highlightSpecialChars(), history(), drawSelection(), rectangularSelection(),
        indentOnInput(), bracketMatching(), highlightActiveLine(), highlightSelectionMatches(), search({ top: true }),
        keymap.of([...defaultKeymap, ...historyKeymap, ...searchKeymap, ...foldKeymap, indentWithTab]),
        language(path), syntaxHighlighting(highlight), theme, EditorState.tabSize.of(2),
        ro.current.of([EditorState.readOnly.of(readOnly), EditorView.editable.of(!readOnly)]),
        wr.current.of(wrap ? EditorView.lineWrapping : []),
        EditorView.contentAttributes.of({ 'aria-label': 'Code of ' + path, spellcheck: 'false', autocorrect: 'off', autocapitalize: 'off' }),
        EditorView.updateListener.of((u) => { if (u.docChanged) onChangeRef.current?.(u.state.doc.toString()); }),
      ],
    });
    const v = new EditorView({ state, parent: host.current! });
    view.current = v;
    return () => { v.destroy(); view.current = null; };
    // A new file (or switching draft/live) remounts via key; value edits come from the editor itself.
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { view.current?.dispatch({ effects: ro.current.reconfigure([EditorState.readOnly.of(readOnly), EditorView.editable.of(!readOnly)]) }); if (!readOnly) view.current?.focus(); }, [readOnly]);
  useEffect(() => { view.current?.dispatch({ effects: wr.current.reconfigure(wrap ? EditorView.lineWrapping : []) }); }, [wrap]);
  useEffect(() => {
    const v = view.current; if (!v || !line) return;
    const l = v.state.doc.line(Math.min(Math.max(1, line), v.state.doc.lines));
    v.dispatch({ selection: { anchor: l.from, head: l.to }, effects: EditorView.scrollIntoView(l.from, { y: 'center' }) });
  }, [line]);
  useEffect(() => { if (findSignal && view.current) openSearchPanel(view.current); }, [findSignal]);
  return <div className="code-cm" ref={host} data-testid="code-editor" />;
}
