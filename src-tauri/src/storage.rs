use std::fs;
use std::io::ErrorKind;
use std::path::PathBuf;

use serde::Serialize;
use tauri::{AppHandle, Manager};

const MAX_JSON_BYTES: usize = 1024 * 1024;
const MAX_MANIFEST_BYTES: u64 = 256 * 1024;
const MAX_IMAGE_BYTES: usize = 16 * 1024 * 1024;

fn data_dir(app: &AppHandle) -> Result<PathBuf, String> {
    let dir = app.path().app_data_dir().map_err(|e| e.to_string())?;
    fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    Ok(dir)
}

pub fn skins_dir(app: &AppHandle) -> Result<PathBuf, String> {
    let dir = data_dir(app)?.join("skins");
    fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    Ok(dir)
}

/// Plain identifiers only, so callers can never escape the data directory.
fn valid_name(name: &str) -> bool {
    !name.is_empty()
        && name.len() <= 64
        && name
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_')
}

fn valid_file(name: &str) -> bool {
    !name.is_empty()
        && name.len() <= 128
        && !name.starts_with('.')
        && !name.contains("..")
        && name
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_' || c == '.')
}

#[tauri::command]
pub fn read_json(app: AppHandle, name: String) -> Result<Option<String>, String> {
    if !valid_name(&name) {
        return Err("invalid name".into());
    }
    let path = data_dir(&app)?.join(format!("{name}.json"));
    match fs::read_to_string(&path) {
        Ok(s) => Ok(Some(s)),
        Err(e) if e.kind() == ErrorKind::NotFound => Ok(None),
        Err(e) => Err(e.to_string()),
    }
}

#[tauri::command]
pub fn write_json(app: AppHandle, name: String, contents: String) -> Result<(), String> {
    if !valid_name(&name) {
        return Err("invalid name".into());
    }
    if contents.len() > MAX_JSON_BYTES {
        return Err("data too large".into());
    }
    serde_json::from_str::<serde_json::Value>(&contents).map_err(|e| e.to_string())?;
    let dir = data_dir(&app)?;
    let tmp = dir.join(format!("{name}.json.tmp"));
    fs::write(&tmp, contents).map_err(|e| e.to_string())?;
    fs::rename(&tmp, dir.join(format!("{name}.json"))).map_err(|e| e.to_string())
}

#[derive(Serialize)]
pub struct CustomSkin {
    dir: String,
    manifest: String,
}

#[tauri::command]
pub fn list_custom_skins(app: AppHandle) -> Result<Vec<CustomSkin>, String> {
    let root = skins_dir(&app)?;
    let mut out = Vec::new();
    for entry in fs::read_dir(&root).map_err(|e| e.to_string())?.flatten() {
        let path = entry.path();
        if !path.is_dir() {
            continue;
        }
        let Some(dir) = path.file_name().and_then(|n| n.to_str()).map(str::to_owned) else {
            continue;
        };
        if !valid_name(&dir) {
            continue;
        }
        let manifest_path = path.join("skin.json");
        let Ok(meta) = fs::metadata(&manifest_path) else {
            continue;
        };
        if meta.len() > MAX_MANIFEST_BYTES {
            continue;
        }
        if let Ok(manifest) = fs::read_to_string(&manifest_path) {
            out.push(CustomSkin { dir, manifest });
        }
    }
    out.sort_by(|a, b| a.dir.cmp(&b.dir));
    Ok(out)
}

#[tauri::command]
pub fn read_custom_skin_file(
    app: AppHandle,
    dir: String,
    file: String,
) -> Result<tauri::ipc::Response, String> {
    if !valid_name(&dir) || !valid_file(&file) || !file.to_ascii_lowercase().ends_with(".png") {
        return Err("invalid skin file".into());
    }
    let bytes = fs::read(skins_dir(&app)?.join(&dir).join(&file)).map_err(|e| e.to_string())?;
    if bytes.len() > MAX_IMAGE_BYTES {
        return Err("image too large".into());
    }
    Ok(tauri::ipc::Response::new(bytes))
}

#[tauri::command]
pub fn open_skins_folder(app: AppHandle) -> Result<(), String> {
    let dir = skins_dir(&app)?;
    #[cfg(target_os = "windows")]
    let opener = "explorer";
    #[cfg(target_os = "macos")]
    let opener = "open";
    #[cfg(not(any(target_os = "windows", target_os = "macos")))]
    let opener = "xdg-open";
    std::process::Command::new(opener)
        .arg(&dir)
        .spawn()
        .map_err(|e| e.to_string())?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn names_cannot_escape_the_data_dir() {
        assert!(valid_name("settings"));
        assert!(valid_name("my-skin_2"));
        assert!(!valid_name(""));
        assert!(!valid_name("../settings"));
        assert!(!valid_name("a/b"));
        assert!(!valid_name("a\\b"));
        assert!(valid_file("sprite.png"));
        assert!(!valid_file("../sprite.png"));
        assert!(!valid_file(".hidden.png"));
        assert!(!valid_file("a/b.png"));
    }
}
