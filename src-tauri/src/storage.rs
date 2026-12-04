use std::fs;
use std::io::ErrorKind;
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::time::{SystemTime, UNIX_EPOCH};

use serde::Serialize;
use serde_json::{json, Map, Value};
use tauri::{AppHandle, Manager};

const MAX_JSON_BYTES: usize = 1024 * 1024;
const MAX_MANIFEST_BYTES: u64 = 256 * 1024;
const MAX_IMAGE_BYTES: usize = 16 * 1024 * 1024;

/// Serialises read-modify-write of pets.json between overlay windows.
static PETS_LOCK: Mutex<()> = Mutex::new(());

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

fn write_atomic(dir: &Path, name: &str, contents: &str) -> Result<(), String> {
    let tmp = dir.join(format!("{name}.json.tmp"));
    fs::write(&tmp, contents).map_err(|e| e.to_string())?;
    fs::rename(&tmp, dir.join(format!("{name}.json"))).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn write_json(app: AppHandle, name: String, contents: String) -> Result<(), String> {
    if !valid_name(&name) {
        return Err("invalid name".into());
    }
    if contents.len() > MAX_JSON_BYTES {
        return Err("data too large".into());
    }
    serde_json::from_str::<Value>(&contents).map_err(|e| e.to_string())?;
    write_atomic(&data_dir(&app)?, &name, &contents)
}

/// Merge per-pet entries into `{ savedAt, pets: { id: entry } }`, optionally dropping ids not in `keep`.
fn merge_pets_value(root: Option<Value>, entries: Map<String, Value>, keep: Option<&[String]>, now_ms: u64) -> Value {
    let mut pets = root
        .as_ref()
        .and_then(|r| r.get("pets"))
        .and_then(Value::as_object)
        .cloned()
        .unwrap_or_default();
    for (id, entry) in entries {
        if valid_name(&id) {
            pets.insert(id, entry);
        }
    }
    if let Some(keep) = keep {
        pets.retain(|id, _| keep.iter().any(|k| k == id));
    }
    json!({ "savedAt": now_ms, "pets": pets })
}

#[tauri::command]
pub fn merge_pets(
    app: AppHandle,
    entries: Map<String, Value>,
    keep: Option<Vec<String>>,
) -> Result<(), String> {
    let _guard = PETS_LOCK.lock().map_err(|e| e.to_string())?;
    let dir = data_dir(&app)?;
    let existing = fs::read_to_string(dir.join("pets.json"))
        .ok()
        .and_then(|s| serde_json::from_str::<Value>(&s).ok());
    let now_ms = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0);
    let merged = merge_pets_value(existing, entries, keep.as_deref(), now_ms);
    let text = serde_json::to_string_pretty(&merged).map_err(|e| e.to_string())?;
    write_atomic(&dir, "pets", &text)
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

    #[test]
    fn merging_pets_keeps_other_overlays_entries() {
        let existing = json!({ "savedAt": 1, "pets": { "pet-1": { "display": 0 }, "pet-2": { "display": 1 } } });
        let mut entries = Map::new();
        entries.insert("pet-1".into(), json!({ "display": 1 }));
        entries.insert("../evil".into(), json!({}));
        let merged = merge_pets_value(Some(existing), entries, None, 42);
        assert_eq!(merged["savedAt"], 42);
        assert_eq!(merged["pets"]["pet-1"]["display"], 1);
        assert_eq!(merged["pets"]["pet-2"]["display"], 1);
        assert!(merged["pets"].get("../evil").is_none());
    }

    #[test]
    fn merging_pets_prunes_removed_ids_and_survives_garbage() {
        let keep = vec!["pet-2".to_string()];
        let merged = merge_pets_value(
            Some(json!({ "pets": { "pet-1": {}, "pet-2": {} } })),
            Map::new(),
            Some(&keep),
            0,
        );
        assert_eq!(merged["pets"].as_object().map(|m| m.len()), Some(1));
        let fresh = merge_pets_value(Some(json!("not an object")), Map::new(), None, 0);
        assert_eq!(fresh["pets"], json!({}));
    }
}
