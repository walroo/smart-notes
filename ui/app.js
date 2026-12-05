// @ts-check

import { highlightMarkdown } from './markdown.js';

/** @type {ReadonlyMap<string, string>} */
const typos = new Map([
  ['accomodate', 'accommodate'],
  ['adress', 'address'],
  ['agian', 'again'],
  ['alot', 'a lot'],
  ['becuase', 'because'],
  ['calender', 'calendar'],
  ['definately', 'definitely'],
  ['enviroment', 'environment'],
  ['foward', 'forward'],
  ['freind', 'friend'],
  ['happend', 'happened'],
  ['hte', 'the'],
  ['immediatly', 'immediately'],
  ['liek', 'like'],
  ['maintenence', 'maintenance'],
  ['neccessary', 'necessary'],
  ['ocassion', 'occasion'],
  ['occured', 'occurred'],
  ['peice', 'piece'],
  ['recieve', 'receive'],
  ['seperate', 'separate'],
  ['shoudl', 'should'],
  ['teh', 'the'],
  ['thier', 'their'],
  ['tongiht', 'tonight'],
  ['tommorow', 'tomorrow'],
  ['untill', 'until'],
  ['wierd', 'weird'],
  ['woudl', 'would'],
]);

/** @type {ReadonlyMap<string, string>} */
const mathSymbols = new Map([
  ['inf', '∞'],
  ['infty', '∞'],
  ['pi', 'π'],
  ['tau', 'τ'],
  ['sqrt', '√'],
  ['theta', 'θ'],
  ['delta', 'Δ'],
  ['sum', '∑'],
  ['integral', '∫'],
  ['<=', '≤'],
  ['>=', '≥'],
  ['!=', '≠'],
  ['~=', '≈'],
]);

/** @typedef {{folder: string, notes: string[]}} WorkspaceInfo */
/** @typedef {{workspace: WorkspaceInfo, name: string, text: string}} OpenedFile */
/** @typedef {{list_notes: WorkspaceInfo, open_folder: WorkspaceInfo | null, open_file: OpenedFile | null, read_note: string, save_note: string, rename_note: string, delete_note: void, calculate: string | null}} Commands */
/** @typedef {{preventDefault(): void}} CloseEvent */
/** @typedef {{onCloseRequested(handler: (event: CloseEvent) => Promise<void>): Promise<() => void>, destroy(): Promise<void>}} DesktopWindow */
/** @typedef {{core: {invoke: <K extends keyof Commands>(command: K, arguments_?: Record<string, unknown>) => Promise<Commands[K]>}, window: {getCurrentWindow(): DesktopWindow}}} Tauri */
/** @typedef {{line: string, completion: string | null}} Calculation */
/** @typedef {'rename_note' | 'delete_note'} NoteAction */

const { core, window: desktop } = /** @type {Window & {__TAURI__: Tauri}} */ (/** @type {unknown} */ (window)).__TAURI__;
const editor = /** @type {HTMLTextAreaElement} */ (document.querySelector('#editor'));
const noteSurface = /** @type {HTMLElement} */ (editor.parentElement);
const markdownLayer = /** @type {HTMLElement} */ (document.querySelector('#markdown-layer'));
const newButton = /** @type {HTMLButtonElement} */ (document.querySelector('#new-note'));
const folderButton = /** @type {HTMLButtonElement} */ (document.querySelector('#open-folder'));
const fileButton = /** @type {HTMLButtonElement} */ (document.querySelector('#open-file'));
const filesButton = /** @type {HTMLButtonElement} */ (document.querySelector('#toggle-files'));
const filesSidebar = /** @type {HTMLElement} */ (document.querySelector('#files-sidebar'));
const optionsButton = /** @type {HTMLButtonElement} */ (document.querySelector('#note-options'));
const sidebar = /** @type {HTMLUListElement} */ (document.querySelector('#notes-list'));
const item = /** @type {HTMLTemplateElement} */ (document.querySelector('#note-item'));
const folderItem = /** @type {HTMLTemplateElement} */ (document.querySelector('#folder-item'));
const noteMenu = /** @type {HTMLDivElement} */ (document.querySelector('#note-menu'));
const noteDialog = /** @type {HTMLDialogElement} */ (document.querySelector('#note-dialog'));
const dialogTitle = /** @type {HTMLElement} */ (document.querySelector('#dialog-title'));
const dialogDescription = /** @type {HTMLElement} */ (document.querySelector('#dialog-description'));
const dialogName = /** @type {HTMLInputElement} */ (document.querySelector('#dialog-name'));
const dialogAccept = /** @type {HTMLButtonElement} */ (document.querySelector('#dialog-accept'));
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
let workspaceFolder = '';
/** @type {string | null} */
let name = null;
let diskText = '';
let savedText = '';
let busy = true;
let closing = false;
let saveTimer = 0;
let editorFontSize = 15;
/** @type {Promise<boolean> | null} */
let saving = null;
/** @type {Calculation | null} */
let calculation = null;
const collapsedFolders = new Set();
/** @type {string | null} */
let actionNote = null;
/** @type {NoteAction} */
let noteAction = 'delete_note';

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
  fileButton.disabled = value;
  optionsButton.disabled = value || name === null;
  editor.readOnly = value;
  if (value) updateCalculation();
}

function renderNotes() {
  sidebar.replaceChildren();
  emptyList.hidden = notes.length > 0;
  const folders = new Map([['', sidebar]]);
  for (const noteName of notes) {
    const segments = noteName.split('/');
    const filename = segments.pop() ?? noteName;
    let parent = sidebar;
    let folderPath = '';

    for (const segment of segments) {
      folderPath += `${segment}/`;
      const existing = folders.get(folderPath);
      if (existing) {
        parent = existing;
        continue;
      }
      const path = folderPath;
      const folder = /** @type {DocumentFragment} */ (folderItem.content.cloneNode(true));
      const details = /** @type {HTMLDetailsElement} */ (folder.querySelector('details'));
      const label = /** @type {HTMLSpanElement} */ (folder.querySelector('summary span'));
      const children = /** @type {HTMLUListElement} */ (folder.querySelector('ul'));
      label.textContent = segment;
      details.open = !collapsedFolders.has(path);
      details.addEventListener('toggle', () => {
        if (!details.isConnected) return;
        if (details.open) collapsedFolders.delete(path);
        else collapsedFolders.add(path);
      });
      parent.insertBefore(folder, parent.querySelector(':scope > .note-row'));
      folders.set(path, children);
      parent = children;
    }

    const row = /** @type {DocumentFragment} */ (item.content.cloneNode(true));
    const button = /** @type {HTMLButtonElement} */ (row.querySelector('.note-link'));
    const options = /** @type {HTMLButtonElement} */ (row.querySelector('.row-options'));
    const label = /** @type {HTMLSpanElement} */ (button.querySelector('span'));
    button.title = noteName;
    button.setAttribute('aria-current', String(noteName === name));
    label.textContent = filename.replace(/\.(md|markdown)$/iu, '');
    button.addEventListener('click', () => void selectNote(noteName));
    button.addEventListener('contextmenu', (event) => {
      event.preventDefault();
      const bounds = button.getBoundingClientRect();
      openActions(noteName, event.clientX || bounds.left, event.clientY || bounds.bottom);
    });
    options.setAttribute('aria-label', `Actions for ${label.textContent}`);
    options.addEventListener('click', () => {
      const bounds = options.getBoundingClientRect();
      openActions(noteName, bounds.left, bounds.bottom);
    });
    parent.append(row);
  }
}

/** @param {WorkspaceInfo} workspace */
function applyWorkspace(workspace) {
  if (workspace.folder !== workspaceFolder) collapsedFolders.clear();
  workspaceFolder = workspace.folder;
  notes = workspace.notes;
  folderLabel.textContent = workspaceFolder.split(/[/\\]/u).filter(Boolean).at(-1) ?? workspaceFolder;
  folderButton.title = `Open folder · ${workspaceFolder}`;
}

function updateFileLabel() {
  fileLabel.textContent = name?.split('/').at(-1) ?? 'New note';
  fileLabel.title = name ?? '';
}

/** @param {string | null} noteName @param {string} content */
function showNote(noteName, content) {
  name = noteName;
  diskText = content;
  savedText = content.replace(/^\uFEFF/u, '').replace(/\r\n?/gu, '\n');
  editor.value = savedText;
  editor.setSelectionRange(0, 0);
  editor.scrollTop = 0;
  renderMarkdown();
  updateFileLabel();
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
          updateFileLabel();
          optionsButton.disabled = busy;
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
function calculationAtCursor() {
  const start = editor.selectionStart;
  if (document.activeElement !== editor || editor.readOnly || start !== editor.selectionEnd || start === 0) return null;

  const text = editor.value;
  const lineStart = text.lastIndexOf('\n', start - 1) + 1;
  const nextLine = text.indexOf('\n', start);
  const line = text.slice(lineStart, start).trimEnd();
  if (text.slice(start, nextLine === -1 ? text.length : nextLine).trim()) return null;

  const hasEquals = line.endsWith('=');
  const expression = hasEquals ? line.slice(0, -1).trim() : line.trim();
  if (!expression || expression.length > 256 || !/^[\dA-Za-z.=+*/%()^\s−×÷πτ∞√-]+$/u.test(expression)) return null;
  const words = [...expression.matchAll(/[A-Za-z]+/gu)].map(([word]) => word);
  if (!words.every((word) => /^(?:pi|tau|inf|infty|e|x|sqrt|abs|sin|cos|tan|ln|log)$/u.test(word))) return null;
  const equation = expression.includes('=');
  if (equation !== words.includes('x')) return null;
  if (!hasEquals && !equation && (!/[+*/%^−×÷√(πτ]/u.test(expression.replace(/^[+−-]/u, ''))
    || /^\d{4}-\d{2}-\d{2}$/u.test(expression))) return null;
  return line;
}

function updateCalculation() {
  const line = calculationAtCursor();
  if (line === (calculation?.line ?? null)) {
    if (calculation?.completion) positionSuggestion();
    return;
  }

  suggestion.hidden = true;
  suggestionStatus.textContent = '';
  if (line === null) {
    calculation = null;
    return;
  }

  calculation = { line, completion: null };
  const candidate = calculation;
  const hasEquals = line.endsWith('=');
  const expression = hasEquals ? line.slice(0, -1).trim() : line.trim();
  void core.invoke('calculate', { expression }).then((answer) => {
    if (calculation !== candidate || answer === null || calculationAtCursor() !== candidate.line) return;
    candidate.completion = hasEquals || answer.startsWith('x = ') ? answer : `= ${answer}`;
    result.textContent = candidate.completion;
    suggestion.setAttribute('aria-label', `Insert ${candidate.completion}`);
    positionSuggestion();
    suggestionStatus.textContent = `${candidate.completion}. Press Enter or Tab to insert.`;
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
  const completion = calculation?.completion;
  if (!completion || suggestion.hidden || calculationAtCursor() !== calculation?.line) return;

  const caret = editor.selectionStart;
  const insertion = completion.startsWith('x = ')
    ? '\n' + completion
    : /\s/u.test(editor.value[caret - 1]) ? completion : ' ' + completion;
  if (!document.execCommand('insertText', false, insertion)) {
    editor.setRangeText(insertion, caret, caret, 'end');
    editor.dispatchEvent(new Event('input'));
  }
}

/** @param {InputEvent} event */
function correctTyping(event) {
  const separator = event.inputType === 'insertLineBreak' ? '\n' : event.data;
  if (event.isComposing || (separator !== ' ' && separator !== '\n')) return;
  if (event.inputType !== 'insertText' && event.inputType !== 'insertLineBreak') return;

  const caret = editor.selectionStart;
  const text = editor.value;
  const lineStart = text.lastIndexOf('\n', caret - 2) + 1;
  const lineEnd = text.indexOf('\n', caret);
  const line = text.slice(lineStart, separator === '\n' ? caret - 1 : lineEnd === -1 ? text.length : lineEnd);
  const beforeSeparator = text.slice(lineStart, caret - 1);
  const match = /(?:^|[\s*_~])([A-Za-z]+)$/u.exec(beforeSeparator);
  if (!match || (separator === ' ' && /[\p{L}\p{N}_]/u.test(text[caret] ?? ''))) return;

  const word = match[1];
  const lower = word.toLowerCase();
  const titleCase = word === lower[0].toUpperCase() + lower.slice(1);
  const replacement = typos.get(lower);
  if (replacement === undefined || (word !== lower && !titleCase)) return;
  if (/^(?: {4}|\t)|[\u0060[\]<>]|:\/\//u.test(line)) return;

  let fence = '';
  let frontMatter = false;
  const previousLines = text.slice(0, lineStart).split('\n');
  for (const [index, previous] of previousLines.entries()) {
    if (index === 0 && /^---[ \t]*$/u.test(previous)) {
      frontMatter = true;
    } else if (frontMatter && /^(?:---|\.\.\.)[ \t]*$/u.test(previous)) {
      frontMatter = false;
    } else if (!frontMatter) {
      const delimiter = /^ {0,3}(`{3,}|~{3,})(.*)$/u.exec(previous);
      if (delimiter && (!fence || (delimiter[1].startsWith(fence) && !delimiter[2].trim()))) {
        fence = fence ? '' : delimiter[1];
      }
    }
  }
  if (frontMatter || fence) return;

  const corrected = titleCase ? replacement[0].toUpperCase() + replacement.slice(1) : replacement;
  const start = caret - word.length - 1;
  editor.setSelectionRange(start, caret);
  if (!document.execCommand('insertText', false, corrected + separator)) {
    editor.setRangeText(corrected + separator, start, caret, 'end');
  }
}

editor.addEventListener('input', (event) => {
  if (event instanceof InputEvent) correctTyping(event);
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
editor.addEventListener('wheel', (event) => {
  if (!event.ctrlKey || event.deltaY === 0) return;
  event.preventDefault();
  editorFontSize = Math.min(34, Math.max(10, editorFontSize - Math.sign(event.deltaY)));
  noteSurface.style.setProperty('--editor-font-size', editorFontSize + 'px');
  markdownLayer.scrollTop = editor.scrollTop;
  updateCalculation();
}, { passive: false });
new ResizeObserver(() => {
  markdownLayer.style.width = `${editor.clientWidth}px`;
  markdownLayer.scrollTop = editor.scrollTop;
  updateCalculation();
}).observe(editor);
editor.addEventListener('keydown', (event) => {
  if ((event.key !== 'Tab' && event.key !== 'Enter') || event.shiftKey || event.ctrlKey || event.altKey || event.metaKey || event.isComposing) return;

  if (event.key === 'Tab' && !editor.readOnly && editor.selectionStart === editor.selectionEnd) {
    const caret = editor.selectionStart;
    const before = editor.value.slice(0, caret);
    const token = /(?:(?<![\p{L}_])[A-Za-z]+|[<>!~]=)$/u.exec(before)?.[0];
    const symbol = token && mathSymbols.get(token);
    if (symbol && token && !/[\p{L}\p{N}_]/u.test(editor.value[caret] ?? '')) {
      event.preventDefault();
      editor.setSelectionRange(caret - token.length, caret);
      if (!document.execCommand('insertText', false, symbol)) {
        editor.setRangeText(symbol, caret - token.length, caret, 'end');
        editor.dispatchEvent(new Event('input'));
      }
      return;
    }
  }

  updateCalculation();
  if (!calculation?.completion || suggestion.hidden) return;
  event.preventDefault();
  acceptCalculation();
});
suggestion.addEventListener('pointerdown', (event) => event.preventDefault());
suggestion.addEventListener('click', acceptCalculation);

newButton.addEventListener('click', () => void selectNote(null));
filesButton.addEventListener('click', () => {
  filesSidebar.hidden = !filesSidebar.hidden;
  const label = filesSidebar.hidden ? 'Show files' : 'Hide files';
  filesButton.title = label;
  filesButton.setAttribute('aria-label', label);
  filesButton.setAttribute('aria-expanded', String(!filesSidebar.hidden));
});
/** @param {'open_folder' | 'open_file'} command */
async function openFromDisk(command) {
  if (busy) return;
  setBusy(true);
  try {
    if (!await saveNote()) return;

    if (command === 'open_folder') {
      const workspace = await core.invoke('open_folder');
      if (workspace) {
        applyWorkspace(workspace);
        showNote(null, '');
      }
    } else {
      const file = await core.invoke('open_file');
      if (file) {
        applyWorkspace(file.workspace);
        showNote(file.name, file.text);
      }
    }
  } catch (error) {
    showMessage(error);
  } finally {
    setBusy(false);
    editor.focus();
  }
}

folderButton.addEventListener('click', () => void openFromDisk('open_folder'));
fileButton.addEventListener('click', () => void openFromDisk('open_file'));

/** @param {string} filename @param {number} x @param {number} y */
function openActions(filename, x, y) {
  if (busy || noteDialog.open) return;
  actionNote = filename;
  if (!noteMenu.matches(':popover-open')) noteMenu.showPopover();
  noteMenu.style.left = `${Math.max(8, Math.min(x, window.innerWidth - noteMenu.offsetWidth - 8))}px`;
  noteMenu.style.top = `${Math.max(8, Math.min(y, window.innerHeight - noteMenu.offsetHeight - 8))}px`;
  noteMenu.querySelector('button')?.focus();
}

/** @param {NoteAction} action */
function confirmNoteAction(action) {
  if (!actionNote || busy) return;
  noteMenu.hidePopover();
  noteAction = action;
  const renaming = action === 'rename_note';
  const filename = actionNote.split('/').at(-1) ?? actionNote;
  dialogTitle.textContent = renaming ? 'Rename note' : 'Delete note?';
  dialogDescription.textContent = renaming ? '' : `“${filename}” will move to .margin-trash in the open folder.`;
  dialogName.hidden = !renaming;
  dialogName.required = renaming;
  dialogName.value = renaming ? filename.replace(/\.(md|markdown)$/iu, '') : '';
  dialogAccept.textContent = renaming ? 'Rename' : 'Delete note';
  dialogAccept.classList.toggle('danger', !renaming);
  noteDialog.returnValue = '';
  noteDialog.showModal();
  if (renaming) dialogName.select();
  else noteDialog.querySelector('button')?.focus();
}

optionsButton.addEventListener('click', () => {
  if (name === null) return;
  const bounds = optionsButton.getBoundingClientRect();
  openActions(name, bounds.right, bounds.bottom);
});
document.querySelector('#menu-rename')?.addEventListener('click', () => confirmNoteAction('rename_note'));
document.querySelector('#menu-delete')?.addEventListener('click', () => confirmNoteAction('delete_note'));
noteDialog.addEventListener('close', async () => {
  if (busy || !actionNote || noteDialog.returnValue !== 'accept') return;
  const target = actionNote;
  setBusy(true);
  try {
    if (await saveNote()) {
      const previous = target === name ? diskText : await core.invoke('read_note', { name: target });
      if (noteAction === 'rename_note') {
        const renamed = await core.invoke('rename_note', { name: target, title: dialogName.value, previous });
        notes = notes.map((noteName) => noteName === target ? renamed : noteName);
        notes.sort((left, right) => left.localeCompare(right, undefined, { numeric: true }));
        if (target === name) {
          name = renamed;
          updateFileLabel();
        }
      } else {
        await core.invoke('delete_note', { name: target, previous });
        notes = notes.filter((noteName) => noteName !== target);
        if (target === name) showNote(null, '');
      }
      renderNotes();
    }
  } catch (error) {
    showMessage(error);
  } finally {
    setBusy(false);
    editor.focus();
  }
});

document.addEventListener('keydown', (event) => {
  if (!event.ctrlKey || event.shiftKey || event.altKey || busy || noteDialog.open) return;
  if (event.key.toLowerCase() === 'n') {
    event.preventDefault();
    void selectNote(null);
  } else if (event.key.toLowerCase() === 's') {
    event.preventDefault();
    void saveNote();
  } else if (event.key.toLowerCase() === 'o') {
    event.preventDefault();
    void openFromDisk('open_file');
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
