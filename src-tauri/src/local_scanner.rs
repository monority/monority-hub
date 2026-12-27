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
    #[serde(skip_serializing_if = "Option::is_none")]
    pub git_remote_repo: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub git_branch: Option<String>,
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

const MAX_GIT_META_BYTES: u64 = 64 * 1024;

fn is_valid_github_segment(seg: &str) -> bool {
    !seg.is_empty()
        && seg
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '_' || c == '.' || c == '-')
}

fn extract_github_slug_from_remote_url(raw_url: &str) -> Option<String> {
    let trimmed = raw_url.trim();
    if trimmed.is_empty() {
        return None;
    }
    let lower = trimmed.to_ascii_lowercase();
    let idx = lower.find("github.com")?;
    let after_host = &trimmed[idx + "github.com".len()..];
    let rest = after_host
        .strip_prefix(':')
        .or_else(|| after_host.strip_prefix('/'))?;

    let clean = rest
        .split(&['?', '#'][..])
        .next()
        .unwrap_or("")
        .trim_matches('/');
    let mut parts = clean.split('/').filter(|s| !s.is_empty());
    let owner = parts.next()?;
    let raw_repo = parts.next()?;
    let repo = raw_repo
        .strip_suffix(".git")
        .or_else(|| raw_repo.strip_suffix(".GIT"))
        .unwrap_or(raw_repo);

    if is_valid_github_segment(owner) && is_valid_github_segment(repo) {
        Some(format!("{owner}/{repo}"))
    } else {
        None
    }
}

fn parse_git_config_for_github_repo(raw_config: &str) -> Option<String> {
    let mut current_remote: Option<String> = None;
    let mut origin_repo: Option<String> = None;
    let mut fallback_repo: Option<String> = None;

    for raw_line in raw_config.lines() {
        let line = raw_line.trim();
        if line.is_empty() || line.starts_with('#') || line.starts_with(';') {
            continue;
        }
        if line.starts_with('[') && line.ends_with(']') {
            let inner = &line[1..line.len() - 1].trim();
            if let Some(rest) = inner
                .strip_prefix("remote ")
                .or_else(|| inner.strip_prefix("REMOTE "))
            {
                let name = rest.trim().trim_matches('"');
                current_remote = if name.is_empty() {
                    None
                } else {
                    Some(name.to_string())
                };
            } else {
                current_remote = None;
            }
            continue;
        }

        let Some(ref remote_name) = current_remote else {
            continue;
        };
        let Some((k, v)) = line.split_once('=') else {
            continue;
        };
        if !k.trim().eq_ignore_ascii_case("url") {
            continue;
        }
        if let Some(slug) = extract_github_slug_from_remote_url(v) {
            if remote_name.eq_ignore_ascii_case("origin") {
                origin_repo = Some(slug);
                break;
            }
            if fallback_repo.is_none() {
                fallback_repo = Some(slug);
            }
        }
    }

    origin_repo.or(fallback_repo)
}

fn read_small_text_safe(full_path: &Path) -> Option<String> {
    let meta = fs::symlink_metadata(full_path).ok()?;
    if meta.file_type().is_symlink() || !meta.is_file() || meta.len() > MAX_GIT_META_BYTES {
        return None;
    }
    fs::read_to_string(full_path).ok()
}

fn extract_git_info_from_dir(project_dir: &Path) -> (Option<String>, Option<String>) {
    let git_entry = project_dir.join(".git");
    let Ok(meta) = fs::symlink_metadata(&git_entry) else {
        return (None, None);
    };
    if meta.file_type().is_symlink() {
        return (None, None);
    }

    let git_dir = if meta.is_dir() {
        git_entry
    } else if meta.is_file() && meta.len() <= 1024 {
        let Ok(pointer) = fs::read_to_string(&git_entry) else {
            return (None, None);
        };
        let Some(rel) = pointer
            .lines()
            .find_map(|l| l.trim().strip_prefix("gitdir:").map(|s| s.trim()))
        else {
            return (None, None);
        };
        let candidate = PathBuf::from(rel);
        if candidate.is_absolute() {
            candidate
        } else {
            project_dir.join(candidate)
        }
    } else {
        return (None, None);
    };

    let git_remote_repo = read_small_text_safe(&git_dir.join("config"))
        .and_then(|cfg| parse_git_config_for_github_repo(&cfg));

    let git_branch = read_small_text_safe(&git_dir.join("HEAD")).and_then(|head| {
        head.trim()
            .strip_prefix("ref:")
            .map(|r| r.trim())
            .and_then(|r| r.strip_prefix("refs/heads/"))
            .map(|b| b.trim().chars().take(80).collect::<String>())
            .filter(|b| !b.is_empty())
    });

    (git_remote_repo, git_branch)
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
            git_remote_repo: None,
            git_branch: None,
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

    let (git_remote_repo, git_branch) = extract_git_info_from_dir(project_dir);

    ServerScannedProject {
        folder_name: folder_name.to_string(),
        resolved_path: project_dir.to_string_lossy().to_string(),
        files,
        skipped_count,
        git_remote_repo,
        git_branch,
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

fn is_path_inside(candidate: &Path, base: &Path) -> bool {
    let raw_c = candidate.to_string_lossy();
    let norm_c = raw_c
        .strip_prefix("\\\\?\\")
        .unwrap_or(&raw_c)
        .to_ascii_lowercase();
    let raw_b = base.to_string_lossy();
    let norm_b = raw_b
        .strip_prefix("\\\\?\\")
        .unwrap_or(&raw_b)
        .to_ascii_lowercase();
    let trimmed_b = norm_b.trim_end_matches(&['\\', '/'][..]);
    norm_c == trimmed_b
        || norm_c.starts_with(&format!("{trimmed_b}\\"))
        || norm_c.starts_with(&format!("{trimmed_b}/"))
}

fn is_forbidden_system_dir(resolved_display: &str) -> bool {
    let norm = resolved_display.replace('\\', "/").to_ascii_lowercase();
    let trimmed = norm.trim_end_matches('/');
    trimmed.is_empty()
        || trimmed == "/etc"
        || trimmed.starts_with("/etc/")
        || trimmed == "/proc"
        || trimmed.starts_with("/proc/")
        || trimmed == "/sys"
        || trimmed.starts_with("/sys/")
        || trimmed == "c:/windows"
        || trimmed.starts_with("c:/windows/")
}

pub fn scan_local_directory(
    raw_folder_path: &str,
    blocked_vault_dir: Option<&Path>,
) -> Result<ServerLocalScanPayload, String> {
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

    if is_forbidden_system_dir(&resolved_display) {
        return Err("Les dossiers système ne peuvent pas être scannés.".to_string());
    }
    if let Some(vault_dir) = blocked_vault_dir {
        let canonical_vault = fs::canonicalize(vault_dir).unwrap_or_else(|_| vault_dir.to_path_buf());
        if is_path_inside(&resolved, &canonical_vault) {
            return Err("Le dossier interne du coffre Monority Hub ne peut pas être scanné.".to_string());
        }
    }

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
        if !scanned.files.is_empty() || scanned.git_remote_repo.is_some() {
            detected_projects.push(scanned);
        }
    }

    if detected_projects.is_empty() {
        let (root_remote, root_branch) = extract_git_info_from_dir(&resolved);
        if root_remote.is_some() {
            let single = ServerScannedProject {
                folder_name: root_folder_name.clone(),
                resolved_path: resolved_display.clone(),
                files: vec![],
                skipped_count: total_skipped,
                git_remote_repo: root_remote,
                git_branch: root_branch,
            };
            return Ok(ServerLocalScanPayload {
                mode: "single".to_string(),
                resolved_path: resolved_display,
                root_folder_name,
                duration_ms: started.elapsed().as_millis().max(1) as u64,
                files: vec![],
                skipped_count: total_skipped,
                projects: vec![single],
            });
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

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn blocks_forbidden_system_directories() {
        assert!(is_forbidden_system_dir("/etc"));
        assert!(is_forbidden_system_dir("/etc/ssh"));
        assert!(is_forbidden_system_dir("/proc/self"));
        assert!(is_forbidden_system_dir("C:\\Windows\\System32"));
        assert!(!is_forbidden_system_dir("C:\\Users\\ronan\\Desktop\\Dev\\projects"));
        assert!(!is_forbidden_system_dir("/home/ronan/projects"));
    }

    #[test]
    fn path_confinement_prevents_sibling_prefix_bypass() {
        assert!(is_path_inside(Path::new("/home/ronan/vault"), Path::new("/home/ronan/vault")));
        assert!(is_path_inside(
            Path::new("/home/ronan/vault/sub"),
            Path::new("/home/ronan/vault")
        ));
        assert!(!is_path_inside(
            Path::new("/home/ronan/vault-backup"),
            Path::new("/home/ronan/vault")
        ));
    }

    #[test]
    fn allows_only_known_manifests_and_env_files() {
        assert!(is_allowed_manifest_or_env("package.json"));
        assert!(is_allowed_manifest_or_env("Cargo.toml"));
        assert!(is_allowed_manifest_or_env(".env.local"));
        assert!(is_allowed_manifest_or_env(".env.production"));
        assert!(!is_allowed_manifest_or_env("id_rsa"));
        assert!(!is_allowed_manifest_or_env("secrets.txt"));
    }

    #[test]
    fn blocks_vault_directory_and_scans_valid_project_dir() {
        let base = std::env::temp_dir().join(format!(
            "monority-rust-scan-test-{}",
            std::process::id()
        ));
        let vault_dir = base.join("vault-data");
        let project_dir = base.join("sample-app");
        let _ = fs::remove_dir_all(&base);
        fs::create_dir_all(&vault_dir).unwrap();
        fs::create_dir_all(project_dir.join("node_modules")).unwrap();
        fs::write(
            project_dir.join("package.json"),
            r#"{"name":"sample-app","version":"1.0.0"}"#,
        )
        .unwrap();
        fs::write(project_dir.join(".env.local"), "PORT=3000\n").unwrap();
        fs::write(project_dir.join("node_modules").join("package.json"), "{}").unwrap();

        let blocked = scan_local_directory(
            vault_dir.to_string_lossy().as_ref(),
            Some(&vault_dir),
        );
        assert!(blocked.is_err());

        let ok = scan_local_directory(
            project_dir.to_string_lossy().as_ref(),
            Some(&vault_dir),
        )
        .expect("scan ok");
        assert_eq!(ok.mode, "single");
        assert_eq!(ok.files.len(), 2);
        assert!(ok.files.iter().any(|f| f.path.ends_with("package.json")));
        assert!(ok.files.iter().any(|f| f.path.ends_with(".env.local")));

        let _ = fs::remove_dir_all(&base);
    }

    #[test]
    fn extracts_sanitized_github_slug_from_git_config() {
        let cfg = r#"
[core]
    repositoryformatversion = 0
[remote "upstream"]
    url = https://github.com/other/fork-base.git
[remote "origin"]
    url = https://ghp_secretToken123@github.com/monority/fullstack-skyllswap-react.git
"#;
        assert_eq!(
            parse_git_config_for_github_repo(cfg).as_deref(),
            Some("monority/fullstack-skyllswap-react")
        );
        assert_eq!(
            extract_github_slug_from_remote_url("git@github.com:monority/lib-monority-react.git")
                .as_deref(),
            Some("monority/lib-monority-react")
        );
        assert_eq!(
            extract_github_slug_from_remote_url("ssh://git@github.com/monority/monority-hub.git")
                .as_deref(),
            Some("monority/monority-hub")
        );
    }
}
