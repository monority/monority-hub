use std::fs;
use std::path::{Path, PathBuf};
use std::time::Instant;

use serde::Serialize;

const MAX_FILE_BYTES: u64 = 512 * 1024;
const MAX_FILES_PER_PROJECT: usize = 30;
const MAX_WORKSPACE_PROJECTS: usize = 40;

const IGNORED_DIRS: &[&str] = &[
    "node_modules",
    ".git",
    "target",
    "dist",
    "build",
    ".next",
    ".nuxt",
    ".vite",
    ".cache",
    "coverage",
    "out",
    ".turbo",
    "vendor",
    "__pycache__",
    ".venv",
    "venv",
    ".vscode",
    ".idea",
    ".github",
    ".husky",
    "src",
    "public",
    "assets",
    "docs",
    "licenses",
    "test",
    "tests",
    "__tests__",
    "e2e",
    "scripts",
    "stories",
    "storybook-static",
    "android",
    "ios",
    "tmp",
    "temp",
    "logs",
    "data",
];

const MONOREPO_CONTAINERS: &[&str] = &["apps", "packages", "services", "crates", "src-tauri"];

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RawScannedManifestFile {
    pub path: String,
    pub content: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ServerScannedProject {
    pub folder_name: String,
    pub resolved_path: String,
    pub files: Vec<RawScannedManifestFile>,
    pub skipped_count: usize,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ServerLocalScanPayload {
    pub mode: String,
    pub resolved_path: String,
    pub root_folder_name: String,
    pub duration_ms: u64,
    pub files: Vec<RawScannedManifestFile>,
    pub skipped_count: usize,
    pub projects: Vec<ServerScannedProject>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LocalEnvInfo {
    pub platform: String,
    pub home_dir: String,
    pub suggested_dirs: Vec<String>,
}

fn is_ignored_dir(name: &str) -> bool {
    IGNORED_DIRS.iter().any(|&d| d == name)
}

fn is_allowed_manifest_or_env(file_name: &str) -> bool {
    if file_name == "package.json" || file_name == "Cargo.toml" {
        return true;
    }
    let lower = file_name.to_ascii_lowercase();
    lower == ".env"
        || lower == ".env.local"
        || lower == ".env.example"
        || lower == ".env.sample"
        || lower == ".env.template"
        || lower.starts_with(".env.dev")
        || lower.starts_with(".env.development")
        || lower.starts_with(".env.staging")
        || lower.starts_with(".env.preview")
        || lower.starts_with(".env.prod")
        || lower.starts_with(".env.production")
}

fn expand_home_dir(raw_input: &str) -> PathBuf {
    let trimmed = raw_input.trim().trim_matches(|c| c == '"' || c == '\'');
    if trimmed == "~" {
        return dirs::home_dir().unwrap_or_else(|| PathBuf::from(trimmed));
    }
    if let Some(rest) = trimmed.strip_prefix("~/").or_else(|| trimmed.strip_prefix("~\\")) {
        if let Some(home) = dirs::home_dir() {
            return home.join(rest);
        }
    }
    PathBuf::from(trimmed)
}

fn read_manifest_safe(full_path: &Path, rel_path: String) -> Option<RawScannedManifestFile> {
    let meta = fs::symlink_metadata(full_path).ok()?;
    if meta.file_type().is_symlink() || !meta.is_file() || meta.len() > MAX_FILE_BYTES {
        return None;
    }
    let content = fs::read_to_string(full_path).ok()?;
    Some(RawScannedManifestFile {
        path: rel_path,
        content,
    })
}

fn scan_single_project_dir(project_dir: &Path, folder_name: &str) -> ServerScannedProject {
    let mut files: Vec<RawScannedManifestFile> = Vec::new();
    let mut skipped_count: usize = 0;

    let Ok(entries) = fs::read_dir(project_dir) else {
        return ServerScannedProject {
            folder_name: folder_name.to_string(),
            resolved_path: project_dir.to_string_lossy().to_string(),
            files,
            skipped_count,
        };
    };

    let mut subdirs: Vec<(PathBuf, String, bool)> = Vec::new();

    for entry in entries.flatten() {
        let Ok(ft) = entry.file_type() else { continue };
        if ft.is_symlink() {
            skipped_count += 1;
            continue;
        }
        let name = entry.file_name().to_string_lossy().to_string();

        if ft.is_file() {
            if is_allowed_manifest_or_env(&name) {
                if files.len() < MAX_FILES_PER_PROJECT {
                    if let Some(f) = read_manifest_safe(&entry.path(), format!("{folder_name}/{name}")) {
                        files.push(f);
                    }
                }
            } else {
                skipped_count += 1;
            }
        } else if ft.is_dir() {
            if is_ignored_dir(&name) {
                skipped_count += 1;
                continue;
            }
            if MONOREPO_CONTAINERS.iter().any(|&c| c == name) {
                subdirs.push((entry.path(), format!("{folder_name}/{name}"), name != "src-tauri"));
            }
        }
    }

    for (dir_path, prefix, is_container) in subdirs {
        if files.len() >= MAX_FILES_PER_PROJECT {
            break;
        }
        let Ok(children) = fs::read_dir(&dir_path) else { continue };
        for child in children.flatten() {
            if files.len() >= MAX_FILES_PER_PROJECT {
                break;
            }
            let Ok(ft) = child.file_type() else { continue };
            if ft.is_symlink() {
                continue;
            }
            let cname = child.file_name().to_string_lossy().to_string();
            if ft.is_file() && is_allowed_manifest_or_env(&cname) {
                if let Some(f) = read_manifest_safe(&child.path(), format!("{prefix}/{cname}")) {
                    files.push(f);
                }
            } else if is_container && ft.is_dir() && !is_ignored_dir(&cname) {
                if let Ok(inner) = fs::read_dir(child.path()) {
                    for sub in inner.flatten().take(12) {
                        if files.len() >= MAX_FILES_PER_PROJECT {
                            break;
                        }
                        let Ok(sft) = sub.file_type() else { continue };
                        if sft.is_symlink() || !sft.is_file() {
                            continue;
                        }
                        let sname = sub.file_name().to_string_lossy().to_string();
                        if is_allowed_manifest_or_env(&sname) {
                            if let Some(f) =
                                read_manifest_safe(&sub.path(), format!("{prefix}/{cname}/{sname}"))
                            {
                                files.push(f);
                            }
                        }
                    }
                }
            }
        }
    }

    ServerScannedProject {
        folder_name: folder_name.to_string(),
        resolved_path: project_dir.to_string_lossy().to_string(),
        files,
        skipped_count,
    }
}

pub fn detect_workspace_suggestions() -> LocalEnvInfo {
    let home = dirs::home_dir().unwrap_or_default();
    let candidates = [
        home.join("Desktop").join("Dev").join("projects"),
        home.join("Desktop").join("Dev"),
        home.join("Desktop").join("projects"),
        home.join("Projects"),
        home.join("projects"),
        home.join("Dev").join("projects"),
        home.join("Dev"),
        home.join("dev"),
        home.join("Documents").join("Projects"),
        home.join("code"),
    ];

    let mut suggested_dirs: Vec<String> = Vec::new();
    for dir in candidates {
        if dir.is_dir() {
            let s = dir.to_string_lossy().to_string();
            if !suggested_dirs.contains(&s) {
                suggested_dirs.push(s);
            }
        }
        if suggested_dirs.len() >= 5 {
            break;
        }
    }

    LocalEnvInfo {
        platform: std::env::consts::OS.to_string(),
        home_dir: home.to_string_lossy().to_string(),
        suggested_dirs,
    }
}

pub fn scan_local_directory(raw_folder_path: &str) -> Result<ServerLocalScanPayload, String> {
    let started = Instant::now();
    let trimmed = raw_folder_path.trim();
    if trimmed.is_empty() {
        return Err("Renseigne un chemin de dossier local (ex. C:\\Users\\...\\projects).".to_string());
    }

    let expanded = expand_home_dir(trimmed);
    let resolved = fs::canonicalize(&expanded).unwrap_or(expanded);
    let resolved_raw = resolved.to_string_lossy();
    let resolved_display = resolved_raw
        .strip_prefix("\\\\?\\")
        .unwrap_or(&resolved_raw)
        .to_string();

    if !resolved.exists() {
        return Err(format!("Dossier introuvable sur cette machine : {resolved_display}"));
    }
    if !resolved.is_dir() {
        return Err(format!("Ce chemin n'est pas un dossier : {resolved_display}"));
    }

    let root_folder_name = resolved
        .file_name()
        .map(|s| s.to_string_lossy().to_string())
        .unwrap_or_else(|| resolved_display.clone());

    let top_entries: Vec<_> = fs::read_dir(&resolved)
        .map_err(|_| format!("Accès refusé au dossier : {resolved_display}"))?
        .flatten()
        .collect();

    let has_root_manifest = top_entries.iter().any(|e| {
        e.file_type()
            .map(|ft| !ft.is_symlink() && ft.is_file())
            .unwrap_or(false)
            && is_allowed_manifest_or_env(&e.file_name().to_string_lossy())
    });

    if has_root_manifest {
        let mut single = scan_single_project_dir(&resolved, &root_folder_name);
        single.resolved_path = resolved_display.clone();
        let files = single.files.clone();
        let skipped = single.skipped_count;
        let projects = if files.is_empty() { vec![] } else { vec![single] };

        return Ok(ServerLocalScanPayload {
            mode: "single".to_string(),
            resolved_path: resolved_display,
            root_folder_name,
            duration_ms: started.elapsed().as_millis().max(1) as u64,
            files,
            skipped_count: skipped,
            projects,
        });
    }

    let mut detected_projects: Vec<ServerScannedProject> = Vec::new();
    let mut total_skipped: usize = 0;

    for entry in top_entries.into_iter().take(MAX_WORKSPACE_PROJECTS * 2) {
        if detected_projects.len() >= MAX_WORKSPACE_PROJECTS {
            break;
        }
        let Ok(ft) = entry.file_type() else { continue };
        if ft.is_symlink() || !ft.is_dir() {
            continue;
        }
        let dir_name = entry.file_name().to_string_lossy().to_string();
        if dir_name.starts_with('.') || is_ignored_dir(&dir_name) {
            continue;
        }

        let mut scanned = scan_single_project_dir(&entry.path(), &dir_name);
        scanned.resolved_path = scanned
            .resolved_path
            .strip_prefix("\\\\?\\")
            .unwrap_or(&scanned.resolved_path)
            .to_string();
        total_skipped += scanned.skipped_count;
        if !scanned.files.is_empty() {
            detected_projects.push(scanned);
        }
    }

    let single_files = if detected_projects.len() == 1 {
        detected_projects[0].files.clone()
    } else {
        vec![]
    };

    Ok(ServerLocalScanPayload {
        mode: "workspace".to_string(),
        resolved_path: resolved_display,
        root_folder_name,
        duration_ms: started.elapsed().as_millis().max(1) as u64,
        files: single_files,
        skipped_count: total_skipped,
        projects: detected_projects,
    })
}
