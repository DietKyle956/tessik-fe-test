use std::env;
use std::fmt::Write as _;
use std::fs::{self, File, OpenOptions, TryLockError};
use std::io::{self, Read, Write};
use std::net::{TcpListener, TcpStream};
use std::path::{Path, PathBuf};
use std::process;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::thread;
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use base64::Engine as _;
use serde_json::{json, Value};
use sha1::{Digest, Sha1};

#[cfg(unix)]
use std::os::unix::fs::{DirBuilderExt, OpenOptionsExt, PermissionsExt};

const PROTOCOL_VERSION: &str = "1.0.0";
const RECORD_ID: &str = "0190d8f0-0000-7000-8000-000000000000";
const DEFAULT_HUB_NAME: &str = "Tessik";
const WS_GUID: &str = "258EAFA5-E914-47DA-95CA-C5AB0DC85B11";
const MAX_HEADER_BYTES: usize = 64 * 1024;
const MAX_BODY_BYTES: usize = 1024 * 1024;
const MAX_WS_PAYLOAD: usize = 1024 * 1024;
const ACCEPT_POLL_INTERVAL: Duration = Duration::from_millis(20);

static SHUTDOWN: AtomicBool = AtomicBool::new(false);
static TMP_COUNTER: AtomicU64 = AtomicU64::new(0);

struct AppState {
    port: u16,
    token: String,
    hub_name: Mutex<String>,
}

struct StateGuard {
    hub_path: PathBuf,
    _lock: File,
}

impl Drop for StateGuard {
    fn drop(&mut self) {
        let _ = fs::remove_file(&self.hub_path);
    }
}

struct HttpRequest {
    method: String,
    target: String,
    headers: Vec<(String, String)>,
    body: Vec<u8>,
}

struct WsFrame {
    fin: bool,
    opcode: u8,
    payload: Vec<u8>,
}

fn main() {
    if let Err(error) = run() {
        eprintln!("tessik-hub: {error}");
        process::exit(1);
    }
}

fn run() -> Result<(), Box<dyn std::error::Error>> {
    install_signal_handlers();
    let home = resolve_tessik_home().map_err(|message| {
        io::Error::new(io::ErrorKind::InvalidInput, message)
    })?;
    ensure_home_dir(&home)?;
    let lock = acquire_lock(&home)?;

    let listener = TcpListener::bind(("127.0.0.1", 0))?;
    let port = listener.local_addr()?.port();
    let token = generate_token()?;
    let hub_name = load_hub_name(&home);

    let hub_path = home.join("hub.json");
    let hub_config = json!({
        "baseUrl": format!("http://127.0.0.1:{port}"),
        "token": token,
    });
    let hub_bytes = serde_json::to_vec(&hub_config)?;
    atomic_write_file(&home, &hub_path, &hub_bytes)?;

    let _guard = StateGuard {
        hub_path,
        _lock: lock,
    };

    listener.set_nonblocking(true)?;
    let state = Arc::new(AppState {
        port,
        token,
        hub_name: Mutex::new(hub_name),
    });

    eprintln!("tessik-hub prototype listening on http://127.0.0.1:{port}");

    loop {
        if SHUTDOWN.load(Ordering::SeqCst) {
            break;
        }
        match listener.accept() {
            Ok((stream, _addr)) => {
                let state = Arc::clone(&state);
                if let Err(error) = thread::Builder::new()
                    .name("hub-connection".to_string())
                    .spawn(move || handle_connection(stream, state))
                {
                    eprintln!("tessik-hub: failed to spawn connection thread: {error}");
                }
            }
            Err(error) if error.kind() == io::ErrorKind::WouldBlock => {
                thread::sleep(ACCEPT_POLL_INTERVAL);
            }
            Err(error) if error.kind() == io::ErrorKind::Interrupted => continue,
            Err(error) => return Err(Box::new(error)),
        }
    }

    Ok(())
}

fn resolve_tessik_home() -> Result<PathBuf, String> {
    if let Some(value) = env::var_os("TESSIK_HOME") {
        if !value.is_empty() {
            return Ok(PathBuf::from(value));
        }
    }

    #[cfg(target_os = "linux")]
    {
        if let Some(value) = env::var_os("XDG_DATA_HOME") {
            if !value.is_empty() {
                return Ok(PathBuf::from(value).join("tessik"));
            }
        }
        if let Some(value) = env::var_os("HOME") {
            if !value.is_empty() {
                return Ok(PathBuf::from(value).join(".local/share/tessik"));
            }
        }
        Err("cannot resolve TESSIK_HOME: set TESSIK_HOME, XDG_DATA_HOME, or HOME".to_string())
    }

    #[cfg(target_os = "macos")]
    {
        if let Some(value) = env::var_os("HOME") {
            if !value.is_empty() {
                return Ok(PathBuf::from(value)
                    .join("Library")
                    .join("Application Support")
                    .join("tessik"));
            }
        }
        Err("cannot resolve TESSIK_HOME: set TESSIK_HOME or HOME".to_string())
    }

    #[cfg(windows)]
    {
        if let Some(value) = env::var_os("LOCALAPPDATA") {
            if !value.is_empty() {
                return Ok(PathBuf::from(value).join("tessik"));
            }
        }
        Err("cannot resolve TESSIK_HOME: set TESSIK_HOME or LOCALAPPDATA".to_string())
    }

    #[cfg(not(any(target_os = "linux", target_os = "macos", windows)))]
    {
        if let Some(value) = env::var_os("HOME") {
            if !value.is_empty() {
                return Ok(PathBuf::from(value).join(".local/share/tessik"));
            }
        }
        Err("cannot resolve TESSIK_HOME: set TESSIK_HOME or HOME".to_string())
    }
}

fn ensure_home_dir(home: &Path) -> io::Result<()> {
    #[cfg(unix)]
    {
        let mut builder = fs::DirBuilder::new();
        builder.recursive(true).mode(0o700);
        match builder.create(home) {
            Ok(()) => {}
            Err(error) if error.kind() == io::ErrorKind::AlreadyExists => {}
            Err(error) => return Err(error),
        }
        fs::set_permissions(home, fs::Permissions::from_mode(0o700))
    }

    #[cfg(not(unix))]
    {
        fs::create_dir_all(home)
    }
}

fn acquire_lock(home: &Path) -> io::Result<File> {
    let path = home.join("hub.lock");
    let mut options = OpenOptions::new();
    options.read(true).write(true).create(true);
    #[cfg(unix)]
    {
        options.mode(0o600);
    }
    let file = options.open(&path)?;
    #[cfg(unix)]
    {
        fs::set_permissions(&path, fs::Permissions::from_mode(0o600))?;
    }
    match file.try_lock() {
        Ok(()) => Ok(file),
        Err(TryLockError::WouldBlock) => Err(io::Error::new(
            io::ErrorKind::WouldBlock,
            "another tessik-hub sidecar is already running for this home",
        )),
        Err(TryLockError::Error(error)) => Err(error),
    }
}

fn atomic_write_file(home: &Path, dest: &Path, content: &[u8]) -> io::Result<()> {
    let counter = TMP_COUNTER.fetch_add(1, Ordering::Relaxed);
    let nanos = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|duration| duration.as_nanos())
        .unwrap_or(0);
    let tmp_path = home.join(format!(
        ".hub.json.tmp-{}-{}-{}",
        process::id(),
        nanos,
        counter
    ));

    let mut options = OpenOptions::new();
    options.write(true).create_new(true);
    #[cfg(unix)]
    {
        options.mode(0o600);
    }
    let mut file = match options.open(&tmp_path) {
        Ok(file) => file,
        Err(error) => return Err(error),
    };
    #[cfg(unix)]
    {
        if let Err(error) = fs::set_permissions(&tmp_path, fs::Permissions::from_mode(0o600)) {
            let _ = fs::remove_file(&tmp_path);
            return Err(error);
        }
    }
    if let Err(error) = file.write_all(content).and_then(|_| file.sync_all()) {
        let _ = fs::remove_file(&tmp_path);
        return Err(error);
    }
    drop(file);

    if let Err(error) = fs::rename(&tmp_path, dest) {
        let _ = fs::remove_file(&tmp_path);
        return Err(error);
    }
    Ok(())
}

fn generate_token() -> io::Result<String> {
    let mut bytes = [0u8; 32];
    getrandom::fill(&mut bytes)
        .map_err(|_| io::Error::other("failed to generate random token"))?;
    Ok(hex_encode(&bytes))
}

fn hex_encode(bytes: &[u8]) -> String {
    let mut output = String::with_capacity(bytes.len() * 2);
    for byte in bytes {
        let _ = write!(&mut output, "{byte:02x}");
    }
    output
}

fn random_uuid_v4() -> String {
    let mut bytes = [0u8; 16];
    if getrandom::fill(&mut bytes).is_err() {
        let nanos = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|duration| duration.as_nanos())
            .unwrap_or(0);
        let counter = TMP_COUNTER.fetch_add(1, Ordering::Relaxed) as u128;
        let mixed = nanos ^ (counter << 64) ^ ((process::id() as u128) << 32);
        bytes = mixed.to_le_bytes();
    }
    bytes[6] = (bytes[6] & 0x0f) | 0x40;
    bytes[8] = (bytes[8] & 0x3f) | 0x80;
    let hex = hex_encode(&bytes);
    format!(
        "{}-{}-{}-{}-{}",
        &hex[0..8],
        &hex[8..12],
        &hex[12..16],
        &hex[16..20],
        &hex[20..32]
    )
}

fn load_hub_name(home: &Path) -> String {
    let path = home.join("config.toml");
    let content = match fs::read_to_string(&path) {
        Ok(content) => content,
        Err(_) => return DEFAULT_HUB_NAME.to_string(),
    };
    for line in content.lines() {
        let line = line.trim();
        if line.is_empty() || line.starts_with('#') {
            continue;
        }
        let Some((key, value)) = line.split_once('=') else {
            continue;
        };
        if key.trim() != "hub_name" {
            continue;
        }
        let value = value.trim();
        let Some(rest) = value.strip_prefix('"') else {
            continue;
        };
        let Some(end) = rest.find('"') else {
            continue;
        };
        let candidate = &rest[..end];
        let trailing = rest[end + 1..].trim();
        if !trailing.is_empty() && !trailing.starts_with('#') {
            continue;
        }
        if candidate.trim().is_empty()
            || candidate.contains('\\')
            || candidate.chars().any(|character| character.is_control())
        {
            continue;
        }
        return candidate.to_string();
    }
    DEFAULT_HUB_NAME.to_string()
}

#[cfg(unix)]
extern "C" fn handle_signal(_signal: libc::c_int) {
    SHUTDOWN.store(true, Ordering::SeqCst);
}

#[cfg(unix)]
fn install_signal_handlers() {
    unsafe {
        libc::signal(
            libc::SIGTERM,
            handle_signal as *const () as libc::sighandler_t,
        );
        libc::signal(
            libc::SIGINT,
            handle_signal as *const () as libc::sighandler_t,
        );
    }
}

#[cfg(not(unix))]
fn install_signal_handlers() {}

fn handle_connection(mut stream: TcpStream, state: Arc<AppState>) {
    let _ = stream.set_read_timeout(Some(Duration::from_secs(15)));
    let _ = stream.set_write_timeout(Some(Duration::from_secs(15)));

    let request = match read_http_request(&mut stream) {
        Ok(Some(request)) => request,
        Ok(None) => return,
        Err(_) => {
            let body = error_body("invalid_command", "malformed request", false);
            let _ = write_http_response(&mut stream, 400, "Bad Request", &body);
            return;
        }
    };

    if !host_is_valid(&request, state.port) {
        let body = error_body("forbidden", "invalid host", false);
        let _ = write_http_response(&mut stream, 403, "Forbidden", &body);
        return;
    }
    if !origin_is_valid(&request) {
        let body = error_body("forbidden", "invalid origin", false);
        let _ = write_http_response(&mut stream, 403, "Forbidden", &body);
        return;
    }

    let path = request.target.split('?').next().unwrap_or("/");

    if path == "/ws" {
        if request.method != "GET" {
            let body = error_body("invalid_command", "method not allowed", false);
            let _ = write_http_response(&mut stream, 405, "Method Not Allowed", &body);
            return;
        }
        if !is_authorized(&request, &state.token) {
            let body = error_body("unauthorized", "authentication required", false);
            let _ = write_http_response(&mut stream, 401, "Unauthorized", &body);
            return;
        }
        handle_websocket(&mut stream, &request);
        return;
    }

    if path == "/api/meta" {
        if request.method != "GET" {
            let body = error_body("invalid_command", "method not allowed", false);
            let _ = write_http_response(&mut stream, 405, "Method Not Allowed", &body);
            return;
        }
        let hub_name = current_hub_name(&state);
        let meta = json!({
            "hubName": hub_name,
            "protocolVersion": PROTOCOL_VERSION,
        });
        respond_json(&mut stream, 200, "OK", &meta);
        return;
    }

    if path.starts_with("/api/") {
        if !is_authorized(&request, &state.token) {
            let body = error_body("unauthorized", "authentication required", false);
            let _ = write_http_response(&mut stream, 401, "Unauthorized", &body);
            return;
        }

        match (request.method.as_str(), path) {
            ("GET", "/api/snapshot") => {
                let hub_name = current_hub_name(&state);
                let snapshot = json!({
                    "cards": [],
                    "devices": [],
                    "drones": [],
                    "hubName": hub_name,
                    "projects": [],
                    "protocolVersion": PROTOCOL_VERSION,
                    "recordId": RECORD_ID,
                    "seq": 0,
                    "sessions": [],
                    "settings": {},
                    "standingDirections": [],
                    "tasks": [],
                });
                respond_json(&mut stream, 200, "OK", &snapshot);
            }
            ("POST", "/api/commands") => {
                let (status, reason, body) = handle_command(&request, &state);
                let _ = write_http_response(&mut stream, status, reason, &body);
            }
            _ => {
                let known = path == "/api/meta" || path == "/api/snapshot" || path == "/api/commands";
                let body = if known {
                    error_body("invalid_command", "method not allowed", false)
                } else {
                    error_body("not_found", "not found", false)
                };
                let status = if known { 405 } else { 404 };
                let reason = if known { "Method Not Allowed" } else { "Not Found" };
                let _ = write_http_response(&mut stream, status, reason, &body);
            }
        }
        return;
    }

    let body = error_body("not_found", "not found", false);
    let _ = write_http_response(&mut stream, 404, "Not Found", &body);
}

fn current_hub_name(state: &AppState) -> String {
    state
        .hub_name
        .lock()
        .map(|guard| guard.clone())
        .unwrap_or_else(|_| DEFAULT_HUB_NAME.to_string())
}

fn handle_command(request: &HttpRequest, state: &AppState) -> (u16, &'static str, String) {
    let invalid = || {
        (
            400,
            "Bad Request",
            error_body("invalid_command", "command is invalid", false),
        )
    };

    let value: Value = match serde_json::from_slice(&request.body) {
        Ok(value) => value,
        Err(_) => return invalid(),
    };
    let Some(command_id) = value.get("commandId").and_then(Value::as_str) else {
        return invalid();
    };
    if command_id.is_empty() {
        return invalid();
    }
    let Some(command) = value.get("command") else {
        return invalid();
    };
    let Some(command_type) = command.get("type").and_then(Value::as_str) else {
        return invalid();
    };

    match command_type {
        "set_hub_name" => {
            let Some(hub_name) = command
                .get("content")
                .and_then(|content| content.get("hubName"))
                .and_then(Value::as_str)
            else {
                return invalid();
            };
            if hub_name.trim().is_empty() {
                return invalid();
            }
            if let Ok(mut guard) = state.hub_name.lock() {
                *guard = hub_name.to_string();
            }
            let response = json!({
                "commandId": command_id,
                "result": {
                    "type": "hub_name_set",
                    "content": { "hubName": hub_name },
                },
            });
            (
                200,
                "OK",
                serde_json::to_string(&response).unwrap_or_else(|_| invalid().2),
            )
        }
        "answer_card" => {
            let Some(content) = command.get("content") else {
                return invalid();
            };
            let Some(card_id) = content.get("cardId").and_then(Value::as_str) else {
                return invalid();
            };
            let Some(action_id) = content.get("actionId").and_then(Value::as_str) else {
                return invalid();
            };
            if card_id.is_empty() || action_id.is_empty() {
                return invalid();
            }
            let resolution_id = random_uuid_v4();
            let response = json!({
                "commandId": command_id,
                "result": {
                    "type": "card_answered",
                    "content": {
                        "cardId": card_id,
                        "resolutionId": resolution_id,
                    },
                },
            });
            (
                200,
                "OK",
                serde_json::to_string(&response).unwrap_or_else(|_| invalid().2),
            )
        }
        // The generated Command/CommandResult unions have no error result variant
        // and ErrorCode has no unsupported_command value, so unknown commands are
        // rejected as a contract-valid invalid_command error envelope.
        _ => invalid(),
    }
}

fn read_http_request(stream: &mut TcpStream) -> io::Result<Option<HttpRequest>> {
    let mut buffer = Vec::with_capacity(2048);
    let mut chunk = [0u8; 4096];

    let header_end = loop {
        if let Some(position) = find_bytes(&buffer, b"\r\n\r\n") {
            break position;
        }
        if buffer.len() > MAX_HEADER_BYTES {
            return Err(io::Error::new(
                io::ErrorKind::InvalidData,
                "request headers too large",
            ));
        }
        let read = stream.read(&mut chunk)?;
        if read == 0 {
            if buffer.is_empty() {
                return Ok(None);
            }
            return Err(io::Error::new(
                io::ErrorKind::UnexpectedEof,
                "incomplete request headers",
            ));
        }
        buffer.extend_from_slice(&chunk[..read]);
    };

    let header_text = String::from_utf8_lossy(&buffer[..header_end]).into_owned();
    let mut lines = header_text.split("\r\n");
    let request_line = lines
        .next()
        .ok_or_else(|| io::Error::new(io::ErrorKind::InvalidData, "missing request line"))?;
    let mut parts = request_line.split_whitespace();
    let method = parts
        .next()
        .ok_or_else(|| io::Error::new(io::ErrorKind::InvalidData, "missing method"))?
        .to_string();
    let target = parts
        .next()
        .ok_or_else(|| io::Error::new(io::ErrorKind::InvalidData, "missing target"))?
        .to_string();
    if parts.next().is_none() {
        return Err(io::Error::new(
            io::ErrorKind::InvalidData,
            "missing http version",
        ));
    }

    let mut headers = Vec::new();
    for line in lines {
        if line.is_empty() {
            continue;
        }
        let Some((name, value)) = line.split_once(':') else {
            return Err(io::Error::new(
                io::ErrorKind::InvalidData,
                "malformed header",
            ));
        };
        headers.push((name.trim().to_ascii_lowercase(), value.trim().to_string()));
    }

    let content_length = match headers
        .iter()
        .find(|(name, _)| name == "content-length")
    {
        Some((_, value)) => value.parse::<usize>().map_err(|_| {
            io::Error::new(io::ErrorKind::InvalidData, "invalid content-length")
        })?,
        None => 0,
    };
    if content_length > MAX_BODY_BYTES {
        return Err(io::Error::new(
            io::ErrorKind::InvalidData,
            "request body too large",
        ));
    }

    let body_start = header_end + 4;
    let mut body = Vec::with_capacity(content_length);
    let available = buffer.len().saturating_sub(body_start).min(content_length);
    if available > 0 {
        body.extend_from_slice(&buffer[body_start..body_start + available]);
    }
    while body.len() < content_length {
        let want = (content_length - body.len()).min(chunk.len());
        let read = stream.read(&mut chunk[..want])?;
        if read == 0 {
            return Err(io::Error::new(
                io::ErrorKind::UnexpectedEof,
                "incomplete request body",
            ));
        }
        body.extend_from_slice(&chunk[..read]);
    }

    Ok(Some(HttpRequest {
        method,
        target,
        headers,
        body,
    }))
}

fn find_bytes(haystack: &[u8], needle: &[u8]) -> Option<usize> {
    if needle.is_empty() || haystack.len() < needle.len() {
        return None;
    }
    haystack.windows(needle.len()).position(|window| window == needle)
}

fn header_values<'a>(request: &'a HttpRequest, name: &str) -> Vec<&'a str> {
    request
        .headers
        .iter()
        .filter(|(header_name, _)| header_name == name)
        .map(|(_, value)| value.as_str())
        .collect()
}

fn host_is_valid(request: &HttpRequest, port: u16) -> bool {
    let expected = format!("127.0.0.1:{port}");
    let hosts = header_values(request, "host");
    !hosts.is_empty() && hosts.iter().all(|host| *host == expected.as_str())
}

fn origin_is_valid(request: &HttpRequest) -> bool {
    let origins = header_values(request, "origin");
    origins.iter().all(|origin| {
        matches!(
            *origin,
            "tauri://localhost"
                | "http://tauri.localhost"
                | "http://127.0.0.1:5173"
                | "http://localhost:5173"
        )
    })
}

fn secure_equals(left: &[u8], right: &[u8]) -> bool {
    if left.len() != right.len() {
        return false;
    }
    let mut difference = 0u8;
    for (a, b) in left.iter().zip(right.iter()) {
        difference |= a ^ b;
    }
    difference == 0
}

fn is_authorized(request: &HttpRequest, token: &str) -> bool {
    let mut authorized = false;
    for value in header_values(request, "authorization") {
        if let Some(supplied) = value.strip_prefix("Bearer ") {
            if secure_equals(supplied.as_bytes(), token.as_bytes()) {
                authorized = true;
            }
        }
    }
    authorized
}

fn error_body(code: &str, message: &str, retryable: bool) -> String {
    serde_json::to_string(&json!({
        "error": {
            "code": code,
            "message": message,
            "retryable": retryable,
        },
    }))
    .unwrap_or_else(|_| "{\"error\":{\"code\":\"internal\",\"message\":\"internal error\",\"retryable\":false}}".to_string())
}

fn respond_json(stream: &mut TcpStream, status: u16, reason: &str, value: &Value) {
    if let Ok(body) = serde_json::to_string(value) {
        let _ = write_http_response(stream, status, reason, &body);
    }
}

fn write_http_response(
    stream: &mut TcpStream,
    status: u16,
    reason: &str,
    body: &str,
) -> io::Result<()> {
    let response = format!(
        "HTTP/1.1 {status} {reason}\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}",
        body.len()
    );
    stream.write_all(response.as_bytes())?;
    stream.flush()
}

fn handle_websocket(stream: &mut TcpStream, request: &HttpRequest) {
    let upgrade_ok = header_values(request, "upgrade").iter().any(|value| {
        value
            .split(',')
            .any(|part| part.trim().eq_ignore_ascii_case("websocket"))
    });
    let connection_ok = header_values(request, "connection").iter().any(|value| {
        value
            .split(',')
            .any(|part| part.trim().eq_ignore_ascii_case("upgrade"))
    });
    let version_ok = header_values(request, "sec-websocket-version")
        .iter()
        .any(|value| value.trim() == "13");
    let key = header_values(request, "sec-websocket-key")
        .into_iter()
        .next()
        .map(|value| value.trim().to_string())
        .filter(|value| !value.is_empty());

    let key = match key {
        Some(key) if upgrade_ok && connection_ok && version_ok => key,
        _ => {
            let body = error_body("invalid_command", "invalid websocket handshake", false);
            let _ = write_http_response(stream, 400, "Bad Request", &body);
            return;
        }
    };

    let mut hasher = Sha1::new();
    hasher.update(key.as_bytes());
    hasher.update(WS_GUID.as_bytes());
    let accept = base64::engine::general_purpose::STANDARD.encode(hasher.finalize());

    let response = format!(
        "HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: {accept}\r\n\r\n"
    );
    if stream.write_all(response.as_bytes()).is_err() {
        return;
    }
    if stream.flush().is_err() {
        return;
    }

    let _ = stream.set_read_timeout(None);
    let _ = stream.set_write_timeout(None);
    ws_loop(stream);
}

fn ws_loop(stream: &mut TcpStream) {
    let mut fragment_opcode: Option<u8> = None;
    let mut fragment: Vec<u8> = Vec::new();

    loop {
        let frame = match read_ws_frame(stream) {
            Ok(Some(frame)) => frame,
            Ok(None) => break,
            Err(_) => {
                let _ = send_ws_frame(stream, 0x8, &1002u16.to_be_bytes());
                break;
            }
        };

        match frame.opcode {
            0x8 => {
                let close_payload = if frame.payload.len() >= 2 {
                    frame.payload[..2].to_vec()
                } else {
                    1000u16.to_be_bytes().to_vec()
                };
                let _ = send_ws_frame(stream, 0x8, &close_payload);
                break;
            }
            0x9 => {
                if frame.payload.len() <= 125 {
                    let _ = send_ws_frame(stream, 0xA, &frame.payload);
                }
            }
            0xA => {}
            0x0 => match fragment_opcode {
                Some(opcode) => {
                    if fragment.len() + frame.payload.len() > MAX_WS_PAYLOAD {
                        let _ = send_ws_frame(stream, 0x8, &1009u16.to_be_bytes());
                        break;
                    }
                    fragment.extend_from_slice(&frame.payload);
                    if frame.fin {
                        if opcode == 0x1 {
                            handle_ws_text(stream, &fragment);
                        }
                        fragment.clear();
                        fragment_opcode = None;
                    }
                }
                None => {
                    let _ = send_ws_frame(stream, 0x8, &1002u16.to_be_bytes());
                    break;
                }
            },
            0x1 | 0x2 => {
                if frame.fin {
                    if frame.opcode == 0x1 {
                        handle_ws_text(stream, &frame.payload);
                    }
                } else {
                    fragment_opcode = Some(frame.opcode);
                    fragment = frame.payload;
                }
            }
            _ => {
                let _ = send_ws_frame(stream, 0x8, &1002u16.to_be_bytes());
                break;
            }
        }
    }
}

fn handle_ws_text(stream: &mut TcpStream, payload: &[u8]) {
    let value: Value = match serde_json::from_slice(payload) {
        Ok(value) => value,
        Err(_) => return,
    };
    if value.get("kind").and_then(Value::as_str) != Some("hello") {
        return;
    }
    let welcome = json!({
        "kind": "welcome",
        "protocolVersion": PROTOCOL_VERSION,
        "recordId": RECORD_ID,
        "seq": 0,
    });
    if let Ok(text) = serde_json::to_string(&welcome) {
        let _ = send_ws_frame(stream, 0x1, text.as_bytes());
    }
}

fn read_ws_frame(stream: &mut TcpStream) -> io::Result<Option<WsFrame>> {
    let mut first = [0u8; 1];
    let read = stream.read(&mut first)?;
    if read == 0 {
        return Ok(None);
    }
    let mut second = [0u8; 1];
    stream.read_exact(&mut second)?;

    let first_byte = first[0];
    let second_byte = second[0];
    if first_byte & 0x70 != 0 {
        return Err(io::Error::new(
            io::ErrorKind::InvalidData,
            "unsupported websocket extension bits",
        ));
    }
    let fin = first_byte & 0x80 != 0;
    let opcode = first_byte & 0x0f;
    let masked = second_byte & 0x80 != 0;
    if !masked {
        return Err(io::Error::new(
            io::ErrorKind::InvalidData,
            "client websocket frame must be masked",
        ));
    }

    let payload_len = match second_byte & 0x7f {
        126 => {
            let mut length = [0u8; 2];
            stream.read_exact(&mut length)?;
            u16::from_be_bytes(length) as u64
        }
        127 => {
            let mut length = [0u8; 8];
            stream.read_exact(&mut length)?;
            u64::from_be_bytes(length)
        }
        short => short as u64,
    };

    let is_control = opcode & 0x08 != 0;
    if is_control && (!fin || payload_len > 125) {
        return Err(io::Error::new(
            io::ErrorKind::InvalidData,
            "invalid websocket control frame",
        ));
    }
    if payload_len > MAX_WS_PAYLOAD as u64 {
        return Err(io::Error::new(
            io::ErrorKind::InvalidData,
            "websocket payload too large",
        ));
    }

    let mut mask = [0u8; 4];
    stream.read_exact(&mut mask)?;
    let mut payload = vec![0u8; payload_len as usize];
    if !payload.is_empty() {
        stream.read_exact(&mut payload)?;
    }
    for (index, byte) in payload.iter_mut().enumerate() {
        *byte ^= mask[index % 4];
    }

    Ok(Some(WsFrame {
        fin,
        opcode,
        payload,
    }))
}

fn send_ws_frame(stream: &mut TcpStream, opcode: u8, payload: &[u8]) -> io::Result<()> {
    let mut frame = Vec::with_capacity(payload.len() + 10);
    frame.push(0x80 | (opcode & 0x0f));
    if payload.len() <= 125 {
        frame.push(payload.len() as u8);
    } else if payload.len() <= u16::MAX as usize {
        frame.push(126);
        frame.extend_from_slice(&(payload.len() as u16).to_be_bytes());
    } else {
        frame.push(127);
        frame.extend_from_slice(&(payload.len() as u64).to_be_bytes());
    }
    frame.extend_from_slice(payload);
    stream.write_all(&frame)?;
    stream.flush()
}
