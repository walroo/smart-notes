// @ts-check

import { highlightMarkdown } from './markdown.js';

/** @typedef {{folder: string, notes: string[]}} WorkspaceInfo */
/** @typedef {{list_notes: WorkspaceInfo, open_folder: WorkspaceInfo | null, read_note: string, save_note: string, delete_note: void, calculate: string | null}} Commands */
/** @typedef {{preventDefault(): void}} CloseEvent */
/** @typedef {{onCloseRequested(handler: (event: CloseEvent) => Promise<void>): Promise<() => void>, destroy(): Promise<void>}} DesktopWindow */
/** @typedef {{core: {invoke: <K extends keyof Commands>(command: K, arguments_?: Record<string, unknown>) => Promise<Commands[K]>}, window: {getCurrentWindow(): DesktopWindow}}} Tauri */
/** @typedef {{expression: string, answer: string | null}} Calculation */

const { core, window: desktop } = /** @type {Window & {__TAURI__: Tauri}} */ (/** @type {unknown} */ (window)).__TAURI__;
const editor = /** @type {HTMLTextAreaElement} */ (document.querySelector('#editor'));
const markdownLayer = /** @type {HTMLElement} */ (document.querySelector('#markdown-layer'));
const newButton = /** @type {HTMLButtonElement} */ (document.querySelector('#new-note'));
const folderButton = /** @type {HTMLButtonElement} */ (document.querySelector('#open-folder'));
const deleteButton = /** @type {HTMLButtonElement} */ (document.querySelector('#delete-note'));
const sidebar = /** @type {HTMLUListElement} */ (document.querySelector('#notes-list'));
const item = /** @type {HTMLTemplateElement} */ (document.querySelector('#note-item'));
const emptyList = /** @type {HTMLElement} */ (document.querySelector('#empty-list'));
const folderLabel = /** @type {HTMLElement} */ (document.querySelector('#workspace-label'));
const fileLabel = /** @type {HTMLElement} */ (document.querySelector('#file-name'));
const saveStatus = /** @type {HTMLElement} */ (document.querySelector('#save-status'));
const saveLabel = /** @type {HTMLElement} */ (document.querySelector('#save-label'));
const message = /** @type {HTMLElement} */ (document.querySelector('#message'));
const suggestion = /** @type {HTMLButtonElement} */ (document.querySelector('#suggestion'));
const result = /** @type {HTMLElement} */ (document.querySelector('#result'));
const suggestionStatus = /** @type {HTMLElement} */ (document.querySelector('#suggestion-status'));
const mirror = /** @type {HTMLElement} */ (document.querySelector('#caret-mirror'));
const beforeCaret = /** @type {HTMLElement} */ (document.querySelector('#before-caret'));
const atCaret = /** @type {HTMLElement} */ (document.querySelector('#at-caret'));

/** @type {string[]} */
let notes = [];
/** @type {string | null} */
let name = null;
let diskText = '';
let savedText = '';
let busy = true;
let closing = false;
let saveTimer = 0;
/** @type {Promise<boolean> | null} */
let saving = null;
/** @type {Calculation | null} */
let calculation = null;

/** @param {'saved' | 'pending' | 'error'} state @param {string} label */
function status(state, label) {
  saveStatus.dataset.state = state;
  if (saveLabel.textContent !== label) saveLabel.textContent = label;
}

/** @param {unknown} error */
function showMessage(error) {
  const text = error instanceof Error ? error.message : String(error ?? '');
  message.textContent = text;
  message.hidden = !text;
}

/** @param {boolean} value */
function setBusy(value) {
  busy = value;
  newButton.disabled = value;
  folderButton.disabled = value;
  deleteButton.disabled = value || name === null;
  editor.readOnly = value;
  if (value) updateCalculation();
}

function renderNotes() {
  sidebar.replaceChildren();
  emptyList.hidden = notes.length > 0;
  for (const noteName of notes) {
    const row = /** @type {DocumentFragment} */ (item.content.cloneNode(true));
    const button = /** @type {HTMLButtonElement} */ (row.querySelector('button'));
    const label = /** @type {HTMLSpanElement} */ (button.querySelector('span'));
    button.title = noteName;
    button.setAttribute('aria-current', String(noteName === name));
    label.textContent = noteName.replace(/\.(md|markdown)$/iu, '');
    button.addEventListener('click', () => void selectNote(noteName));
    sidebar.append(row);
  }
}

/** @param {WorkspaceInfo} workspace */
function applyWorkspace(workspace) {
  notes = workspace.notes;
  folderLabel.textContent = workspace.folder.split(/[/\\]/u).filter(Boolean).at(-1) ?? workspace.folder;
  folderLabel.title = workspace.folder;
}

/** @param {string | null} noteName @param {string} content */
function showNote(noteName, content) {
  name = noteName;
  diskText = content;
  savedText = content.replace(/^\uFEFF/u, '').replace(/\r\n?/gu, '\n');
  editor.value = savedText;
  renderMarkdown();
  editor.setSelectionRange(0, 0);
  fileLabel.textContent = name ?? 'New note';
  status(name ? 'saved' : 'pending', name ? 'Saved' : 'New draft');
  showMessage(null);
  renderNotes();
  updateCalculation();
}

function renderMarkdown() {
  markdownLayer.replaceChildren(highlightMarkdown(editor.value));
  markdownLayer.style.width = `${editor.clientWidth}px`;
  markdownLayer.scrollTop = editor.scrollTop;
}

/** @returns {Promise<boolean>} */
function saveNote() {
  window.clearTimeout(saveTimer);
  if (saving) return saving;
  if (editor.value === savedText) return Promise.resolve(true);

  saving = (async () => {
    status('pending', 'Saving…');
    try {
      while (editor.value !== savedText) {
        const snapshot = editor.value;
        const originalName = name;
        const lines = diskText.includes('\r\n') ? snapshot.replaceAll('\n', '\r\n') : snapshot;
        const text = diskText.startsWith('\uFEFF') ? `\uFEFF${lines}` : lines;
        name = await core.invoke('save_note', { name, previous: diskText, text });
        diskText = text;
        savedText = snapshot;

        if (originalName === null) {
          notes.push(name);
          notes.sort((left, right) => left.localeCompare(right, undefined, { numeric: true }));
          fileLabel.textContent = name;
          deleteButton.disabled = busy;
          renderNotes();
        }
      }
      status('saved', 'Saved');
      showMessage(null);
      return true;
    } catch (error) {
      status('error', 'Couldn’t save');
      showMessage(error);
      return false;
    } finally {
      saving = null;
    }
  })();
  return saving;
}

/** @param {string | null} noteName */
async function selectNote(noteName) {
  if (busy || (noteName !== null && noteName === name)) return;
  setBusy(true);
  try {
    if (await saveNote()) {
      const content = noteName === null ? '' : await core.invoke('read_note', { name: noteName });
      showNote(noteName, content);
    }
  } catch (error) {
    showMessage(error);
  } finally {
    setBusy(false);
    editor.focus();
  }
}

/** @returns {string | null} */
function expressionAtCursor() {
  const start = editor.selectionStart;
  if (document.activeElement !== editor || editor.readOnly || start !== editor.selectionEnd || start === 0) return null;

  const text = editor.value;
  const lineStart = text.lastIndexOf('\n', start - 1) + 1;
  const nextLine = text.indexOf('\n', start);
  const line = text.slice(lineStart, start).trimEnd();
  if (!line.endsWith('=') || text.slice(start, nextLine === -1 ? text.length : nextLine).trim()) return null;

  const expression = line.slice(0, -1).trim();
  return expression.length > 0 && expression.length <= 256 && /^[\d.+*/%()^\s−×÷-]+$/u.test(expression) ? expression : null;
}

function updateCalculation() {
  const expression = expressionAtCursor();
  if (expression === (calculation?.expression ?? null)) {
    if (calculation?.answer) positionSuggestion();
    return;
  }

  suggestion.hidden = true;
  suggestionStatus.textContent = '';
  calculation = expression === null ? null : { expression, answer: null };
  if (!calculation) return;

  const candidate = calculation;
  void core.invoke('calculate', { expression }).then((answer) => {
    if (calculation !== candidate || answer === null || expressionAtCursor() !== candidate.expression) return;
    candidate.answer = answer;
    result.textContent = answer;
    suggestion.setAttribute('aria-label', `Insert ${answer}`);
    positionSuggestion();
    suggestionStatus.textContent = `${answer}. Press Enter or Tab to insert.`;
  }).catch(() => {});
}

function positionSuggestion() {
  const caret = editor.selectionStart;
  mirror.style.width = `${editor.clientWidth}px`;
  beforeCaret.textContent = editor.value.slice(0, caret);
  atCaret.textContent = editor.value.slice(caret) || '\u200b';
  const marker = atCaret.getClientRects()[0];
  if (!marker) return;

  const bounds = editor.getBoundingClientRect();
  const top = marker.top - bounds.top - editor.scrollTop;
  if (top < 0 || top + marker.height > editor.clientHeight) {
    suggestion.hidden = true;
    return;
  }

  suggestion.hidden = false;
  const left = Math.max(8, Math.min(marker.left - bounds.left, editor.clientWidth - suggestion.offsetWidth - 8));
  const below = top + marker.height + 7;
  suggestion.style.left = `${left}px`;
  suggestion.style.top = `${below + suggestion.offsetHeight <= editor.clientHeight ? below : Math.max(0, top - suggestion.offsetHeight - 7)}px`;
}

function acceptCalculation() {
  const answer = calculation?.answer;
  if (!answer || suggestion.hidden || expressionAtCursor() !== calculation?.expression) return;

  const caret = editor.selectionStart;
  const insertion = /\s/u.test(editor.value[caret - 1]) ? answer : ` ${answer}`;
  if (!document.execCommand('insertText', false, insertion)) {
    editor.setRangeText(insertion, caret, caret, 'end');
    editor.dispatchEvent(new Event('input'));
  }
}

editor.addEventListener('input', () => {
  renderMarkdown();
  window.clearTimeout(saveTimer);
  status('pending', 'Editing…');
  saveTimer = window.setTimeout(() => void saveNote(), 220);
  updateCalculation();
});
editor.addEventListener('focus', updateCalculation);
editor.addEventListener('blur', updateCalculation);
editor.addEventListener('selectionchange', updateCalculation);
editor.addEventListener('scroll', () => {
  markdownLayer.scrollTop = editor.scrollTop;
  updateCalculation();
});
window.addEventListener('resize', () => {
  markdownLayer.style.width = `${editor.clientWidth}px`;
  markdownLayer.scrollTop = editor.scrollTop;
  updateCalculation();
});
editor.addEventListener('keydown', (event) => {
  if ((event.key !== 'Tab' && event.key !== 'Enter') || event.shiftKey || event.ctrlKey || event.altKey || event.metaKey || event.isComposing) return;

  updateCalculation();
  if (!calculation?.answer || suggestion.hidden) return;
  event.preventDefault();
  acceptCalculation();
});
suggestion.addEventListener('pointerdown', (event) => event.preventDefault());
suggestion.addEventListener('click', acceptCalculation);

newButton.addEventListener('click', () => void selectNote(null));
folderButton.addEventListener('click', async () => {
  if (busy) return;
  setBusy(true);
  try {
    if (await saveNote()) {
      const workspace = await core.invoke('open_folder');
      if (workspace) {
        applyWorkspace(workspace);
        showNote(null, '');
      }
    }
  } catch (error) {
    showMessage(error);
  } finally {
    setBusy(false);
    editor.focus();
  }
});

deleteButton.addEventListener('click', async () => {
  if (busy || name === null || !window.confirm(`Permanently delete “${name}”?`)) return;
  const deletedName = name;
  setBusy(true);
  try {
    if (await saveNote()) {
      await core.invoke('delete_note', { name: deletedName, previous: diskText });
      notes = notes.filter((noteName) => noteName !== deletedName);
      showNote(null, '');
    }
  } catch (error) {
    showMessage(error);
  } finally {
    setBusy(false);
    editor.focus();
  }
});

document.addEventListener('keydown', (event) => {
  if (!event.ctrlKey || event.shiftKey || event.altKey || busy) return;
  if (event.key.toLowerCase() === 'n') {
    event.preventDefault();
    void selectNote(null);
  } else if (event.key.toLowerCase() === 's') {
    event.preventDefault();
    void saveNote();
  }
});

const desktopWindow = desktop.getCurrentWindow();
await desktopWindow.onCloseRequested(async (event) => {
  event.preventDefault();
  if (closing) return;
  closing = true;
  try {
    if (await saveNote() || window.confirm('Close Margin with unsaved edits?')) await desktopWindow.destroy();
  } catch (error) {
    showMessage(error);
  } finally {
    closing = false;
  }
});

try {
  applyWorkspace(await core.invoke('list_notes'));
  showNote(null, '');
  setBusy(false);
  editor.focus();
} catch (error) {
  status('error', 'Couldn’t open notes');
  showMessage(error);
}
