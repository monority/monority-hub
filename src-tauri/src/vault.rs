use std::fs;
use std::path::{Path, PathBuf};

use aes_gcm::aead::{Aead, KeyInit};
use aes_gcm::{Aes256Gcm, Nonce};
use argon2::password_hash::{PasswordHash, PasswordHasher, PasswordVerifier, SaltString};
use argon2::Argon2;
use base64::engine::general_purpose::STANDARD as B64;
use base64::Engine;
use chrono::Utc;
use rand::rngs::OsRng;
use rand::RngCore;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use subtle::ConstantTimeEq;
use zeroize::Zeroize;

const ENVELOPE_PREFIX: &str = "enc:v1:";
const SESSION_TTL_MS: i64 = 24 * 60 * 60 * 1000;
const RATE_WINDOW_MS: i64 = 15 * 60 * 1000;
const MAX_LOGIN_ATTEMPTS: usize = 10;

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DiskStore {
    pub auth_hash: Option<String>,
    pub vault_salt: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub github_token: Option<String>,
    pub state: Option<Value>,
    pub updated_at: Option<String>,
}

pub struct AppSession {
    pub store_path: PathBuf,
    active_token: Option<String>,
    expires_at_ms: i64,
    vault_key: Option<[u8; 32]>,
    failed_attempts: Vec<i64>,
}

impl AppSession {
    pub fn new(store_path: PathBuf) -> Self {
        Self {
            store_path,
            active_token: None,
            expires_at_ms: 0,
            vault_key: None,
            failed_attempts: Vec::new(),
        }
    }

    pub fn check_rate_limit(&mut self) -> bool {
        let now = Utc::now().timestamp_millis();
        self.failed_attempts.retain(|t| now - *t < RATE_WINDOW_MS);
        self.failed_attempts.len() < MAX_LOGIN_ATTEMPTS
    }

    pub fn record_failed_attempt(&mut self) {
        let now = Utc::now().timestamp_millis();
        self.failed_attempts.retain(|t| now - *t < RATE_WINDOW_MS);
        self.failed_attempts.push(now);
    }

    pub fn clear_failed_attempts(&mut self) {
        self.failed_attempts.clear();
    }

    pub fn issue_session(&mut self, vault_key: [u8; 32]) -> (String, String) {
        let mut raw = [0u8; 32];
        OsRng.fill_bytes(&mut raw);
        let token = B64.encode(raw);
        let now_ms = Utc::now().timestamp_millis();
        let expires_ms = now_ms + SESSION_TTL_MS;

        if let Some(mut old) = self.vault_key.take() {
            old.zeroize();
        }
        self.active_token = Some(token.clone());
        self.expires_at_ms = expires_ms;
        self.vault_key = Some(vault_key);

        let expires_iso = chrono::DateTime::from_timestamp_millis(expires_ms)
            .map(|dt| dt.to_rfc3339())
            .unwrap_or_else(|| Utc::now().to_rfc3339());
        (token, expires_iso)
    }

    pub fn verify_token(&self, token: Option<&str>) -> bool {
        let Some(candidate) = token else {
            return false;
        };
        let Some(expected) = self.active_token.as_deref() else {
            return false;
        };
        if Utc::now().timestamp_millis() > self.expires_at_ms {
            return false;
        }
        let a = candidate.as_bytes();
        let b = expected.as_bytes();
        a.len() == b.len() && bool::from(a.ct_eq(b))
    }

    pub fn require_vault_key(&self, token: Option<&str>) -> Result<[u8; 32], String> {
        if !self.verify_token(token) {
            return Err("Session verrouillée ou expirée.".to_string());
        }
        self.vault_key
            .ok_or_else(|| "Coffre verrouillé — reconnecte-toi avec ton mot de passe maître.".to_string())
    }

    pub fn revoke(&mut self) {
        self.active_token = None;
        self.expires_at_ms = 0;
        if let Some(mut key) = self.vault_key.take() {
            key.zeroize();
        }
    }
}

impl Drop for AppSession {
    fn drop(&mut self) {
        self.revoke();
    }
}

pub fn read_disk_store(path: &Path) -> DiskStore {
    let Ok(raw) = fs::read_to_string(path) else {
        return DiskStore::default();
    };
    serde_json::from_str(&raw).unwrap_or_default()
}

pub fn write_disk_store(path: &Path, store: &DiskStore) -> Result<(), String> {
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent).map_err(|e| format!("Impossible de créer le dossier de données : {e}"))?;
    }
    let serialized = serde_json::to_string_pretty(store)
        .map_err(|e| format!("Erreur de sérialisation du coffre : {e}"))?;

    let tmp_path = path.with_extension("json.tmp");
    fs::write(&tmp_path, serialized)
        .map_err(|e| format!("Impossible d'écrire la sauvegarde du coffre : {e}"))?;

    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let _ = fs::set_permissions(&tmp_path, fs::Permissions::from_mode(0o600));
    }

    fs::rename(&tmp_path, path)
        .map_err(|e| format!("Impossible de finaliser la sauvegarde du coffre : {e}"))?;
    Ok(())
}

pub fn hash_master_password(password: &str) -> Result<String, String> {
    let salt = SaltString::generate(&mut argon2::password_hash::rand_core::OsRng);
    Argon2::default()
        .hash_password(password.as_bytes(), &salt)
        .map(|h| h.to_string())
        .map_err(|e| format!("Erreur de hachage du mot de passe : {e}"))
}

pub fn verify_master_password(password: &str, stored_hash: &str) -> bool {
    let Ok(parsed) = PasswordHash::new(stored_hash) else {
        return false;
    };
    Argon2::default()
        .verify_password(password.as_bytes(), &parsed)
        .is_ok()
}

pub fn generate_vault_salt() -> String {
    let mut salt = [0u8; 16];
    OsRng.fill_bytes(&mut salt);
    B64.encode(salt)
}

pub fn derive_vault_key(password: &str, salt_b64: &str) -> Result<[u8; 32], String> {
    let salt = B64
        .decode(salt_b64)
        .map_err(|_| "Sel cryptographique du coffre invalide.".to_string())?;
    let mut out = [0u8; 32];
    Argon2::default()
        .hash_password_into(password.as_bytes(), &salt, &mut out)
        .map_err(|e| format!("Impossible de dériver la clé AES-256 : {e}"))?;
    Ok(out)
}

pub(crate) fn encrypt_secret_value(plaintext: &str, key: &[u8; 32]) -> Result<String, String> {
    if plaintext.is_empty() || plaintext.starts_with(ENVELOPE_PREFIX) {
        return Ok(plaintext.to_string());
    }
    let cipher = Aes256Gcm::new_from_slice(key).map_err(|_| "Clé AES invalide.".to_string())?;
    let mut nonce_bytes = [0u8; 12];
    OsRng.fill_bytes(&mut nonce_bytes);
    let nonce = Nonce::from_slice(&nonce_bytes);
    let ciphertext = cipher
        .encrypt(nonce, plaintext.as_bytes())
        .map_err(|_| "Échec du chiffrement AES-256-GCM.".to_string())?;
    Ok(format!(
        "{ENVELOPE_PREFIX}{}:{}",
        B64.encode(nonce_bytes),
        B64.encode(ciphertext)
    ))
}

pub(crate) fn decrypt_secret_value(raw: &str, key: &[u8; 32]) -> String {
    let Some(rest) = raw.strip_prefix(ENVELOPE_PREFIX) else {
        return raw.to_string();
    };
    let Some((nonce_b64, cipher_b64)) = rest.split_once(':') else {
        return String::new();
    };
    let (Ok(nonce_bytes), Ok(ciphertext)) = (B64.decode(nonce_b64), B64.decode(cipher_b64)) else {
        return String::new();
    };
    if nonce_bytes.len() != 12 {
        return String::new();
    }
    let Ok(cipher) = Aes256Gcm::new_from_slice(key) else {
        return String::new();
    };
    match cipher.decrypt(Nonce::from_slice(&nonce_bytes), ciphertext.as_ref()) {
        Ok(plain) => String::from_utf8(plain).unwrap_or_default(),
        Err(_) => String::new(),
    }
}

pub fn encrypt_state_env_secrets(mut state: Value, key: &[u8; 32]) -> Result<Value, String> {
    if let Some(env_arr) = state.get_mut("envVars").and_then(Value::as_array_mut) {
        for item in env_arr {
            if let Some(obj) = item.as_object_mut() {
                if let Some(val_str) = obj.get("value").and_then(Value::as_str).map(str::to_string) {
                    if !val_str.is_empty() {
                        let enc = encrypt_secret_value(&val_str, key)?;
                        obj.insert("value".to_string(), Value::String(enc));
                    }
                }
            }
        }
    }
    Ok(state)
}

pub fn decrypt_state_env_secrets(mut state: Value, key: &[u8; 32]) -> Value {
    if let Some(env_arr) = state.get_mut("envVars").and_then(Value::as_array_mut) {
        for item in env_arr {
            if let Some(obj) = item.as_object_mut() {
                if let Some(val_str) = obj.get("value").and_then(Value::as_str).map(str::to_string) {
                    if val_str.starts_with(ENVELOPE_PREFIX) {
                        let plain = decrypt_secret_value(&val_str, key);
                        obj.insert("value".to_string(), Value::String(plain));
                    }
                }
            }
        }
    }
    state
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn hashes_and_verifies_master_password_with_argon2id() {
        let hash = hash_master_password("MonorityVault#2026").expect("hash ok");
        assert!(verify_master_password("MonorityVault#2026", &hash));
        assert!(!verify_master_password("WrongPassword", &hash));
    }

    #[test]
    fn encrypts_and_decrypts_state_env_secrets_and_rejects_wrong_key() {
        let salt = generate_vault_salt();
        let key = derive_vault_key("MonorityVault#2026", &salt).expect("derive ok");
        let wrong_key = derive_vault_key("OtherPassword#2026", &salt).expect("derive ok");

        let raw_state = json!({
            "envVars": [
                { "id": "1", "key": "API_SECRET", "value": "top-secret-token" },
                { "id": "2", "key": "EMPTY_VAR", "value": "" }
            ]
        });

        let encrypted = encrypt_state_env_secrets(raw_state, &key).expect("encrypt ok");
        let enc_val = encrypted["envVars"][0]["value"].as_str().unwrap();
        assert!(enc_val.starts_with(ENVELOPE_PREFIX));
        assert_eq!(encrypted["envVars"][1]["value"].as_str().unwrap(), "");

        let decrypted = decrypt_state_env_secrets(encrypted.clone(), &key);
        assert_eq!(decrypted["envVars"][0]["value"].as_str().unwrap(), "top-secret-token");

        let wrong_dec = decrypt_state_env_secrets(encrypted, &wrong_key);
        assert_eq!(wrong_dec["envVars"][0]["value"].as_str().unwrap(), "");
    }

    #[test]
    fn manages_session_tokens_revocation_and_rate_limit() {
        let mut session = AppSession::new(PathBuf::from("test-store.json"));
        let key = [7u8; 32];
        let (token, _) = session.issue_session(key);

        assert!(session.verify_token(Some(&token)));
        assert!(!session.verify_token(Some("invalid-token")));
        assert_eq!(session.require_vault_key(Some(&token)).unwrap(), key);

        session.revoke();
        assert!(!session.verify_token(Some(&token)));
        assert!(session.require_vault_key(Some(&token)).is_err());

        for _ in 0..MAX_LOGIN_ATTEMPTS {
            assert!(session.check_rate_limit());
            session.record_failed_attempt();
        }
        assert!(!session.check_rate_limit());
        session.clear_failed_attempts();
        assert!(session.check_rate_limit());
    }

    #[test]
    fn encrypts_and_decrypts_github_token_with_aes_gcm() {
        let salt = generate_vault_salt();
        let key = derive_vault_key("MonorityVault#2026", &salt).expect("derive ok");
        let wrong_key = derive_vault_key("WrongVault#2026", &salt).expect("derive ok");

        let sample = "test_fixture_token_0123456789_example";
        let encrypted = encrypt_secret_value(sample, &key).expect("encrypt ok");
        assert!(encrypted.starts_with(ENVELOPE_PREFIX));
        assert!(!encrypted.contains(sample));

        assert_eq!(decrypt_secret_value(&encrypted, &key), sample);
        assert_eq!(decrypt_secret_value(&encrypted, &wrong_key), "");
    }
}
