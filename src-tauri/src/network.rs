use std::collections::HashMap;
use std::net::{IpAddr, Ipv4Addr, Ipv6Addr, SocketAddr};
use std::sync::Arc;
use std::time::{Duration, Instant};

use chrono::Utc;
use reqwest::header::{HeaderMap, HeaderName, HeaderValue};
use reqwest::redirect::Policy;
use reqwest::{Client, Method};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use tokio::net::{lookup_host, TcpStream};
use tokio::time::timeout;
use tokio_rustls::TlsConnector;
use url::Url;
use x509_parser::prelude::{FromDer, X509Certificate};

const MAX_REDIRECTS: usize = 5;
const MAX_BODY_BYTES: usize = 48 * 1024;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RedirectHop {
    pub url: String,
    pub status: u16,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UptimeProbeResult {
    pub checked_at: String,
    pub ok: bool,
    pub status_code: u16,
    pub latency_ms: u64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub final_url: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct HttpTestResult {
    pub status: u16,
    pub status_text: String,
    pub latency_ms: u64,
    pub final_url: String,
    pub redirects: Vec<RedirectHop>,
    pub headers: HashMap<String, String>,
    pub body_preview: String,
    pub truncated: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DomainDnsReport {
    pub a: Vec<String>,
    pub aaaa: Vec<String>,
    pub cname: Vec<String>,
    pub mx: Vec<String>,
    pub ns: Vec<String>,
    pub txt: Vec<String>,
    pub has_spf: bool,
    pub has_dmarc: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DomainTlsReport {
    pub valid: bool,
    pub authorized: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub subject: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub issuer: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub valid_from: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub valid_to: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub days_remaining: Option<i64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub protocol: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub san: Option<Vec<String>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SecurityHeadersReport {
    pub hsts: bool,
    pub csp: bool,
    pub x_content_type_options: bool,
    pub x_frame_options: bool,
    pub referrer_policy: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DomainHttpReport {
    pub ok: bool,
    pub status_code: u16,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub final_url: Option<String>,
    pub latency_ms: u64,
    pub redirects: Vec<RedirectHop>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub server_header: Option<String>,
    pub security_headers: SecurityHeadersReport,
    pub security_score: u32,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DomainRdapReport {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub registrar: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub registered_at: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub expires_at: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub days_until_expiry: Option<i64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub status: Option<Vec<String>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DomainScanReport {
    pub domain: String,
    pub apex_domain: String,
    pub scanned_at: String,
    pub dns: DomainDnsReport,
    pub tls: DomainTlsReport,
    pub http: DomainHttpReport,
    pub rdap: DomainRdapReport,
}

fn is_private_or_loopback_v4(ip: Ipv4Addr) -> bool {
    let o = ip.octets();
    ip.is_loopback()
        || ip.is_private()
        || ip.is_link_local()
        || ip.is_unspecified()
        || ip.is_broadcast()
        || ip.is_multicast()
        || (o[0] == 100 && (o[1] & 0b1100_0000) == 64) // CGNAT 100.64.0.0/10
        || (o[0] == 192 && o[1] == 0 && o[2] == 0)
        || (o[0] == 198 && (o[1] == 18 || o[1] == 19))
}

fn is_private_or_loopback_v6(ip: Ipv6Addr) -> bool {
    if let Some(v4) = ip.to_ipv4_mapped() {
        return is_private_or_loopback_v4(v4);
    }
    let segs = ip.segments();
    let seg0 = segs[0];
    // NAT64 well-known prefix (64:ff9b::/96) embeds an IPv4 in segs[6..=7]
    if segs[0] == 0x0064 && segs[1] == 0xff9b && segs[2] == 0 && segs[3] == 0 && segs[4] == 0 && segs[5] == 0 {
        let embedded = Ipv4Addr::new(
            (segs[6] >> 8) as u8,
            (segs[6] & 0xff) as u8,
            (segs[7] >> 8) as u8,
            (segs[7] & 0xff) as u8,
        );
        return is_private_or_loopback_v4(embedded);
    }
    // IPv4-translated (::ffff:0:0:0/96)
    if segs[0] == 0 && segs[1] == 0 && segs[2] == 0 && segs[3] == 0 && segs[4] == 0xffff && segs[5] == 0 {
        let embedded = Ipv4Addr::new(
            (segs[6] >> 8) as u8,
            (segs[6] & 0xff) as u8,
            (segs[7] >> 8) as u8,
            (segs[7] & 0xff) as u8,
        );
        return is_private_or_loopback_v4(embedded);
    }
    ip.is_loopback()
        || ip.is_unspecified()
        || ip.is_multicast()
        || (segs[0] == 0x0100 && segs[1] == 0 && segs[2] == 0 && segs[3] == 0) // 100::/64 discard
        || (segs[0] == 0x2001 && segs[1] == 0x0db8) // 2001:db8::/32 documentation
        || (seg0 & 0xfe00) == 0xfc00 // fc00::/7 ULA
        || (seg0 & 0xffc0) == 0xfe80 // fe80::/10 link-local
}

fn is_blocked_ip(ip: IpAddr) -> bool {
    match ip {
        IpAddr::V4(v4) => is_private_or_loopback_v4(v4),
        IpAddr::V6(v6) => is_private_or_loopback_v6(v6),
    }
}

async fn validate_public_url(raw_url: &str) -> Result<(Url, Vec<SocketAddr>), String> {
    let parsed = Url::parse(raw_url.trim()).map_err(|_| "URL invalide.".to_string())?;
    if parsed.scheme() != "http" && parsed.scheme() != "https" {
        return Err("Seuls les protocoles http:// et https:// sont autorisés.".to_string());
    }
    if !parsed.username().is_empty() || parsed.password().is_some() {
        return Err("Les identifiants intégrés dans l'URL ne sont pas autorisés.".to_string());
    }
    let host = parsed
        .host_str()
        .ok_or_else(|| "Nom d'hôte manquant dans l'URL.".to_string())?
        .to_ascii_lowercase();

    if host == "localhost" || host.ends_with(".localhost") || host.ends_with(".local") || host.ends_with(".internal") {
        return Err("Les hôtes locaux/internes sont bloqués pour le scan distant.".to_string());
    }

    let port = parsed.port_or_known_default().unwrap_or(443);

    if let Ok(ip) = host.trim_matches(|c| c == '[' || c == ']').parse::<IpAddr>() {
        if is_blocked_ip(ip) {
            return Err("Les adresses IP privées ou locales sont bloquées.".to_string());
        }
        return Ok((parsed, vec![SocketAddr::new(ip, port)]));
    }

    let addrs = timeout(Duration::from_secs(4), lookup_host((host.as_str(), port)))
        .await
        .map_err(|_| "Délai DNS dépassé.".to_string())?
        .map_err(|_| format!("Impossible de résoudre l'hôte {host}."))?;

    let mut validated_addrs: Vec<SocketAddr> = Vec::new();
    for addr in addrs {
        if is_blocked_ip(addr.ip()) {
            return Err("L'hôte résout vers une adresse privée ou locale (bloqué).".to_string());
        }
        validated_addrs.push(addr);
    }
    if validated_addrs.is_empty() {
        return Err(format!("Aucune adresse IP trouvée pour {host}."));
    }

    Ok((parsed, validated_addrs))
}

fn build_pinned_no_redirect_client(
    url: &Url,
    pinned_addrs: &[SocketAddr],
    timeout_ms: u64,
) -> Result<Client, String> {
    let mut builder = Client::builder()
        .redirect(Policy::none())
        .timeout(Duration::from_millis(timeout_ms))
        .user_agent("MonorityHub/1.0 (+https://monority.dev)");

    if let Some(host) = url.host_str() {
        let bare = host.trim_matches(|c| c == '[' || c == ']');
        if bare.parse::<IpAddr>().is_err() && !pinned_addrs.is_empty() {
            builder = builder.resolve_to_addrs(host, pinned_addrs);
        }
    }

    builder
        .build()
        .map_err(|e| format!("Erreur client HTTP : {e}"))
}

struct SafeFetchResponse {
    status: u16,
    status_text: String,
    latency_ms: u64,
    final_url: String,
    redirects: Vec<RedirectHop>,
    headers: HashMap<String, String>,
    body_bytes: Vec<u8>,
}

async fn safe_fetch_with_redirects(
    raw_url: &str,
    method: Method,
    custom_headers: &HashMap<String, String>,
    body: Option<String>,
    timeout_ms: u64,
) -> Result<SafeFetchResponse, String> {
    let started = Instant::now();
    let (mut current_url, mut current_addrs) = validate_public_url(raw_url).await?;
    let mut current_method = method;
    let mut current_body = body;
    let mut active_headers = custom_headers.clone();
    let mut redirects: Vec<RedirectHop> = Vec::new();

    for hop in 0..=MAX_REDIRECTS {
        let client = build_pinned_no_redirect_client(&current_url, &current_addrs, timeout_ms)?;
        let mut hmap = HeaderMap::new();
        for (k, v) in &active_headers {
            if k.eq_ignore_ascii_case("host") {
                continue;
            }
            if let (Ok(name), Ok(val)) = (
                HeaderName::from_bytes(k.as_bytes()),
                HeaderValue::from_str(&v.chars().take(1024).collect::<String>()),
            ) {
                hmap.insert(name, val);
            }
        }

        let mut req = client.request(current_method.clone(), current_url.clone()).headers(hmap);
        if let Some(ref b) = current_body {
            if current_method != Method::GET && current_method != Method::HEAD {
                req = req.body(b.clone());
            }
        }

        let mut resp = req
            .send()
            .await
            .map_err(|e| format!("Échec de connexion : {e}"))?;

        let status = resp.status().as_u16();
        let status_text = resp.status().canonical_reason().unwrap_or("").to_string();

        if (300..400).contains(&status) {
            if let Some(loc) = resp.headers().get("location").and_then(|v| v.to_str().ok()) {
                if hop == MAX_REDIRECTS {
                    return Err("Trop de redirections HTTP.".to_string());
                }
                let next_url = current_url
                    .join(loc)
                    .map_err(|_| "Redirection HTTP invalide.".to_string())?;
                let (validated, next_addrs) = validate_public_url(next_url.as_str()).await?;
                let same_origin = current_url.scheme() == validated.scheme()
                    && current_url.host_str() == validated.host_str()
                    && current_url.port_or_known_default() == validated.port_or_known_default();
                if !same_origin {
                    active_headers.retain(|k, _| {
                        !k.eq_ignore_ascii_case("authorization")
                            && !k.eq_ignore_ascii_case("cookie")
                            && !k.eq_ignore_ascii_case("proxy-authorization")
                    });
                }
                redirects.push(RedirectHop {
                    url: validated.to_string(),
                    status,
                });
                current_url = validated;
                current_addrs = next_addrs;
                if status == 301 || status == 302 || status == 303 {
                    if current_method != Method::HEAD {
                        current_method = Method::GET;
                        current_body = None;
                    }
                }
                continue;
            }
        }

        let mut headers_out = HashMap::new();
        for (k, v) in resp.headers() {
            if let Ok(s) = v.to_str() {
                headers_out.insert(k.as_str().to_ascii_lowercase(), s.to_string());
            }
        }

        let mut body_bytes = Vec::new();
        if current_method != Method::HEAD {
            let cap = MAX_BODY_BYTES + 1;
            while let Ok(Some(chunk)) = resp.chunk().await {
                let remaining = cap.saturating_sub(body_bytes.len());
                if remaining == 0 {
                    break;
                }
                let take = remaining.min(chunk.len());
                body_bytes.extend_from_slice(&chunk[..take]);
                if body_bytes.len() >= cap {
                    break;
                }
            }
        }

        return Ok(SafeFetchResponse {
            status,
            status_text,
            latency_ms: started.elapsed().as_millis() as u64,
            final_url: current_url.to_string(),
            redirects,
            headers: headers_out,
            body_bytes,
        });
    }

    Err("Trop de redirections HTTP.".to_string())
}

pub async fn probe_uptime(target_url: &str) -> UptimeProbeResult {
    let checked_at = Utc::now().to_rfc3339();
    match safe_fetch_with_redirects(target_url, Method::GET, &HashMap::new(), None, 6500).await {
        Ok(res) => UptimeProbeResult {
            checked_at,
            ok: res.status >= 200 && res.status < 400,
            status_code: res.status,
            latency_ms: res.latency_ms,
            final_url: Some(res.final_url),
            error: None,
        },
        Err(err) => UptimeProbeResult {
            checked_at,
            ok: false,
            status_code: 0,
            latency_ms: 0,
            final_url: None,
            error: Some(err),
        },
    }
}

pub async fn run_http_test(
    raw_method: &str,
    raw_url: &str,
    headers: HashMap<String, String>,
    body: Option<String>,
) -> Result<HttpTestResult, String> {
    let method = match raw_method.to_ascii_uppercase().as_str() {
        "GET" => Method::GET,
        "HEAD" => Method::HEAD,
        "POST" => Method::POST,
        "PUT" => Method::PUT,
        "PATCH" => Method::PATCH,
        "DELETE" => Method::DELETE,
        _ => return Err("Méthode HTTP non supportée.".to_string()),
    };

    let limited_body = body.map(|b| b.chars().take(64 * 1024).collect());
    let res = safe_fetch_with_redirects(raw_url, method, &headers, limited_body, 8000).await?;

    let truncated = res.body_bytes.len() > MAX_BODY_BYTES;
    let slice = if truncated {
        &res.body_bytes[..MAX_BODY_BYTES]
    } else {
        &res.body_bytes
    };
    let body_preview = String::from_utf8_lossy(slice).to_string();

    Ok(HttpTestResult {
        status: res.status,
        status_text: res.status_text,
        latency_ms: res.latency_ms,
        final_url: res.final_url,
        redirects: res.redirects,
        headers: res.headers,
        body_preview,
        truncated,
    })
}

fn sanitize_domain(raw: &str) -> Result<String, String> {
    let cleaned = raw
        .trim()
        .trim_start_matches("https://")
        .trim_start_matches("http://")
        .split('/')
        .next()
        .unwrap_or("")
        .split(':')
        .next()
        .unwrap_or("")
        .trim_end_matches('.')
        .to_ascii_lowercase();

    if cleaned.is_empty()
        || cleaned.len() > 253
        || !cleaned.contains('.')
        || !cleaned
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'.' || b == b'-')
    {
        return Err("Nom de domaine invalide.".to_string());
    }
    Ok(cleaned)
}

fn extract_apex_domain(domain: &str) -> String {
    let parts: Vec<&str> = domain.split('.').collect();
    if parts.len() <= 2 {
        domain.to_string()
    } else {
        format!("{}.{}", parts[parts.len() - 2], parts[parts.len() - 1])
    }
}

#[derive(Deserialize)]
struct DohResponse {
    #[serde(rename = "Answer")]
    answer: Option<Vec<DohAnswer>>,
}

#[derive(Deserialize)]
struct DohAnswer {
    data: String,
}

async fn query_doh(client: &Client, domain: &str, record_type: &str) -> Vec<String> {
    let url = format!("https://dns.google/resolve?name={domain}&type={record_type}");
    let Ok(resp) = client.get(&url).send().await else {
        return Vec::new();
    };
    let Ok(parsed) = resp.json::<DohResponse>().await else {
        return Vec::new();
    };
    parsed
        .answer
        .unwrap_or_default()
        .into_iter()
        .map(|a| a.data.trim_matches('"').trim_end_matches('.').to_string())
        .collect()
}

async fn inspect_tls_cert(domain: &str, validated_addr: SocketAddr) -> DomainTlsReport {
    let mut root_store = rustls::RootCertStore::empty();
    root_store.extend(webpki_roots::TLS_SERVER_ROOTS.iter().cloned());

    #[allow(deprecated)]
    let crypto_provider = Arc::new(rustls::crypto::ring::default_provider());
    let Ok(builder) = rustls::ClientConfig::builder_with_provider(crypto_provider)
        .with_safe_default_protocol_versions()
    else {
        return DomainTlsReport {
            valid: false,
            authorized: false,
            subject: None,
            issuer: None,
            valid_from: None,
            valid_to: None,
            days_remaining: None,
            protocol: None,
            san: None,
            error: Some("Initialisation TLS impossible.".to_string()),
        };
    };

    let config = builder.with_root_certificates(root_store).with_no_client_auth();
    let connector = TlsConnector::from(Arc::new(config));

    let Ok(server_name) = rustls::pki_types::ServerName::try_from(domain.to_string()) else {
        return DomainTlsReport {
            valid: false,
            authorized: false,
            subject: None,
            issuer: None,
            valid_from: None,
            valid_to: None,
            days_remaining: None,
            protocol: None,
            san: None,
            error: Some("Nom SNI invalide.".to_string()),
        };
    };

    let tcp = match timeout(Duration::from_secs(6), TcpStream::connect(validated_addr)).await {
        Ok(Ok(s)) => s,
        _ => {
            return DomainTlsReport {
                valid: false,
                authorized: false,
                subject: None,
                issuer: None,
                valid_from: None,
                valid_to: None,
                days_remaining: None,
                protocol: None,
                san: None,
                error: Some("Port 443 injoignable.".to_string()),
            };
        }
    };

    let tls = match timeout(Duration::from_secs(6), connector.connect(server_name, tcp)).await {
        Ok(Ok(s)) => s,
        Ok(Err(e)) => {
            return DomainTlsReport {
                valid: false,
                authorized: false,
                subject: None,
                issuer: None,
                valid_from: None,
                valid_to: None,
                days_remaining: None,
                protocol: None,
                san: None,
                error: Some(format!("Erreur TLS : {e}")),
            };
        }
        Err(_) => {
            return DomainTlsReport {
                valid: false,
                authorized: false,
                subject: None,
                issuer: None,
                valid_from: None,
                valid_to: None,
                days_remaining: None,
                protocol: None,
                san: None,
                error: Some("Délai TLS dépassé.".to_string()),
            };
        }
    };

    let (_, conn) = tls.get_ref();
    let protocol = conn.protocol_version().map(|v| format!("{v:?}"));

    let Some(leaf) = conn.peer_certificates().and_then(|c| c.first()) else {
        return DomainTlsReport {
            valid: false,
            authorized: false,
            subject: None,
            issuer: None,
            valid_from: None,
            valid_to: None,
            days_remaining: None,
            protocol,
            san: None,
            error: Some("Aucun certificat retourné.".to_string()),
        };
    };

    let Ok((_, cert)) = X509Certificate::from_der(leaf.as_ref()) else {
        return DomainTlsReport {
            valid: true,
            authorized: true,
            subject: None,
            issuer: None,
            valid_from: None,
            valid_to: None,
            days_remaining: None,
            protocol,
            san: None,
            error: None,
        };
    };

    let not_before_ts = cert.validity().not_before.timestamp();
    let not_after_ts = cert.validity().not_after.timestamp();
    let now_ts = Utc::now().timestamp();
    let days_remaining = (not_after_ts - now_ts) / 86_400;

    let valid_from = chrono::DateTime::from_timestamp(not_before_ts, 0).map(|d| d.to_rfc3339());
    let valid_to = chrono::DateTime::from_timestamp(not_after_ts, 0).map(|d| d.to_rfc3339());
    let subject = cert
        .subject()
        .iter_common_name()
        .next()
        .and_then(|cn| cn.as_str().ok())
        .map(str::to_string)
        .or_else(|| Some(cert.subject().to_string()));
    let issuer = cert
        .issuer()
        .iter_organization()
        .next()
        .or_else(|| cert.issuer().iter_common_name().next())
        .and_then(|o| o.as_str().ok())
        .map(str::to_string)
        .or_else(|| Some(cert.issuer().to_string()));

    let san = cert
        .subject_alternative_name()
        .ok()
        .flatten()
        .map(|ext| {
            ext.value
                .general_names
                .iter()
                .filter_map(|gn| match gn {
                    x509_parser::extensions::GeneralName::DNSName(d) => Some((*d).to_string()),
                    _ => None,
                })
                .take(12)
                .collect::<Vec<_>>()
        });

    DomainTlsReport {
        valid: days_remaining >= 0,
        authorized: true,
        subject,
        issuer,
        valid_from,
        valid_to,
        days_remaining: Some(days_remaining),
        protocol,
        san,
        error: None,
    }
}

async fn query_rdap(client: &Client, apex: &str) -> DomainRdapReport {
    let url = format!("https://rdap.org/domain/{apex}");
    let Ok(resp) = client.get(&url).send().await else {
        return DomainRdapReport {
            registrar: None,
            registered_at: None,
            expires_at: None,
            days_until_expiry: None,
            status: None,
            error: Some("RDAP indisponible.".to_string()),
        };
    };
    if !resp.status().is_success() {
        return DomainRdapReport {
            registrar: None,
            registered_at: None,
            expires_at: None,
            days_until_expiry: None,
            status: None,
            error: Some(format!("RDAP HTTP {}", resp.status().as_u16())),
        };
    }
    let Ok(json) = resp.json::<Value>().await else {
        return DomainRdapReport {
            registrar: None,
            registered_at: None,
            expires_at: None,
            days_until_expiry: None,
            status: None,
            error: Some("Réponse RDAP invalide.".to_string()),
        };
    };

    let mut registered_at = None;
    let mut expires_at = None;
    if let Some(events) = json.get("events").and_then(Value::as_array) {
        for ev in events {
            let action = ev.get("eventAction").and_then(Value::as_str).unwrap_or("");
            let date = ev.get("eventDate").and_then(Value::as_str).map(str::to_string);
            if action == "registration" {
                registered_at = date;
            } else if action == "expiration" {
                expires_at = date;
            }
        }
    }

    let days_until_expiry = expires_at.as_deref().and_then(|d| {
        chrono::DateTime::parse_from_rfc3339(d)
            .ok()
            .map(|dt| (dt.timestamp() - Utc::now().timestamp()) / 86_400)
    });

    let mut registrar = None;
    if let Some(entities) = json.get("entities").and_then(Value::as_array) {
        for ent in entities {
            let is_registrar = ent
                .get("roles")
                .and_then(Value::as_array)
                .map(|r| r.iter().any(|x| x.as_str() == Some("registrar")))
                .unwrap_or(false);
            if is_registrar {
                if let Some(vcard) = ent
                    .get("vcardArray")
                    .and_then(Value::as_array)
                    .and_then(|a| a.get(1))
                    .and_then(Value::as_array)
                {
                    for field in vcard {
                        if field.get(0).and_then(Value::as_str) == Some("fn") {
                            registrar = field.get(3).and_then(Value::as_str).map(str::to_string);
                        }
                    }
                }
            }
        }
    }

    let status = json.get("status").and_then(Value::as_array).map(|arr| {
        arr.iter()
            .filter_map(Value::as_str)
            .map(str::to_string)
            .collect::<Vec<_>>()
    });

    let expires_short = expires_at.as_deref().map(|d| d.chars().take(10).collect::<String>());

    DomainRdapReport {
        registrar,
        registered_at,
        expires_at: expires_short,
        days_until_expiry,
        status,
        error: None,
    }
}

pub async fn run_full_domain_scan(raw_domain: &str) -> Result<DomainScanReport, String> {
    let domain = sanitize_domain(raw_domain)?;
    let apex = extract_apex_domain(&domain);
    let target_url = format!("https://{domain}");

    // Ensure domain resolves to a public IP before probing and reuse the validated address for TLS
    let (_, validated_addrs) = validate_public_url(&target_url).await?;
    let validated_addr = validated_addrs[0];

    let helper_client = Client::builder()
        .timeout(Duration::from_secs(6))
        .user_agent("MonorityHub/1.0 (+https://monority.dev)")
        .build()
        .map_err(|e| format!("Erreur client réseau : {e}"))?;

    let dmarc_host = format!("_dmarc.{apex}");
    let empty_headers: HashMap<String, String> = HashMap::new();

    let (a, aaaa, cname, mx, ns, txt, dmarc_txt, tls, http_res, rdap) = tokio::join!(
        query_doh(&helper_client, &domain, "A"),
        query_doh(&helper_client, &domain, "AAAA"),
        query_doh(&helper_client, &domain, "CNAME"),
        query_doh(&helper_client, &apex, "MX"),
        query_doh(&helper_client, &apex, "NS"),
        query_doh(&helper_client, &apex, "TXT"),
        query_doh(&helper_client, &dmarc_host, "TXT"),
        inspect_tls_cert(&domain, validated_addr),
        safe_fetch_with_redirects(&target_url, Method::GET, &empty_headers, None, 6500),
        query_rdap(&helper_client, &apex),
    );

    let has_spf = txt.iter().any(|t| t.to_ascii_lowercase().contains("v=spf1"));
    let has_dmarc = dmarc_txt
        .iter()
        .any(|t| t.to_ascii_lowercase().contains("v=dmarc1"));

    let http = match http_res {
        Ok(res) => {
            let sec = SecurityHeadersReport {
                hsts: res.headers.contains_key("strict-transport-security"),
                csp: res.headers.contains_key("content-security-policy"),
                x_content_type_options: res.headers.contains_key("x-content-type-options"),
                x_frame_options: res.headers.contains_key("x-frame-options"),
                referrer_policy: res.headers.contains_key("referrer-policy"),
            };
            let score = [
                sec.hsts,
                sec.csp,
                sec.x_content_type_options,
                sec.x_frame_options,
                sec.referrer_policy,
            ]
            .into_iter()
            .filter(|&present| present)
            .count() as u32;

            DomainHttpReport {
                ok: res.status >= 200 && res.status < 400,
                status_code: res.status,
                final_url: Some(res.final_url),
                latency_ms: res.latency_ms,
                redirects: res.redirects,
                server_header: res.headers.get("server").cloned(),
                security_headers: sec,
                security_score: score,
                error: None,
            }
        }
        Err(err) => DomainHttpReport {
            ok: false,
            status_code: 0,
            final_url: None,
            latency_ms: 0,
            redirects: vec![],
            server_header: None,
            security_headers: SecurityHeadersReport {
                hsts: false,
                csp: false,
                x_content_type_options: false,
                x_frame_options: false,
                referrer_policy: false,
            },
            security_score: 0,
            error: Some(err),
        },
    };

    Ok(DomainScanReport {
        domain,
        apex_domain: apex,
        scanned_at: Utc::now().to_rfc3339(),
        dns: DomainDnsReport {
            a,
            aaaa,
            cname,
            mx,
            ns,
            txt,
            has_spf,
            has_dmarc,
        },
        tls,
        http,
        rdap,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn blocks_private_and_reserved_ipv4_and_allows_public() {
        let blocked = [
            "0.0.0.0",
            "10.0.0.1",
            "100.64.0.1",
            "127.0.0.1",
            "169.254.169.254",
            "172.16.0.1",
            "192.168.1.1",
            "198.18.0.1",
            "224.0.0.1",
        ];
        for raw in blocked {
            let ip: IpAddr = raw.parse().expect("valid ipv4");
            assert!(is_blocked_ip(ip), "expected {raw} to be blocked");
        }

        let allowed = ["1.1.1.1", "8.8.8.8", "93.184.216.34", "172.32.0.1"];
        for raw in allowed {
            let ip: IpAddr = raw.parse().expect("valid ipv4");
            assert!(!is_blocked_ip(ip), "expected {raw} to be allowed");
        }
    }

    #[test]
    fn blocks_private_mapped_translated_and_nat64_ipv6() {
        let blocked = [
            "::",
            "::1",
            "0:0:0:0:0:0:0:1",
            "::ffff:127.0.0.1",
            "::ffff:7f00:1",
            "::ffff:0:10.0.0.1",
            "64:ff9b::127.0.0.1",
            "64:ff9b::a9fe:a9fe",
            "100::1",
            "2001:db8::1",
            "fc00::1",
            "fe80::1",
            "ff02::1",
        ];
        for raw in blocked {
            let ip: IpAddr = raw.parse().expect("valid ipv6");
            assert!(is_blocked_ip(ip), "expected {raw} to be blocked");
        }

        let allowed = ["2606:4700:4700::1111", "2001:4860:4860::8888", "::ffff:1.1.1.1"];
        for raw in allowed {
            let ip: IpAddr = raw.parse().expect("valid ipv6");
            assert!(!is_blocked_ip(ip), "expected {raw} to be allowed");
        }
    }

    #[test]
    fn sanitizes_domains_and_extracts_apex() {
        assert_eq!(sanitize_domain("https://App.Monority.Dev/test").unwrap(), "app.monority.dev");
        assert_eq!(extract_apex_domain("mory.monority.dev"), "monority.dev");
        assert!(sanitize_domain("localhost").is_err());
        assert!(sanitize_domain("bad domain!").is_err());
    }

    #[test]
    fn builds_pinned_http_client_for_validated_addresses() {
        let url = Url::parse("https://example.com/health").unwrap();
        let pinned = vec![SocketAddr::new(IpAddr::V4(Ipv4Addr::new(93, 184, 216, 34)), 443)];
        let client = build_pinned_no_redirect_client(&url, &pinned, 3000);
        assert!(client.is_ok());
    }
}
