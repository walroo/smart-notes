// @ts-check

/** @typedef {{folder: string, notes: string[]}} WorkspaceInfo */
/** @typedef {{list_notes: WorkspaceInfo, open_folder: WorkspaceInfo | null, read_note: string, save_note: string, rename_note: string, delete_note: void, calculate: string | null}} Commands */
/** @typedef {{preventDefault(): void}} CloseEvent */
/** @typedef {{onCloseRequested(handler: (event: CloseEvent) => Promise<void>): Promise<() => void>, destroy(): Promise<void>}} DesktopWindow */
/** @typedef {{core: {invoke: <K extends keyof Commands>(command: K, arguments_?: Record<string, unknown>) => Promise<Commands[K]>}, window: {getCurrentWindow(): DesktopWindow}}} Tauri */
/** @typedef {{expression: string, pending: Promise<string | null>, answer: string | null | undefined}} Calculation */

const { core, window: desktop } = /** @type {Window & {__TAURI__: Tauri}} */ (/** @type {unknown} */ (window)).__TAURI__;
const editor = /** @type {HTMLTextAreaElement} */ (document.querySelector('#editor'));
const title = /** @type {HTMLInputElement} */ (document.querySelector('#note-title'));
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
const calculatorHint = /** @type {HTMLElement} */ (document.querySelector('#calculator-hint'));
const result = /** @type {HTMLElement} */ (document.querySelector('#result'));

/** @type {string[]} */
let notes = [];
/** @type {string | null} */
let name = null;
let diskText = '';
let savedText = '';
let busy = true;
let closing = false;
let saveTimer = 0;
let auraTimer = 0;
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
  title.readOnly = value;
  editor.readOnly = value;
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
  editor.setSelectionRange(0, 0);
  title.value = name?.replace(/\.(md|markdown)$/iu, '') ?? 'Untitled';
  fileLabel.textContent = name ?? 'New note';
  status(name ? 'saved' : 'pending', name ? 'Saved' : 'New draft');
  showMessage(null);
  renderNotes();
  updateCalculation();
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
        name = await core.invoke('save_note', { name, title: title.value, previous: diskText, text });
        diskText = text;
        savedText = snapshot;

        if (originalName === null) {
          notes.push(name);
          notes.sort((left, right) => left.localeCompare(right, undefined, { numeric: true }));
          title.value = name.replace(/\.(md|markdown)$/iu, '');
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
  if (expression === (calculation?.expression ?? null)) return;

  calculation = null;
  result.hidden = true;
  if (calculatorHint.dataset.state === 'ready') calculatorHint.dataset.state = '';
  if (expression === null) return;

  const pending = core.invoke('calculate', { expression }).catch(() => null);
  /** @type {Calculation} */
  const next = { expression, pending, answer: undefined };
  calculation = next;
  void pending.then((answer) => {
    next.answer = answer;
    if (calculation !== next || answer === null) return;
    window.clearTimeout(auraTimer);
    calculatorHint.dataset.state = 'ready';
    result.textContent = answer;
    result.title = answer;
    result.hidden = false;
  });
}

editor.addEventListener('input', () => {
  window.clearTimeout(saveTimer);
  status('pending', 'Editing…');
  saveTimer = window.setTimeout(() => void saveNote(), 220);
  updateCalculation();
});
editor.addEventListener('focus', updateCalculation);
editor.addEventListener('blur', updateCalculation);
editor.addEventListener('selectionchange', updateCalculation);
editor.addEventListener('keydown', async (event) => {
  if (event.key !== 'Tab' || event.shiftKey || event.ctrlKey || event.altKey || event.metaKey || event.isComposing) return;

  updateCalculation();
  const candidate = calculation;
  if (!candidate || candidate.answer === null) return;
  event.preventDefault();
  const caret = editor.selectionStart;
  const answer = candidate.answer ?? await candidate.pending;
  if (calculation !== candidate || editor.selectionStart !== caret || expressionAtCursor() !== candidate.expression) return;
  if (answer === null) {
    newButton.focus();
    return;
  }

  const insertion = /\s/u.test(editor.value[caret - 1]) ? answer : ` ${answer}`;
  if (!document.execCommand('insertText', false, insertion)) {
    editor.setRangeText(insertion, caret, caret, 'end');
    editor.dispatchEvent(new Event('input'));
  }
  calculatorHint.dataset.state = 'inserted';
  auraTimer = window.setTimeout(() => { calculatorHint.dataset.state = ''; }, 480);
});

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

title.addEventListener('keydown', (event) => {
  if (event.key === 'Enter') {
    event.preventDefault();
    title.blur();
    editor.focus();
  }
});

title.addEventListener('change', async () => {
  if (busy || name === null) return;
  const previousName = name;
  const nextTitle = title.value;
  setBusy(true);

  try {
    if (await saveNote()) {
      name = await core.invoke('rename_note', { name: previousName, title: nextTitle, previous: diskText });
      notes = notes.map((noteName) => noteName === previousName ? /** @type {string} */ (name) : noteName);
      notes.sort((left, right) => left.localeCompare(right, undefined, { numeric: true }));
      fileLabel.textContent = name;
      renderNotes();
      showMessage(null);
    }
  } catch (error) {
    showMessage(error);
  } finally {
    title.value = (name ?? previousName).replace(/\.(md|markdown)$/iu, '');
    setBusy(false);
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
