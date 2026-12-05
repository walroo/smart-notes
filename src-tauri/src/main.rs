#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod calculator;

use serde::Serialize;
use std::{
    fs::{self, OpenOptions},
    io::{self, Write},
    path::{Path, PathBuf},
    sync::{Mutex, MutexGuard},
};
use tauri::{AppHandle, Manager, State};
use tauri_plugin_dialog::DialogExt;
use tempfile::NamedTempFile;

struct Workspace {
    folder: PathBuf,
    settings_file: PathBuf,
}

#[derive(Serialize)]
struct WorkspaceInfo {
    folder: String,
    notes: Vec<String>,
}

#[derive(Serialize)]
struct OpenedFile {
    workspace: WorkspaceInfo,
    name: String,
    text: String,
}

impl Workspace {
    fn info(&self) -> Result<WorkspaceInfo, String> {
        let mut notes: Vec<String> = Vec::new();
        collect_notes(&self.folder, "", &mut notes).map_err(|error: io::Error| error.to_string())?;
        notes.sort_by_cached_key(|name: &String| name.to_lowercase());

        Ok(WorkspaceInfo {
            folder: self.folder.to_string_lossy().into_owned(),
            notes,
        })
    }

    fn switch_folder(&mut self, folder: PathBuf) -> Result<WorkspaceInfo, String> {
        let next: Workspace = Workspace { folder, settings_file: self.settings_file.clone() };
        let info: WorkspaceInfo = next.info()?;
        fs::write(&next.settings_file, next.folder.to_string_lossy().as_bytes()).map_err(|error: io::Error| error.to_string())?;
        *self = next;
        Ok(info)
    }

    fn open_markdown(&mut self, path: &Path) -> Result<OpenedFile, String> {
        let name: &str = path.file_name().and_then(|name| name.to_str())
            .filter(|name: &&str| is_markdown(name))
            .ok_or_else(|| String::from("Choose a .md or .markdown file with a valid note name."))?;
        let metadata: fs::Metadata = fs::symlink_metadata(path).map_err(|error: io::Error| error.to_string())?;
        if !metadata.is_file() {
            return Err(String::from("Choose a regular Markdown file."));
        }

        let text: String = fs::read_to_string(path).map_err(|error: io::Error| error.to_string())?;
        let folder: &Path = path.parent().ok_or_else(|| String::from("The note has no containing folder."))?;
        let workspace: WorkspaceInfo = self.switch_folder(folder.to_path_buf())?;
        Ok(OpenedFile { workspace, name: name.to_owned(), text })
    }

    fn note_path(&self, name: &str) -> Result<PathBuf, String> {
        let mut components = name.split('/').peekable();
        let mut path: PathBuf = self.folder.clone();
        while let Some(component) = components.next() {
            if !valid_component(component) || (components.peek().is_none() && !is_markdown(component)) {
                return Err(String::from("Choose a valid Markdown note."));
            }
            path.push(component);
            let metadata: fs::Metadata = fs::symlink_metadata(&path).map_err(|error: io::Error| error.to_string())?;
            if (components.peek().is_some() && !metadata.is_dir()) || (components.peek().is_none() && !metadata.is_file()) {
                return Err(String::from("This note is no longer a regular file."));
            }
        }
        let root: PathBuf = self.folder.canonicalize().map_err(|error: io::Error| error.to_string())?;
        if !path.canonicalize().is_ok_and(|resolved: PathBuf| resolved.starts_with(&root)) {
            return Err(String::from("Choose a valid Markdown note."));
        }
        Ok(path)
    }
}

fn collect_notes(folder: &Path, prefix: &str, notes: &mut Vec<String>) -> io::Result<()> {
    let resolved: PathBuf = folder.canonicalize()?;
    for entry in fs::read_dir(folder)? {
        let entry: fs::DirEntry = entry?;
        let Ok(name) = entry.file_name().into_string() else { continue };
        if !valid_component(&name) { continue }
        let relative: String = format!("{prefix}{name}");
        let kind: fs::FileType = entry.file_type()?;
        if kind.is_file() && is_markdown(&name) {
            notes.push(relative);
        } else if kind.is_dir() && entry.path().canonicalize().is_ok_and(|path: PathBuf| path == resolved.join(&name)) {
            collect_notes(&entry.path(), &format!("{relative}/"), notes)?;
        }
    }
    Ok(())
}

fn valid_component(name: &str) -> bool {
    !name.is_empty() && !name.starts_with('.') && !name.ends_with(['.', ' '])
        && !name.chars().any(|character: char| character.is_control() || "<>:\"/\\|?*".contains(character))
}

fn is_markdown(name: &str) -> bool {
    valid_component(name)
        && Path::new(name).extension().and_then(|extension| extension.to_str())
            .is_some_and(|extension: &str| extension.eq_ignore_ascii_case("md") || extension.eq_ignore_ascii_case("markdown"))
}

fn filename(title: &str) -> Result<String, String> {
    let title: &str = title.trim();
    let name: String = if is_markdown(title) { title.to_owned() } else { format!("{title}.md") };
    let stem: String = name.split('.').next().unwrap_or_default().to_ascii_uppercase();
    let reserved: bool = matches!(stem.as_str(), "CON" | "PRN" | "AUX" | "NUL" | "CONIN$" | "CONOUT$")
        || ["COM", "LPT"].iter().any(|prefix: &&str| {
            stem.strip_prefix(*prefix).is_some_and(|suffix: &str| suffix.chars().count() == 1 && "123456789¹²³".contains(suffix))
        });

    if title.is_empty() || title.starts_with('.') || title.ends_with('.') || title.encode_utf16().count() > 120 || reserved || !is_markdown(&name) {
        return Err(String::from("Choose a valid note title under 121 characters."));
    }
    Ok(name)
}

fn lock_workspace<'a>(workspace: &'a Mutex<Workspace>) -> Result<MutexGuard<'a, Workspace>, String> {
    workspace.lock().map_err(|_| String::from("Reopen Margin to access your notes."))
}

fn create_note(folder: &Path, title: &str, text: &str) -> Result<String, String> {
    let name: String = filename(title)?;
    let (stem, extension): (&str, &str) = name.rsplit_once('.').expect("Markdown filename has an extension");
    let mut index: usize = 1;

    loop {
        let next_name: String = if index == 1 { name.clone() } else { format!("{stem} {index}.{extension}") };
        let path: PathBuf = folder.join(&next_name);
        match OpenOptions::new().write(true).create_new(true).open(&path) {
            Ok(mut file) => {
                if let Err(error) = file.write_all(text.as_bytes()).and_then(|()| file.sync_all()) {
                    drop(file);
                    let _ = fs::remove_file(&path);
                    return Err(error.to_string());
                }
                return Ok(next_name);
            }
            Err(error) if error.kind() == io::ErrorKind::AlreadyExists => index += 1,
            Err(error) => return Err(error.to_string()),
        }
    }
}

fn check_revision(path: &Path, previous: &str) -> Result<(), String> {
    let current: String = fs::read_to_string(path).map_err(|error: io::Error| error.to_string())?;
    if current != previous {
        return Err(String::from("This file changed on disk. Copy your edits before reopening the note."));
    }
    Ok(())
}

#[tauri::command]
fn list_notes(workspace: State<'_, Mutex<Workspace>>) -> Result<WorkspaceInfo, String> {
    lock_workspace(&workspace)?.info()
}

#[tauri::command]
async fn open_folder(app: AppHandle, workspace: State<'_, Mutex<Workspace>>) -> Result<Option<WorkspaceInfo>, String> {
    let current: PathBuf = lock_workspace(&workspace)?.folder.clone();
    let Some(chosen) = app.dialog().file().set_directory(current).blocking_pick_folder() else {
        return Ok(None);
    };
    let folder: PathBuf = chosen.into_path().map_err(|error| error.to_string())?;
    lock_workspace(&workspace)?.switch_folder(folder).map(Some)
}

#[tauri::command]
async fn open_file(app: AppHandle, workspace: State<'_, Mutex<Workspace>>) -> Result<Option<OpenedFile>, String> {
    let current: PathBuf = lock_workspace(&workspace)?.folder.clone();
    let Some(chosen) = app.dialog().file()
        .set_directory(current)
        .add_filter("Markdown", &["md", "markdown"])
        .blocking_pick_file()
    else {
        return Ok(None);
    };
    let path: PathBuf = chosen.into_path().map_err(|error| error.to_string())?;
    lock_workspace(&workspace)?.open_markdown(&path).map(Some)
}

#[tauri::command]
fn read_note(workspace: State<'_, Mutex<Workspace>>, name: String) -> Result<String, String> {
    let stored: MutexGuard<'_, Workspace> = lock_workspace(&workspace)?;
    fs::read_to_string(stored.note_path(&name)?).map_err(|error: io::Error| error.to_string())
}

#[tauri::command]
fn save_note(workspace: State<'_, Mutex<Workspace>>, name: Option<String>, previous: String, text: String) -> Result<String, String> {
    let stored: MutexGuard<'_, Workspace> = lock_workspace(&workspace)?;
    let Some(name) = name else {
        let title: &str = text.lines().next()
            .and_then(|line: &str| line.strip_prefix("# "))
            .filter(|title: &&str| filename(title).is_ok())
            .unwrap_or("Untitled");
        return create_note(&stored.folder, title, &text);
    };
    let path: PathBuf = stored.note_path(&name)?;
    check_revision(&path, &previous)?;
    let mut temporary: NamedTempFile = NamedTempFile::new_in(path.parent().unwrap_or(&stored.folder)).map_err(|error: io::Error| error.to_string())?;
    temporary.write_all(text.as_bytes()).map_err(|error: io::Error| error.to_string())?;
    temporary.as_file().sync_all().map_err(|error: io::Error| error.to_string())?;
    temporary.persist(path).map_err(|error: tempfile::PersistError| error.to_string())?;
    Ok(name)
}

#[tauri::command]
fn rename_note(workspace: State<'_, Mutex<Workspace>>, name: String, title: String, previous: String) -> Result<String, String> {
    let stored: MutexGuard<'_, Workspace> = lock_workspace(&workspace)?;
    let source: PathBuf = stored.note_path(&name)?;
    check_revision(&source, &previous)?;
    let mut next: String = filename(&title)?;
    if !is_markdown(title.trim()) && name.rsplit_once('.').is_some_and(|(_, extension)| extension.eq_ignore_ascii_case("markdown")) {
        next.truncate(next.len() - "md".len());
        next.push_str("markdown");
    }
    let target: PathBuf = source.with_file_name(&next);
    if source != target {
        if fs::symlink_metadata(&target).is_ok() && source.canonicalize().ok() != target.canonicalize().ok() {
            return Err(String::from("A note with that name already exists."));
        }
        fs::rename(source, target).map_err(|error: io::Error| error.to_string())?;
    }
    Ok(name.rsplit_once('/').map_or_else(|| next.clone(), |(folder, _)| format!("{folder}/{next}")))
}

#[tauri::command]
fn delete_note(workspace: State<'_, Mutex<Workspace>>, name: String, previous: String) -> Result<(), String> {
    let stored: MutexGuard<'_, Workspace> = lock_workspace(&workspace)?;
    let path: PathBuf = stored.note_path(&name)?;
    check_revision(&path, &previous)?;
    trash_note(&stored.folder, &path).map_err(|error: io::Error| error.to_string())
}

fn trash_note(folder: &Path, path: &Path) -> io::Result<()> {
    let trash: PathBuf = folder.join(".margin-trash");
    fs::create_dir_all(&trash)?;
    if trash.canonicalize()? != folder.canonicalize()?.join(".margin-trash") {
        return Err(io::Error::other("Margin’s trash folder must be inside the open folder."));
    }
    let destination: tempfile::TempDir = tempfile::Builder::new().prefix("note-").tempdir_in(&trash)?;
    let filename: &std::ffi::OsStr = path.file_name().ok_or_else(|| io::Error::other("Missing note filename"))?;
    fs::rename(path, destination.path().join(filename))?;
    destination.keep();
    Ok(())
}

#[tauri::command]
fn calculate(expression: String) -> Option<String> {
    calculator::calculate(&expression)
}

fn main() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .setup(|app: &mut tauri::App| {
            let data: PathBuf = app.path().app_local_data_dir()?;
            let default_folder: PathBuf = data.join("Notes");
            fs::create_dir_all(&default_folder)?;
            let settings_file: PathBuf = data.join("folder.txt");
            let folder: PathBuf = fs::read_to_string(&settings_file).ok().map(PathBuf::from)
                .filter(|path: &PathBuf| path.is_absolute() && path.is_dir())
                .unwrap_or(default_folder);
            app.manage(Mutex::new(Workspace { folder, settings_file }));
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![list_notes, open_folder, open_file, read_note, save_note, rename_note, delete_note, calculate])
        .run(tauri::generate_context!())
        .expect("Margin could not start");
}

#[cfg(test)]
mod tests {
    use super::{OpenedFile, Workspace, check_revision, create_note, filename, trash_note};
    use std::{fs, path::PathBuf};

    #[test]
    fn creates_distinct_markdown_files_and_checks_revisions() {
        let folder: tempfile::TempDir = tempfile::tempdir().unwrap();
        let first: String = create_note(folder.path(), "Untitled", "20 * 10 = 200").unwrap();
        let second: String = create_note(folder.path(), "Untitled", "# Another note").unwrap();
        assert_eq!(first, "Untitled.md");
        assert_eq!(second, "Untitled 2.md");
        let workspace: Workspace = Workspace {
            folder: folder.path().to_path_buf(),
            settings_file: folder.path().join("folder.txt"),
        };
        let path: PathBuf = workspace.note_path(&first).unwrap();
        assert!(check_revision(&path, "20 * 10 = 200").is_ok());
        fs::write(&path, "edited elsewhere").unwrap();
        assert!(check_revision(&path, "20 * 10 = 200").is_err());
        assert!(workspace.note_path("../outside.md").is_err());
        assert_eq!(workspace.info().unwrap().notes.len(), 2);
    }

    #[test]
    fn accepts_markdown_names_and_rejects_unsafe_filenames() {
        assert_eq!(filename("Budget 2026").unwrap(), "Budget 2026.md");
        assert_eq!(filename("Budget.MD").unwrap(), "Budget.MD");
        assert!(filename("C:\\Users\\wrong.md").is_err());
        assert!(filename("CON.md").is_err());
    }

    #[test]
    fn lists_nested_notes_and_keeps_deleted_content_in_trash() {
        let root: tempfile::TempDir = tempfile::tempdir().unwrap();
        let nested: PathBuf = root.path().join("Projects");
        fs::create_dir(&nested).unwrap();
        fs::write(nested.join("Plan.md"), "# Plan").unwrap();
        let workspace: Workspace = Workspace { folder: root.path().to_path_buf(), settings_file: root.path().join("folder.txt") };
        assert_eq!(workspace.info().unwrap().notes, vec!["Projects/Plan.md"]);
        let note: PathBuf = workspace.note_path("Projects/Plan.md").unwrap();
        trash_note(root.path(), &note).unwrap();
        assert!(workspace.info().unwrap().notes.is_empty());
        let entry: fs::DirEntry = fs::read_dir(root.path().join(".margin-trash")).unwrap().next().unwrap().unwrap();
        assert_eq!(fs::read_to_string(entry.path().join("Plan.md")).unwrap(), "# Plan");
    }

    #[test]
    fn opens_markdown_in_its_containing_folder_and_remembers_the_folder() {
        let original: tempfile::TempDir = tempfile::tempdir().unwrap();
        let selected: tempfile::TempDir = tempfile::tempdir().unwrap();
        let mut workspace: Workspace = Workspace {
            folder: original.path().to_path_buf(),
            settings_file: original.path().join("folder.txt"),
        };
        let file: PathBuf = selected.path().join("Plan.markdown");
        fs::write(&file, "\u{FEFF}# Plan\r\n").unwrap();
        fs::write(selected.path().join("Notes.md"), "# Notes").unwrap();

        assert!(workspace.open_markdown(&selected.path().join("Missing.md")).is_err());
        assert_eq!(workspace.folder.as_path(), original.path());

        let opened: OpenedFile = workspace.open_markdown(&file).unwrap();
        assert_eq!(opened.name, "Plan.markdown");
        assert_eq!(opened.text, "\u{FEFF}# Plan\r\n");
        assert_eq!(opened.workspace.notes, vec!["Notes.md", "Plan.markdown"]);
        assert_eq!(workspace.note_path(&opened.name).unwrap(), file);
        assert_eq!(fs::read_to_string(&workspace.settings_file).unwrap(), selected.path().to_string_lossy().into_owned());
    }
}
