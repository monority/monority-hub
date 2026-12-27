use std::time::Duration;

use chrono::DateTime;
use reqwest::header::{HeaderMap, HeaderName, HeaderValue, ACCEPT, AUTHORIZATION, USER_AGENT};
use reqwest::redirect::Policy;
use serde::Serialize;
use serde_json::Value;
use url::Url;

use crate::vault::{decrypt_secret_value, DiskStore};

const GITHUB_API_ORIGIN: &str = "https://api.github.com";
const MAX_GITHUB_PATH_LEN: usize = 512;
const MAX_GITHUB_BODY_BYTES: usize = 5 * 1024 * 1024;
const GITHUB_TIMEOUT_SECS: u64 = 9;

#[derive(Debug, Clone, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GitHubRateLimitInfo {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub remaining: Option<u64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub limit: Option<u64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub reset_at: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GitHubConnectionStatus {
    pub configured: bool,
    pub source: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub valid: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub login: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub avatar_url: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub rate_limit_remaining: Option<u64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub rate_limit_limit: Option<u64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub rate_limit_reset_at: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GitHubProxyResult {
    pub status: u16,
    pub data: Value,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
    pub rate_limit: GitHubRateLimitInfo,
}

fn has_control_chars(s: &str) -> bool {
    s.bytes().any(|b| b < 0x20 || b == 0x7f)
}

fn percent_decode_basic(input: &str) -> Result<String, String> {
    let bytes = input.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'%' {
            if i + 2 >= bytes.len() {
                return Err("Encodage URL invalide dans le chemin API GitHub.".to_string());
            }
            let hex_str = std::str::from_utf8(&bytes[i + 1..i + 3])
                .map_err(|_| "Encodage URL invalide.".to_string())?;
            let val = u8::from_str_radix(hex_str, 16)
                .map_err(|_| "Encodage URL invalide dans le chemin API GitHub.".to_string())?;
            out.push(val);
            i += 3;
        } else {
            out.push(bytes[i]);
            i += 1;
        }
    }
    String::from_utf8(out).map_err(|_| "Chemin API GitHub UTF-8 invalide.".to_string())
}

fn is_valid_gh_user(s: &str) -> bool {
    !s.is_empty()
        && s.len() <= 39
        && s.bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'-')
}

fn is_valid_gh_ident(s: &str) -> bool {
    !s.is_empty()
        && s.len() <= 100
        && s != "."
        && s != ".."
        && s.bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'.' || b == b'-')
}

fn is_valid_contents_rest(segments: &[&str]) -> bool {
    if segments.is_empty() {
        return false;
    }
    let total_len: usize = segments.iter().map(|s| s.len() + 1).sum();
    if total_len > 240 {
        return false;
    }
    segments.iter().all(|seg| {
        !seg.is_empty()
            && *seg != "."
            && *seg != ".."
            && seg.bytes().all(|b| {
                b.is_ascii_alphanumeric()
                    || matches!(b, b'_' | b'.' | b'+' | b'%' | b'-')
            })
    })
}

/// Strictly validates a relative GitHub REST API v3 path for read-only proxying.
pub fn validate_github_api_path(raw_path: &str) -> Result<String, String> {
    let trimmed = raw_path.trim();
    if trimmed.is_empty() || trimmed.len() > MAX_GITHUB_PATH_LEN {
        return Err("Chemin API GitHub vide ou trop long.".to_string());
    }
    if !trimmed.starts_with('/') || trimmed.starts_with("//") {
        return Err("Le chemin API GitHub doit être relatif (commencer par /).".to_string());
    }
    if has_control_chars(trimmed)
        || trimmed.contains('\\')
        || trimmed.contains('@')
        || trimmed.contains('#')
        || trimmed.contains("://")
    {
        return Err("Caractères interdits dans le chemin API GitHub.".to_string());
    }

    let (pathname, query_opt) = match trimmed.split_once('?') {
        Some((p, q)) => (p, Some(q)),
        None => (trimmed, None),
    };

    let decoded = percent_decode_basic(pathname)?;
    if pathname.contains("..")
        || decoded.contains("..")
        || decoded.contains('\\')
        || has_control_chars(&decoded)
    {
        return Err("Traversée de chemin refusée.".to_string());
    }

    let segments: Vec<&str> = pathname.trim_start_matches('/').split('/').collect();
    let allowed = match segments.as_slice() {
        ["user"] | ["user", "repos"] | ["rate_limit"] => true,
        ["users", user] | ["users", user, "repos"] => is_valid_gh_user(user),
        ["repos", owner, repo] => is_valid_gh_ident(owner) && is_valid_gh_ident(repo),
        ["repos", owner, repo, sub]
            if matches!(*sub, "releases" | "tags" | "license" | "readme" | "contents") =>
        {
            is_valid_gh_ident(owner) && is_valid_gh_ident(repo)
        }
        ["repos", owner, repo, "contents", rest @ ..] => {
            is_valid_gh_ident(owner)
                && is_valid_gh_ident(repo)
                && is_valid_contents_rest(rest)
        }
        _ => false,
    };

    if !allowed {
        return Err("Route API GitHub non autorisée par le proxy.".to_string());
    }

    let full_candidate = match query_opt {
        Some(q) => format!("{GITHUB_API_ORIGIN}{pathname}?{q}"),
        None => format!("{GITHUB_API_ORIGIN}{pathname}"),
    };

    let parsed = Url::parse(&full_candidate)
        .map_err(|_| "URL API GitHub invalide.".to_string())?;
    if parsed.scheme() != "https"
        || parsed.host_str() != Some("api.github.com")
        || parsed.port().is_some()
    {
        return Err("Origine API GitHub non autorisée.".to_string());
    }

    let normalized = match parsed.query() {
        Some(q) => format!("{}?{q}", parsed.path()),
        None => parsed.path().to_string(),
    };
    Ok(normalized)
}

pub fn sanitize_github_token_input(raw: &str) -> Result<String, String> {
    let trimmed = raw.trim();
    let len = trimmed.chars().count();
    if !(10..=256).contains(&len) {
        return Err(
            "Format de token GitHub invalide (longueur attendue entre 10 et 256 caractères)."
                .to_string(),
        );
    }
    if trimmed.chars().any(char::is_whitespace) || has_control_chars(trimmed) {
        return Err(
            "Le token GitHub ne doit contenir ni espace ni retour à la ligne.".to_string(),
        );
    }
    Ok(trimmed.to_string())
}

/// Resolves the effective GitHub token: encrypted vault token first, then GITHUB_TOKEN env var.
pub fn resolve_github_token(store: &DiskStore, vault_key: &[u8; 32]) -> (Option<String>, String) {
    if let Some(ref encrypted) = store.github_token {
        let decrypted = decrypt_secret_value(encrypted, vault_key);
        let trimmed = decrypted.trim();
        if !trimmed.is_empty() {
            return (Some(trimmed.to_string()), "vault".to_string());
        }
    }

    if let Ok(env_val) = std::env::var("GITHUB_TOKEN") {
        let trimmed = env_val.trim();
        if !trimmed.is_empty() {
            return (Some(trimmed.to_string()), "env".to_string());
        }
    }

    (None, "none".to_string())
}

fn parse_rate_limit(headers: &HeaderMap) -> GitHubRateLimitInfo {
    let parse_u64 = |name: &str| -> Option<u64> {
        headers
            .get(name)
            .and_then(|v| v.to_str().ok())
            .and_then(|s| s.trim().parse::<u64>().ok())
    };
    let remaining = parse_u64("x-ratelimit-remaining");
    let limit = parse_u64("x-ratelimit-limit");
    let reset_at = parse_u64("x-ratelimit-reset")
        .and_then(|secs| DateTime::from_timestamp(secs as i64, 0))
        .map(|dt| dt.to_rfc3339());

    GitHubRateLimitInfo {
        remaining,
        limit,
        reset_at,
    }
}

fn build_github_client() -> Result<reqwest::Client, String> {
    reqwest::Client::builder()
        .redirect(Policy::none())
        .timeout(Duration::from_secs(GITHUB_TIMEOUT_SECS))
        .build()
        .map_err(|_| "Impossible d'initialiser le client HTTP GitHub.".to_string())
}

/// Strict read-only GET proxy to https://api.github.com (no redirects so tokens never leak).
pub async fn proxy_github_get(
    raw_path: &str,
    token: Option<&str>,
) -> Result<GitHubProxyResult, String> {
    let clean_path = validate_github_api_path(raw_path)?;
    let url = format!("{GITHUB_API_ORIGIN}{clean_path}");
    let client = build_github_client()?;

    let mut headers = HeaderMap::new();
    headers.insert(
        ACCEPT,
        HeaderValue::from_static("application/vnd.github+json"),
    );
    headers.insert(
        HeaderName::from_static("x-github-api-version"),
        HeaderValue::from_static("2022-11-28"),
    );
    headers.insert(USER_AGENT, HeaderValue::from_static("Monority-Hub"));

    if let Some(pat) = token {
        let auth_value = HeaderValue::from_str(&format!("Bearer {pat}"))
            .map_err(|_| "Token GitHub contenant des caractères invalides.".to_string())?;
        headers.insert(AUTHORIZATION, auth_value);
    }

    let response = client
        .get(&url)
        .headers(headers)
        .send()
        .await
        .map_err(|_| "Impossible de joindre api.github.com.".to_string())?;

    let status = response.status().as_u16();
    let rate_limit = parse_rate_limit(response.headers());

    if (300..400).contains(&status) {
        return Ok(GitHubProxyResult {
            status,
            data: Value::Null,
            error: Some("Redirection API GitHub bloquée par sécurité.".to_string()),
            rate_limit,
        });
    }

    if let Some(cl) = response.content_length() {
        if cl as usize > MAX_GITHUB_BODY_BYTES {
            return Err("Réponse API GitHub trop volumineuse.".to_string());
        }
    }

    let bytes = response
        .bytes()
        .await
        .map_err(|_| "Erreur lors de la lecture de la réponse GitHub.".to_string())?;
    if bytes.len() > MAX_GITHUB_BODY_BYTES {
        return Err("Réponse API GitHub trop volumineuse.".to_string());
    }

    let data: Value = if bytes.is_empty() {
        Value::Null
    } else {
        serde_json::from_slice(&bytes).unwrap_or(Value::Null)
    };

    let error = if !(200..300).contains(&status) {
        data.get("message")
            .and_then(Value::as_str)
            .map(str::to_string)
            .or_else(|| Some(format!("GitHub HTTP {status}")))
    } else {
        None
    };

    Ok(GitHubProxyResult {
        status,
        data,
        error,
        rate_limit,
    })
}

pub async fn verify_github_connection(
    token: Option<&str>,
    source: &str,
) -> GitHubConnectionStatus {
    if let Some(pat) = token {
        match proxy_github_get("/user", Some(pat)).await {
            Ok(res) if res.status == 200 => {
                let login = res
                    .data
                    .get("login")
                    .and_then(Value::as_str)
                    .map(str::to_string);
                let avatar_url = res
                    .data
                    .get("avatar_url")
                    .and_then(Value::as_str)
                    .map(str::to_string);
                GitHubConnectionStatus {
                    configured: true,
                    source: source.to_string(),
                    valid: Some(true),
                    login,
                    avatar_url,
                    rate_limit_remaining: res.rate_limit.remaining,
                    rate_limit_limit: res.rate_limit.limit,
                    rate_limit_reset_at: res.rate_limit.reset_at,
                    error: None,
                }
            }
            Ok(res) if res.status == 401 => GitHubConnectionStatus {
                configured: true,
                source: source.to_string(),
                valid: Some(false),
                login: None,
                avatar_url: None,
                rate_limit_remaining: res.rate_limit.remaining,
                rate_limit_limit: res.rate_limit.limit,
                rate_limit_reset_at: res.rate_limit.reset_at,
                error: Some("Token GitHub invalide ou expiré.".to_string()),
            },
            Ok(res) if res.status == 403 => GitHubConnectionStatus {
                configured: true,
                source: source.to_string(),
                valid: Some(false),
                login: None,
                avatar_url: None,
                rate_limit_remaining: res.rate_limit.remaining,
                rate_limit_limit: res.rate_limit.limit,
                rate_limit_reset_at: res.rate_limit.reset_at,
                error: Some("Accès refusé ou quota API GitHub atteint.".to_string()),
            },
            Ok(res) => GitHubConnectionStatus {
                configured: true,
                source: source.to_string(),
                valid: Some(false),
                login: None,
                avatar_url: None,
                rate_limit_remaining: res.rate_limit.remaining,
                rate_limit_limit: res.rate_limit.limit,
                rate_limit_reset_at: res.rate_limit.reset_at,
                error: res
                    .error
                    .or_else(|| Some(format!("GitHub a répondu HTTP {}.", res.status))),
            },
            Err(_) => GitHubConnectionStatus {
                configured: true,
                source: source.to_string(),
                valid: Some(false),
                login: None,
                avatar_url: None,
                rate_limit_remaining: None,
                rate_limit_limit: None,
                rate_limit_reset_at: None,
                error: Some(
                    "Impossible de joindre api.github.com (vérifie ta connexion Internet)."
                        .to_string(),
                ),
            },
        }
    } else {
        match proxy_github_get("/rate_limit", None).await {
            Ok(res) => {
                let mut remaining = res.rate_limit.remaining;
                let mut limit = res.rate_limit.limit;
                let mut reset_at = res.rate_limit.reset_at;

                if let Some(core) = res
                    .data
                    .get("resources")
                    .and_then(|r| r.get("core"))
                {
                    if let Some(v) = core.get("remaining").and_then(Value::as_u64) {
                        remaining = Some(v);
                    }
                    if let Some(v) = core.get("limit").and_then(Value::as_u64) {
                        limit = Some(v);
                    }
                    if let Some(sec) = core.get("reset").and_then(Value::as_i64) {
                        reset_at = DateTime::from_timestamp(sec, 0).map(|dt| dt.to_rfc3339());
                    }
                }

                GitHubConnectionStatus {
                    configured: false,
                    source: "none".to_string(),
                    valid: None,
                    login: None,
                    avatar_url: None,
                    rate_limit_remaining: remaining,
                    rate_limit_limit: limit,
                    rate_limit_reset_at: reset_at,
                    error: None,
                }
            }
            Err(_) => GitHubConnectionStatus {
                configured: false,
                source: "none".to_string(),
                valid: None,
                login: None,
                avatar_url: None,
                rate_limit_remaining: None,
                rate_limit_limit: None,
                rate_limit_reset_at: None,
                error: Some(
                    "Impossible de joindre api.github.com (vérifie ta connexion Internet)."
                        .to_string(),
                ),
            },
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn allows_expected_readonly_github_paths() {
        assert_eq!(validate_github_api_path("/user").unwrap(), "/user");
        assert_eq!(
            validate_github_api_path("/user/repos?affiliation=owner&per_page=100").unwrap(),
            "/user/repos?affiliation=owner&per_page=100"
        );
        assert_eq!(
            validate_github_api_path("/users/monority/repos?per_page=100&sort=updated").unwrap(),
            "/users/monority/repos?per_page=100&sort=updated"
        );
        assert_eq!(
            validate_github_api_path("/repos/monority/monority-hub/contents/src-tauri/Cargo.toml")
                .unwrap(),
            "/repos/monority/monority-hub/contents/src-tauri/Cargo.toml"
        );
        assert_eq!(
            validate_github_api_path("/repos/monority/monority-ui/releases?per_page=12").unwrap(),
            "/repos/monority/monority-ui/releases?per_page=12"
        );
        assert_eq!(
            validate_github_api_path("/rate_limit").unwrap(),
            "/rate_limit"
        );
    }

    #[test]
    fn rejects_traversal_host_override_and_unlisted_paths() {
        assert!(validate_github_api_path("https://evil.com/user").is_err());
        assert!(validate_github_api_path("//evil.com/user").is_err());
        assert!(validate_github_api_path("/user@evil.com").is_err());
        assert!(validate_github_api_path("/repos/monority/hub/../../user/keys").is_err());
        assert!(validate_github_api_path("/repos/monority/hub/%2e%2e/keys").is_err());
        assert!(validate_github_api_path("/repos/monority/hub/hooks").is_err());
        assert!(validate_github_api_path("/user/keys").is_err());
        assert!(validate_github_api_path("/gists").is_err());
        assert!(validate_github_api_path("/repos/monority/hub\r\nX-Inject: 1").is_err());
    }

    #[test]
    fn validates_token_format() {
        assert!(sanitize_github_token_input("test_fixture_token_0123456789").is_ok());
        assert!(sanitize_github_token_input("short").is_err());
        assert!(sanitize_github_token_input("test_fixture_token with space").is_err());
        assert!(sanitize_github_token_input("test_fixture_token\nline").is_err());
    }
}
