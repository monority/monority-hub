mod github;
mod local_scanner;
mod network;
mod vault;

use std::collections::HashMap;
use std::sync::Mutex;

use chrono::Utc;
use serde::Serialize;
use serde_json::Value;
use tauri::{AppHandle, Manager, State};
use tauri_plugin_dialog::DialogExt;

use crate::github::{
    proxy_github_get, resolve_github_token, sanitize_github_token_input, verify_github_connection,
    GitHubConnectionStatus, GitHubProxyResult,
};
use crate::local_scanner::{
    detect_workspace_suggestions, scan_local_directory, LocalEnvInfo, ServerLocalScanPayload,
};
use crate::network::{
    probe_uptime, run_full_domain_scan, run_http_test, DomainScanReport, HttpTestResult,
    UptimeProbeResult,
};
use crate::vault::{
    decrypt_state_env_secrets, derive_vault_key, encrypt_secret_value, encrypt_state_env_secrets,
    generate_vault_salt, hash_master_password, read_disk_store, verify_master_password,
    write_disk_store, AppSession,
};

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct AuthStatusResponse {
    configured: bool,
    env_override: bool,
    authenticated: bool,
    has_server_state: bool,
    updated_at: Option<String>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct AuthTokenResponse {
    token: String,
    expires_at: String,
    has_server_state: bool,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct StateGetResponse {
    state: Option<Value>,
    updated_at: Option<String>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct StatePutResponse {
    ok: bool,
    updated_at: String,
}

#[tauri::command]
fn auth_status(
    token: Option<String>,
    session: State<'_, Mutex<AppSession>>,
) -> Result<AuthStatusResponse, String> {
    let guard = session.lock().map_err(|_| "Erreur interne de session.".to_string())?;
    let store = read_disk_store(&guard.store_path);
    let configured = store.auth_hash.is_some();
    let authenticated = guard.require_vault_key(token.as_deref()).is_ok();
    Ok(AuthStatusResponse {
        configured,
        env_override: false,
        authenticated,
        has_server_state: store.state.is_some(),
        updated_at: store.updated_at,
    })
}

#[tauri::command]
fn auth_setup(
    password: String,
    initial_state: Option<Value>,
    session: State<'_, Mutex<AppSession>>,
) -> Result<AuthTokenResponse, String> {
    let mut guard = session.lock().map_err(|_| "Erreur interne de session.".to_string())?;
    if !guard.check_rate_limit() {
        return Err("Trop de tentatives. Réessaie dans quelques minutes.".to_string());
    }

    let mut store = read_disk_store(&guard.store_path);
    if store.auth_hash.is_some() {
        return Err("Un mot de passe maître est déjà configuré sur cette machine.".to_string());
    }
    if password.chars().count() < 8 {
        return Err("Choisis un mot de passe d'au moins 8 caractères.".to_string());
    }

    let vault_salt = store.vault_salt.clone().unwrap_or_else(generate_vault_salt);
    let vault_key = derive_vault_key(&password, &vault_salt)?;
    let auth_hash = hash_master_password(&password)?;

    let encrypted_state = match initial_state {
        Some(val) if val.is_object() => Some(encrypt_state_env_secrets(val, &vault_key)?),
        _ => store.state.clone(),
    };

    let now = Utc::now().to_rfc3339();
    store.auth_hash = Some(auth_hash);
    store.vault_salt = Some(vault_salt);
    if encrypted_state.is_some() {
        store.updated_at = Some(now);
    }
    store.state = encrypted_state;

    write_disk_store(&guard.store_path, &store)?;
    guard.clear_failed_attempts();
    let (token, expires_at) = guard.issue_session(vault_key);

    Ok(AuthTokenResponse {
        token,
        expires_at,
        has_server_state: store.state.is_some(),
    })
}

#[tauri::command]
fn auth_login(
    password: String,
    session: State<'_, Mutex<AppSession>>,
) -> Result<AuthTokenResponse, String> {
    let mut guard = session.lock().map_err(|_| "Erreur interne de session.".to_string())?;
    if !guard.check_rate_limit() {
        return Err("Trop de tentatives. Réessaie dans quelques minutes.".to_string());
    }

    let mut store = read_disk_store(&guard.store_path);
    let Some(ref stored_hash) = store.auth_hash else {
        return Err("Aucun mot de passe maître configuré.".to_string());
    };

    if !verify_master_password(&password, stored_hash) {
        guard.record_failed_attempt();
        return Err("Mot de passe maître incorrect.".to_string());
    }

    let salt_created = store.vault_salt.is_none();
    let vault_salt = store.vault_salt.clone().unwrap_or_else(generate_vault_salt);
    let vault_key = derive_vault_key(&password, &vault_salt)?;

    if salt_created {
        store.vault_salt = Some(vault_salt);
        if let Some(existing) = store.state.take() {
            store.state = Some(encrypt_state_env_secrets(existing, &vault_key)?);
        }
        write_disk_store(&guard.store_path, &store)?;
    }

    guard.clear_failed_attempts();
    let (token, expires_at) = guard.issue_session(vault_key);

    Ok(AuthTokenResponse {
        token,
        expires_at,
        has_server_state: store.state.is_some(),
    })
}

#[tauri::command]
fn auth_logout(session: State<'_, Mutex<AppSession>>) -> Result<bool, String> {
    let mut guard = session.lock().map_err(|_| "Erreur interne de session.".to_string())?;
    guard.revoke();
    Ok(true)
}

#[tauri::command]
fn state_get(
    token: Option<String>,
    session: State<'_, Mutex<AppSession>>,
) -> Result<StateGetResponse, String> {
    let guard = session.lock().map_err(|_| "Erreur interne de session.".to_string())?;
    let vault_key = guard.require_vault_key(token.as_deref())?;
    let store = read_disk_store(&guard.store_path);

    let decrypted = store
        .state
        .map(|st| decrypt_state_env_secrets(st, &vault_key));

    Ok(StateGetResponse {
        state: decrypted,
        updated_at: store.updated_at,
    })
}

#[tauri::command]
fn state_put(
    token: Option<String>,
    state: Value,
    session: State<'_, Mutex<AppSession>>,
) -> Result<StatePutResponse, String> {
    if !state.is_object() {
        return Err("Payload d'état invalide.".to_string());
    }
    let guard = session.lock().map_err(|_| "Erreur interne de session.".to_string())?;
    let vault_key = guard.require_vault_key(token.as_deref())?;
    let mut store = read_disk_store(&guard.store_path);

    let encrypted = encrypt_state_env_secrets(state, &vault_key)?;
    let now = Utc::now().to_rfc3339();
    store.state = Some(encrypted);
    store.updated_at = Some(now.clone());

    write_disk_store(&guard.store_path, &store)?;
    Ok(StatePutResponse {
        ok: true,
        updated_at: now,
    })
}

#[tauri::command]
fn local_info(
    token: Option<String>,
    session: State<'_, Mutex<AppSession>>,
) -> Result<LocalEnvInfo, String> {
    let guard = session.lock().map_err(|_| "Erreur interne de session.".to_string())?;
    guard.require_vault_key(token.as_deref())?;
    Ok(detect_workspace_suggestions())
}

#[tauri::command]
async fn local_scan(
    token: Option<String>,
    path: String,
    session: State<'_, Mutex<AppSession>>,
) -> Result<ServerLocalScanPayload, String> {
    let vault_dir = {
        let guard = session.lock().map_err(|_| "Erreur interne de session.".to_string())?;
        guard.require_vault_key(token.as_deref())?;
        guard.store_path.parent().map(std::path::Path::to_path_buf)
    };
    tokio::task::spawn_blocking(move || scan_local_directory(&path, vault_dir.as_deref()))
        .await
        .map_err(|_| "Erreur interne du scanner local.".to_string())?
}

#[tauri::command]
async fn pick_folder_native(
    token: Option<String>,
    app: AppHandle,
    session: State<'_, Mutex<AppSession>>,
) -> Result<Option<String>, String> {
    {
        let guard = session.lock().map_err(|_| "Erreur interne de session.".to_string())?;
        guard.require_vault_key(token.as_deref())?;
    }

    let (tx, rx) = tokio::sync::oneshot::channel();
    app.dialog()
        .file()
        .set_title("Choisir ton dossier projets (ou un dossier projet)")
        .pick_folder(move |folder| {
            let selected = folder.map(|fp| {
                let raw = fp.to_string();
                raw.strip_prefix("\\\\?\\").unwrap_or(&raw).to_string()
            });
            let _ = tx.send(selected);
        });

    rx.await.map_err(|_| "Sélection de dossier annulée.".to_string())
}

#[tauri::command]
async fn domain_scan(
    token: Option<String>,
    domain: String,
    session: State<'_, Mutex<AppSession>>,
) -> Result<DomainScanReport, String> {
    {
        let guard = session.lock().map_err(|_| "Erreur interne de session.".to_string())?;
        guard.require_vault_key(token.as_deref())?;
    }
    run_full_domain_scan(&domain).await
}

#[tauri::command]
async fn uptime_check(
    token: Option<String>,
    url: String,
    session: State<'_, Mutex<AppSession>>,
) -> Result<UptimeProbeResult, String> {
    {
        let guard = session.lock().map_err(|_| "Erreur interne de session.".to_string())?;
        guard.require_vault_key(token.as_deref())?;
    }
    Ok(probe_uptime(&url).await)
}

#[tauri::command]
async fn http_test(
    token: Option<String>,
    method: String,
    url: String,
    headers: Option<HashMap<String, String>>,
    body: Option<String>,
    session: State<'_, Mutex<AppSession>>,
) -> Result<HttpTestResult, String> {
    {
        let guard = session.lock().map_err(|_| "Erreur interne de session.".to_string())?;
        guard.require_vault_key(token.as_deref())?;
    }
    run_http_test(&method, &url, headers.unwrap_or_default(), body).await
}

#[tauri::command]
async fn github_status(
    token: Option<String>,
    verify: Option<bool>,
    session: State<'_, Mutex<AppSession>>,
) -> Result<GitHubConnectionStatus, String> {
    let (resolved_pat, source) = {
        let guard = session
            .lock()
            .map_err(|_| "Erreur interne de session.".to_string())?;
        let vault_key = guard.require_vault_key(token.as_deref())?;
        let store = read_disk_store(&guard.store_path);
        resolve_github_token(&store, &vault_key)
    };

    if !verify.unwrap_or(false) {
        return Ok(GitHubConnectionStatus {
            configured: resolved_pat.is_some(),
            source,
            valid: None,
            login: None,
            avatar_url: None,
            rate_limit_remaining: None,
            rate_limit_limit: None,
            rate_limit_reset_at: None,
            error: None,
        });
    }

    Ok(verify_github_connection(resolved_pat.as_deref(), &source).await)
}

#[tauri::command]
async fn github_set_token(
    token: Option<String>,
    pat: String,
    session: State<'_, Mutex<AppSession>>,
) -> Result<GitHubConnectionStatus, String> {
    let (store_path, vault_key) = {
        let guard = session
            .lock()
            .map_err(|_| "Erreur interne de session.".to_string())?;
        let vault_key = guard.require_vault_key(token.as_deref())?;
        (guard.store_path.clone(), vault_key)
    };

    let clean_pat = sanitize_github_token_input(&pat)?;
    let verification = verify_github_connection(Some(&clean_pat), "vault").await;
    if verification.valid != Some(true) {
        return Err(verification
            .error
            .unwrap_or_else(|| "Token GitHub refusé par api.github.com.".to_string()));
    }

    let encrypted = encrypt_secret_value(&clean_pat, &vault_key)?;
    {
        let guard = session
            .lock()
            .map_err(|_| "Erreur interne de session.".to_string())?;
        guard.require_vault_key(token.as_deref())?;
        let mut store = read_disk_store(&store_path);
        store.github_token = Some(encrypted);
        store.updated_at = Some(Utc::now().to_rfc3339());
        write_disk_store(&store_path, &store)?;
    }

    Ok(verification)
}

#[tauri::command]
async fn github_clear_token(
    token: Option<String>,
    session: State<'_, Mutex<AppSession>>,
) -> Result<GitHubConnectionStatus, String> {
    let (fallback_pat, fallback_source) = {
        let guard = session
            .lock()
            .map_err(|_| "Erreur interne de session.".to_string())?;
        let vault_key = guard.require_vault_key(token.as_deref())?;
        let mut store = read_disk_store(&guard.store_path);
        store.github_token = None;
        store.updated_at = Some(Utc::now().to_rfc3339());
        write_disk_store(&guard.store_path, &store)?;
        resolve_github_token(&store, &vault_key)
    };

    Ok(verify_github_connection(fallback_pat.as_deref(), &fallback_source).await)
}

#[tauri::command]
async fn github_proxy(
    token: Option<String>,
    path: String,
    session: State<'_, Mutex<AppSession>>,
) -> Result<GitHubProxyResult, String> {
    let resolved_pat = {
        let guard = session
            .lock()
            .map_err(|_| "Erreur interne de session.".to_string())?;
        let vault_key = guard.require_vault_key(token.as_deref())?;
        let store = read_disk_store(&guard.store_path);
        resolve_github_token(&store, &vault_key).0
    };

    proxy_github_get(&path, resolved_pat.as_deref()).await
}

fn resolve_portable_data_dir(exe_path: &std::path::Path) -> Option<std::path::PathBuf> {
    let exe_dir = exe_path.parent()?;
    let file_name = exe_path
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("")
        .to_ascii_lowercase();

    let is_portable = exe_dir.join("portable.flag").is_file()
        || exe_dir.join("data").is_dir()
        || file_name.contains("portable");

    if is_portable {
        Some(exe_dir.join("data"))
    } else {
        None
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .setup(|app| {
            let portable_dir = std::env::current_exe()
                .ok()
                .and_then(|exe| resolve_portable_data_dir(&exe));
            let data_dir = portable_dir.unwrap_or_else(|| {
                app.path()
                    .app_data_dir()
                    .unwrap_or_else(|_| std::env::temp_dir().join("monority-hub"))
            });
            let store_path = data_dir.join("monority-hub-store.json");
            app.manage(Mutex::new(AppSession::new(store_path)));
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            auth_status,
            auth_setup,
            auth_login,
            auth_logout,
            state_get,
            state_put,
            local_info,
            local_scan,
            pick_folder_native,
            domain_scan,
            uptime_check,
            http_test,
            github_status,
            github_set_token,
            github_clear_token,
            github_proxy,
        ])
        .run(tauri::generate_context!())
        .expect("Erreur au démarrage de Monority Hub (Tauri v2)");
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn detects_portable_mode_via_filename_flag_or_data_dir() {
        let base = std::env::temp_dir().join(format!(
            "monority-portable-test-{}",
            std::process::id()
        ));
        let _ = std::fs::remove_dir_all(&base);
        std::fs::create_dir_all(&base).unwrap();

        // Standard binary without flag or data/ dir -> non-portable
        let std_exe = base.join("monority-hub.exe");
        assert_eq!(resolve_portable_data_dir(&std_exe), None);

        // Filename containing "portable" -> portable next to exe
        let named_portable = base.join("Monority-Hub-Portable.exe");
        assert_eq!(
            resolve_portable_data_dir(&named_portable),
            Some(base.join("data"))
        );

        // Marker file portable.flag -> portable even with standard exe name
        std::fs::write(base.join("portable.flag"), "portable\n").unwrap();
        assert_eq!(
            resolve_portable_data_dir(&std_exe),
            Some(base.join("data"))
        );

        let _ = std::fs::remove_dir_all(&base);
    }
}
