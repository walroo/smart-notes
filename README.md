# Margin

Margin is a small, local Markdown notebook for Windows. It opens to a blank draft with the cursor in the editor. Start typing and Margin saves the draft as a `.md` file.

## Download

Download `Margin.exe` from the [latest GitHub release](https://github.com/walroo/smart-notes/releases/latest) and run it. The portable app uses Microsoft Edge WebView2, which is included on current Windows systems.

## Use Margin

- Type `20 * 10` on its own line. Press **Enter** or **Tab**, or click the suggestion to insert `= 200`. If you type the equals sign yourself, Margin inserts just the answer.
- Type `inf`, `pi`, or `sqrt` and press **Tab** for `∞`, `π`, or `√`. Use expressions such as `√(16) + cos(0)` or `2π`. Trig uses radians.
- Type a linear equation such as `2x + 3 = 11` to insert its solution on the next line. Hold **Ctrl** and scroll over the editor to zoom the text.
- Press **Ctrl+N** for a new draft or **Ctrl+S** to save immediately. The first line can be a Markdown heading, such as `# Budget`.
- Headings, `**bold**`, `*italics*`, lists, quotes, links, and code get styling as you type. The Markdown characters stay editable.
- Typing a space or starting a new line corrects common English typos in prose. Press **Ctrl+Z** to undo a correction.
- Click **Open folder** to work with Markdown files in a folder you choose. Margin remembers the folder on the next launch. By default it saves to `%LOCALAPPDATA%\io.github.walroo.margin\Notes`.
- Click **Open file** or press **Ctrl+O** to edit a `.md` or `.markdown` file in place. The Files sidebar switches to the file’s containing folder.
- Expand folders in the Files sidebar. Right-click a note or use **…** to rename or delete it. Deleted notes can be recovered from `.margin-trash` inside the open folder.

## Build

Install the [Tauri prerequisites for Windows](https://v2.tauri.app/start/prerequisites/). Run `cargo build --release --features custom-protocol` in `src-tauri`. The executable is written to `src-tauri/target/release/margin.exe`.

The Rust tests run with `cargo test --features custom-protocol` in `src-tauri`. To type-check the interface, run `npm ci` and `npm run check` from the repository root.
