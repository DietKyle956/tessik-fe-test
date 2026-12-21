use std::env;
use std::fs;
use std::io::{Read, Write};
use std::net::{SocketAddr, TcpStream};
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::sync::{Mutex, MutexGuard};
use std::thread;
use std::time::{Duration, Instant};

use serde::{Deserialize, Serialize};
use tauri::menu::{AboutMetadata, Menu, MenuItem, PredefinedMenuItem, Submenu};
use tauri::{AppHandle, Emitter, Manager, RunEvent};

const MAIN_WINDOW_LABEL: &str = "main";
const MENU_EVENT: &str = "tessik:menu";
const HUB_CONFIG_FILENAME: &str = "hub.json";
const HUB_BINARY_NAME: &str = "tessik-hub";
const HUB_START_TIMEOUT: Duration = Duration::from_secs(15);
const HUB_POLL_INTERVAL: Duration = Duration::from_millis(100);
const HUB_PROBE_TIMEOUT: Duration = Duration::from_millis(500);
const HUB_SHUTDOWN_GRACE: Duration = Duration::from_secs(2);
const HUB_SHUTDOWN_POLL: Duration = Duration::from_millis(50);
const ZOOM_DEFAULT: f64 = 1.0;
const ZOOM_STEP: f64 = 0.1;
const ZOOM_MIN: f64 = 0.5;
const ZOOM_MAX: f64 = 2.0;

#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct HubConfig {
    base_url: String,
    token: String,
}

impl HubConfig {
    fn validate(&self) -> Result<(), String> {
        parse_loopback_endpoint(&self.base_url)?;
        if self.token.is_empty() {
            return Err("hub.json token is empty".to_string());
        }
        if self
            .token
            .chars()
            .any(|character| character.is_whitespace() || character.is_control())
        {
            return Err("hub.json token contains invalid characters".to_string());
        }
        Ok(())
    }
}

struct LoopbackEndpoint {
    port: u16,
}

fn parse_loopback_endpoint(base_url: &str) -> Result<LoopbackEndpoint, String> {
    let rest = base_url
        .strip_prefix("http://")
        .ok_or_else(|| "hub baseUrl must use http".to_string())?;
    let (host, port_text) = rest
        .rsplit_once(':')
        .ok_or_else(|| "hub baseUrl is missing a port".to_string())?;
    if host != "127.0.0.1" {
        return Err("hub baseUrl must target loopback 127.0.0.1".to_string());
    }
    if port_text.is_empty() || !port_text.bytes().all(|byte| byte.is_ascii_digit()) {
        return Err("hub baseUrl has an invalid port".to_string());
    }
    let port: u16 = port_text
        .parse()
        .map_err(|_| "hub baseUrl has an invalid port".to_string())?;
    if port == 0 {
        return Err("hub baseUrl port must be non-zero".to_string());
    }
    Ok(LoopbackEndpoint { port })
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
        if let Some(home) = env::var_os("HOME") {
            if !home.is_empty() {
                return Ok(PathBuf::from(home).join(".local/share/tessik"));
            }
        }
    }

    #[cfg(target_os = "macos")]
    {
        if let Some(home) = env::var_os("HOME") {
            if !home.is_empty() {
                return Ok(PathBuf::from(home).join("Library/Application Support/tessik"));
            }
        }
    }

    #[cfg(target_os = "windows")]
    {
        if let Some(local_app_data) = env::var_os("LOCALAPPDATA") {
            if !local_app_data.is_empty() {
                return Ok(PathBuf::from(local_app_data).join("tessik"));
            }
        }
    }

    #[cfg(not(any(target_os = "linux", target_os = "macos", target_os = "windows")))]
    {
        if let Some(home) = env::var_os("HOME") {
            if !home.is_empty() {
                return Ok(PathBuf::from(home).join(".local/share/tessik"));
            }
        }
    }

    Err("cannot resolve TESSIK_HOME".to_string())
}

fn read_hub_config_from_home(home: &Path) -> Result<HubConfig, String> {
    let path = home.join(HUB_CONFIG_FILENAME);
    let metadata =
        fs::symlink_metadata(&path).map_err(|_| "hub.json is unavailable".to_string())?;
    if metadata.file_type().is_symlink() || !metadata.file_type().is_file() {
        return Err("hub.json must be a regular file".to_string());
    }

    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        if metadata.permissions().mode() & 0o077 != 0 {
            return Err("hub.json permissions are too broad".to_string());
        }
    }

    let contents =
        fs::read_to_string(&path).map_err(|_| "hub.json could not be read".to_string())?;
    let config: HubConfig = serde_json::from_str(&contents)
        .map_err(|_| "hub.json is not valid JSON".to_string())?;
    config.validate()?;
    Ok(config)
}

fn probe_live_hub(base_url: &str) -> bool {
    let endpoint = match parse_loopback_endpoint(base_url) {
        Ok(endpoint) => endpoint,
        Err(_) => return false,
    };

    let address = SocketAddr::from(([127, 0, 0, 1], endpoint.port));
    let mut stream = match TcpStream::connect_timeout(&address, HUB_PROBE_TIMEOUT) {
        Ok(stream) => stream,
        Err(_) => return false,
    };
    let _ = stream.set_read_timeout(Some(HUB_PROBE_TIMEOUT));
    let _ = stream.set_write_timeout(Some(HUB_PROBE_TIMEOUT));

    let request = format!(
        "GET /api/meta HTTP/1.1\r\nHost: 127.0.0.1:{}\r\nConnection: close\r\n\r\n",
        endpoint.port
    );
    if stream.write_all(request.as_bytes()).is_err() || stream.flush().is_err() {
        return false;
    }

    let mut response = Vec::new();
    let mut chunk = [0u8; 512];
    loop {
        match stream.read(&mut chunk) {
            Ok(0) => break,
            Ok(count) => {
                response.extend_from_slice(&chunk[..count]);
                if response.contains(&b'\n') || response.len() >= 4096 {
                    break;
                }
            }
            Err(_) => break,
        }
    }

    http_status_is_200(&response)
}

fn http_status_is_200(response: &[u8]) -> bool {
    let line_end = response
        .iter()
        .position(|&byte| byte == b'\n' || byte == b'\r')
        .unwrap_or(response.len());
    let line = match std::str::from_utf8(&response[..line_end]) {
        Ok(line) => line,
        Err(_) => return false,
    };
    let mut parts = line.split_whitespace();
    let version = parts.next().unwrap_or("");
    let status = parts.next().unwrap_or("");
    version.starts_with("HTTP/") && status == "200"
}

struct OwnedHub {
    child: Child,
    #[cfg(unix)]
    pid: i32,
    #[cfg(windows)]
    job: Option<isize>,
    stopped: bool,
}

impl OwnedHub {
    #[cfg(unix)]
    fn terminate(&mut self) {
        if self.stopped {
            return;
        }
        self.stopped = true;

        let pid = self.pid;
        if pid > 0 {
            unsafe {
                libc::kill(-pid, libc::SIGTERM);
            }
        }

        let deadline = Instant::now() + HUB_SHUTDOWN_GRACE;
        loop {
            match self.child.try_wait() {
                Ok(Some(_)) => return,
                Ok(None) => {}
                Err(_) => break,
            }
            if Instant::now() >= deadline {
                break;
            }
            thread::sleep(HUB_SHUTDOWN_POLL);
        }

        if pid > 0 {
            unsafe {
                libc::kill(-pid, libc::SIGKILL);
            }
        }
        let _ = self.child.kill();
        let _ = self.child.wait();
    }

    #[cfg(windows)]
    fn terminate(&mut self) {
        if self.stopped {
            return;
        }
        self.stopped = true;

        if let Some(job) = self.job.take() {
            unsafe {
                windows_sys::Win32::Foundation::CloseHandle(
                    job as windows_sys::Win32::Foundation::HANDLE,
                );
            }
        }

        let deadline = Instant::now() + HUB_SHUTDOWN_GRACE;
        loop {
            match self.child.try_wait() {
                Ok(Some(_)) => return,
                Ok(None) => {}
                Err(_) => break,
            }
            if Instant::now() >= deadline {
                break;
            }
            thread::sleep(HUB_SHUTDOWN_POLL);
        }

        let _ = self.child.kill();
        let _ = self.child.wait();
    }

    #[cfg(not(any(unix, windows)))]
    fn terminate(&mut self) {
        if self.stopped {
            return;
        }
        self.stopped = true;
        let _ = self.child.kill();
        let _ = self.child.wait();
    }
}

impl Drop for OwnedHub {
    fn drop(&mut self) {
        self.terminate();
    }
}

fn resolve_hub_binary() -> Result<PathBuf, String> {
    if let Some(override_path) = env::var_os("TESSIK_HUB_BIN") {
        if !override_path.is_empty() {
            return Ok(PathBuf::from(override_path));
        }
    }

    let executable_suffix = env::consts::EXE_SUFFIX;

    if cfg!(debug_assertions) {
        let target_triple = env!("TESSIK_TARGET_TRIPLE");
        let binary_name = format!("{HUB_BINARY_NAME}-{target_triple}{executable_suffix}");
        return Ok(PathBuf::from(env!("CARGO_MANIFEST_DIR"))
            .join("binaries")
            .join(binary_name));
    }

    let current_executable =
        env::current_exe().map_err(|_| "cannot locate current executable".to_string())?;
    let directory = current_executable
        .parent()
        .ok_or_else(|| "current executable has no parent directory".to_string())?;
    Ok(directory.join(format!("{HUB_BINARY_NAME}{executable_suffix}")))
}

fn spawn_hub(home: &Path) -> Result<OwnedHub, String> {
    let binary = resolve_hub_binary()?;
    if !binary.is_file() {
        return Err(format!(
            "hub sidecar binary not found at {}",
            binary.display()
        ));
    }

    let mut command = Command::new(&binary);
    command.env("TESSIK_HOME", home);
    command.stdin(Stdio::null());
    command.stdout(Stdio::null());
    command.stderr(Stdio::null());

    #[cfg(unix)]
    {
        use std::os::unix::process::CommandExt;
        command.process_group(0);
    }

    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        use windows_sys::Win32::System::Threading::{CREATE_NEW_PROCESS_GROUP, CREATE_NO_WINDOW};
        command.creation_flags(CREATE_NEW_PROCESS_GROUP | CREATE_NO_WINDOW);
    }

    let child = command
        .spawn()
        .map_err(|error| format!("failed to start hub sidecar: {error}"))?;

    #[cfg(unix)]
    let pid = child.id() as i32;
    #[cfg(windows)]
    let job = create_job_object_for_child(&child);

    Ok(OwnedHub {
        child,
        #[cfg(unix)]
        pid,
        #[cfg(windows)]
        job,
        stopped: false,
    })
}

#[cfg(windows)]
fn create_job_object_for_child(child: &Child) -> Option<isize> {
    use std::os::windows::io::AsRawHandle;
    use windows_sys::Win32::Foundation::{CloseHandle, HANDLE, INVALID_HANDLE_VALUE};
    use windows_sys::Win32::System::JobObjects::{
        AssignProcessToJobObject, CreateJobObjectW, JobObjectExtendedLimitInformation,
        SetInformationJobObject, JOBOBJECT_EXTENDED_LIMIT_INFORMATION,
        JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE,
    };

    unsafe {
        let job = CreateJobObjectW(std::ptr::null(), std::ptr::null());
        if job.is_null() || job == INVALID_HANDLE_VALUE {
            return None;
        }

        let mut limits: JOBOBJECT_EXTENDED_LIMIT_INFORMATION = std::mem::zeroed();
        limits.BasicLimitInformation.LimitFlags = JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE;
        let configured = SetInformationJobObject(
            job,
            JobObjectExtendedLimitInformation,
            &limits as *const JOBOBJECT_EXTENDED_LIMIT_INFORMATION as *const std::ffi::c_void,
            std::mem::size_of::<JOBOBJECT_EXTENDED_LIMIT_INFORMATION>() as u32,
        );
        if configured == 0 {
            CloseHandle(job);
            return None;
        }

        let process = child.as_raw_handle() as HANDLE;
        if AssignProcessToJobObject(job, process) == 0 {
            CloseHandle(job);
            return None;
        }

        Some(job as isize)
    }
}

enum SupervisorStatus {
    Starting,
    Attached,
    Owned,
    Failed,
}

struct SupervisorInner {
    status: SupervisorStatus,
    owned: Option<OwnedHub>,
}

struct HubSupervisor {
    inner: Mutex<SupervisorInner>,
}

impl Default for HubSupervisor {
    fn default() -> Self {
        Self {
            inner: Mutex::new(SupervisorInner {
                status: SupervisorStatus::Starting,
                owned: None,
            }),
        }
    }
}

impl HubSupervisor {
    fn lock(&self) -> MutexGuard<'_, SupervisorInner> {
        self.inner
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner())
    }
}

fn supervise_hub_startup() -> Result<(SupervisorStatus, Option<OwnedHub>), String> {
    let home = resolve_tessik_home()?;

    if let Ok(config) = read_hub_config_from_home(&home) {
        if probe_live_hub(&config.base_url) {
            return Ok((SupervisorStatus::Attached, None));
        }
    }

    let mut owned = spawn_hub(&home)?;
    let deadline = Instant::now() + HUB_START_TIMEOUT;
    loop {
        match owned.child.try_wait() {
            Ok(Some(status)) => {
                return Err(format!("hub sidecar exited early with status {status}"));
            }
            Ok(None) => {}
            Err(_) => return Err("failed to poll hub sidecar".to_string()),
        }

        if let Ok(config) = read_hub_config_from_home(&home) {
            if probe_live_hub(&config.base_url) {
                return Ok((SupervisorStatus::Owned, Some(owned)));
            }
        }

        if Instant::now() >= deadline {
            return Err("timed out waiting for hub sidecar".to_string());
        }
        thread::sleep(HUB_POLL_INTERVAL);
    }
}

fn stop_owned_hub(app: &AppHandle) {
    if let Some(supervisor) = app.try_state::<HubSupervisor>() {
        let owned = supervisor.lock().owned.take();
        if let Some(mut hub) = owned {
            hub.terminate();
        }
    }
}

struct ZoomState(Mutex<f64>);

impl Default for ZoomState {
    fn default() -> Self {
        Self(Mutex::new(ZOOM_DEFAULT))
    }
}

fn apply_zoom(app: &AppHandle, delta: Option<f64>) {
    let state = app.state::<ZoomState>();
    let mut current = state
        .0
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner());
    let next = match delta {
        Some(delta) => (((*current + delta) * 10.0).round() / 10.0).clamp(ZOOM_MIN, ZOOM_MAX),
        None => ZOOM_DEFAULT,
    };
    *current = next;
    drop(current);

    if let Some(window) = app.get_webview_window(MAIN_WINDOW_LABEL) {
        if let Err(error) = window.set_zoom(next) {
            eprintln!("[tessik] failed to apply zoom: {error}");
        }
    }
}

fn emit_menu(app: &AppHandle, payload: serde_json::Value) {
    if let Err(error) = app.emit_to(MAIN_WINDOW_LABEL, MENU_EVENT, payload) {
        eprintln!("[tessik] failed to emit menu event: {error}");
    }
}

fn handle_menu_event(app: &AppHandle, id: &str) {
    match id {
        "nav-cards" => emit_menu(
            app,
            serde_json::json!({ "action": "navigate", "destination": "cards" }),
        ),
        "nav-tasks" => emit_menu(
            app,
            serde_json::json!({ "action": "navigate", "destination": "tasks" }),
        ),
        "nav-activity" => emit_menu(
            app,
            serde_json::json!({ "action": "navigate", "destination": "activity" }),
        ),
        "nav-settings" => emit_menu(
            app,
            serde_json::json!({ "action": "navigate", "destination": "settings" }),
        ),
        "nav-conversation" => emit_menu(
            app,
            serde_json::json!({ "action": "conversation" }),
        ),
        "zoom-in" => apply_zoom(app, Some(ZOOM_STEP)),
        "zoom-out" => apply_zoom(app, Some(-ZOOM_STEP)),
        "zoom-reset" => apply_zoom(app, None),
        "file-close" => {
            if let Some(window) = app.get_webview_window(MAIN_WINDOW_LABEL) {
                if let Err(error) = window.close() {
                    eprintln!("[tessik] failed to close main window: {error}");
                }
            }
        }
        "file-quit" => app.exit(0),
        _ => {}
    }
}

#[tauri::command]
fn read_hub_config(
    webview: tauri::Webview,
    supervisor: tauri::State<'_, HubSupervisor>,
) -> Result<HubConfig, String> {
    if webview.label() != MAIN_WINDOW_LABEL {
        return Err("hub configuration is only available to the main window".to_string());
    }

    {
        let inner = supervisor.lock();
        match &inner.status {
            SupervisorStatus::Attached | SupervisorStatus::Owned => {}
            SupervisorStatus::Starting => return Err("hub is still starting".to_string()),
            SupervisorStatus::Failed => return Err("local hub is unavailable".to_string()),
        }
    }

    let home = resolve_tessik_home()?;
    read_hub_config_from_home(&home)
}

fn build_menu(app: &tauri::App) -> tauri::Result<Menu<tauri::Wry>> {
    let handle = app.handle();

    let close_window = MenuItem::with_id(
        handle,
        "file-close",
        "Close Window",
        true,
        Some("CmdOrCtrl+W"),
    )?;
    let quit = MenuItem::with_id(handle, "file-quit", "Quit", true, Some("CmdOrCtrl+Q"))?;
    let file_menu = Submenu::with_items(handle, "File", true, &[&close_window, &quit])?;

    let undo = PredefinedMenuItem::undo(handle, Some("Undo"))?;
    let redo = PredefinedMenuItem::redo(handle, Some("Redo"))?;
    let edit_separator = PredefinedMenuItem::separator(handle)?;
    let cut = PredefinedMenuItem::cut(handle, Some("Cut"))?;
    let copy = PredefinedMenuItem::copy(handle, Some("Copy"))?;
    let paste = PredefinedMenuItem::paste(handle, Some("Paste"))?;
    let select_all = PredefinedMenuItem::select_all(handle, Some("Select All"))?;
    let edit_menu = Submenu::with_items(
        handle,
        "Edit",
        true,
        &[
            &undo,
            &redo,
            &edit_separator,
            &cut,
            &copy,
            &paste,
            &select_all,
        ],
    )?;

    let nav_cards =
        MenuItem::with_id(handle, "nav-cards", "Cards", true, Some("CmdOrCtrl+1"))?;
    let nav_tasks =
        MenuItem::with_id(handle, "nav-tasks", "Tasks", true, Some("CmdOrCtrl+2"))?;
    let nav_activity =
        MenuItem::with_id(handle, "nav-activity", "Activity", true, Some("CmdOrCtrl+3"))?;
    let nav_settings =
        MenuItem::with_id(handle, "nav-settings", "Settings", true, Some("CmdOrCtrl+4"))?;
    let view_separator_one = PredefinedMenuItem::separator(handle)?;
    let nav_conversation = MenuItem::with_id(
        handle,
        "nav-conversation",
        "Conversation",
        true,
        Some("CmdOrCtrl+Shift+M"),
    )?;
    let view_separator_two = PredefinedMenuItem::separator(handle)?;
    let zoom_in = MenuItem::with_id(handle, "zoom-in", "Zoom In", true, Some("CmdOrCtrl+="))?;
    let zoom_out = MenuItem::with_id(handle, "zoom-out", "Zoom Out", true, Some("CmdOrCtrl+-"))?;
    let zoom_reset = MenuItem::with_id(
        handle,
        "zoom-reset",
        "Actual Size",
        true,
        Some("CmdOrCtrl+0"),
    )?;
    let view_menu = Submenu::with_items(
        handle,
        "View",
        true,
        &[
            &nav_cards,
            &nav_tasks,
            &nav_activity,
            &nav_settings,
            &view_separator_one,
            &nav_conversation,
            &view_separator_two,
            &zoom_in,
            &zoom_out,
            &zoom_reset,
        ],
    )?;

    let minimize = PredefinedMenuItem::minimize(handle, Some("Minimize"))?;
    let maximize = PredefinedMenuItem::maximize(handle, Some("Maximize"))?;
    let window_separator = PredefinedMenuItem::separator(handle)?;
    let window_close = PredefinedMenuItem::close_window(handle, Some("Close"))?;
    let window_menu = Submenu::with_items(
        handle,
        "Window",
        true,
        &[&minimize, &maximize, &window_separator, &window_close],
    )?;

    let about_metadata = AboutMetadata {
        name: Some("Tessik".to_string()),
        version: Some(app.package_info().version.to_string()),
        ..Default::default()
    };
    let about = PredefinedMenuItem::about(handle, Some("About Tessik"), Some(about_metadata))?;
    let help_menu = Submenu::with_items(handle, "Help", true, &[&about])?;

    Menu::with_items(
        handle,
        &[
            &file_menu,
            &edit_menu,
            &view_menu,
            &window_menu,
            &help_menu,
        ],
    )
}

fn main() {
    let app = tauri::Builder::default()
        .manage(HubSupervisor::default())
        .manage(ZoomState::default())
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            if let Some(window) = app.get_webview_window(MAIN_WINDOW_LABEL) {
                let _ = window.unminimize();
                let _ = window.show();
                let _ = window.set_focus();
            }
        }))
        .plugin(tauri_plugin_window_state::Builder::default().build())
        .plugin(tauri_plugin_http::init())
        .plugin(tauri_plugin_websocket::init())
        .plugin(tauri_plugin_notification::init())
        .invoke_handler(tauri::generate_handler![read_hub_config])
        .setup(|app| {
            let menu = build_menu(app)?;
            let _ = app.set_menu(menu)?;

            let supervisor = app.state::<HubSupervisor>();
            match supervise_hub_startup() {
                Ok((status, owned)) => {
                    let mut inner = supervisor.lock();
                    inner.status = status;
                    inner.owned = owned;
                }
                Err(message) => {
                    eprintln!("[tessik] failed to start local hub: {message}");
                    let mut inner = supervisor.lock();
                    inner.status = SupervisorStatus::Failed;
                    inner.owned = None;
                }
            }

            Ok(())
        })
        .on_menu_event(|app, event| {
            let id: &str = event.id().as_ref();
            handle_menu_event(app, id);
        })
        .build(tauri::generate_context!())
        .expect("failed to build Tessik desktop shell");

    app.run(|app_handle, event| {
        if let RunEvent::Exit = event {
            stop_owned_hub(app_handle);
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::time::{SystemTime, UNIX_EPOCH};

    fn unique_temp_home(tag: &str) -> PathBuf {
        let nanos = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        let dir = env::temp_dir().join(format!(
            "tessik-desktop-test-{}-{}-{}",
            std::process::id(),
            tag,
            nanos
        ));
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn hub_config_serializes_camel_case() {
        let config = HubConfig {
            base_url: "http://127.0.0.1:45678".to_string(),
            token: "abcdef0123456789".to_string(),
        };
        let value = serde_json::to_value(&config).unwrap();
        assert_eq!(value["baseUrl"], "http://127.0.0.1:45678");
        assert_eq!(value["token"], "abcdef0123456789");
    }

    #[test]
    fn parse_loopback_endpoint_accepts_only_hub_urls() {
        let endpoint = parse_loopback_endpoint("http://127.0.0.1:45678").unwrap();
        assert_eq!(endpoint.port, 45678);

        assert!(parse_loopback_endpoint("http://localhost:45678").is_err());
        assert!(parse_loopback_endpoint("http://127.0.0.1").is_err());
        assert!(parse_loopback_endpoint("https://127.0.0.1:45678").is_err());
        assert!(parse_loopback_endpoint("http://127.0.0.1:0").is_err());
        assert!(parse_loopback_endpoint("http://127.0.0.1:45678/path").is_err());
        assert!(parse_loopback_endpoint("http://example.com:45678").is_err());
    }

    #[test]
    fn hub_config_validation_rejects_bad_tokens() {
        let mut config = HubConfig {
            base_url: "http://127.0.0.1:45678".to_string(),
            token: String::new(),
        };
        assert!(config.validate().is_err());

        config.token = "token with space".to_string();
        assert!(config.validate().is_err());

        config.token = "abcdef0123456789".to_string();
        assert!(config.validate().is_ok());
    }

    #[test]
    fn reads_regular_hub_config_and_rejects_wide_permissions() {
        let home = unique_temp_home("hub");
        let path = home.join(HUB_CONFIG_FILENAME);
        fs::write(
            &path,
            r#"{"baseUrl":"http://127.0.0.1:45678","token":"abcdef0123456789"}"#,
        )
        .unwrap();

        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            fs::set_permissions(&path, fs::Permissions::from_mode(0o600)).unwrap();
        }

        let config = read_hub_config_from_home(&home).unwrap();
        assert_eq!(config.base_url, "http://127.0.0.1:45678");
        assert_eq!(config.token, "abcdef0123456789");

        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            fs::set_permissions(&path, fs::Permissions::from_mode(0o644)).unwrap();
            assert!(read_hub_config_from_home(&home).is_err());
        }

        let _ = fs::remove_dir_all(&home);
    }

    #[test]
    fn detects_http_200_status_line() {
        assert!(http_status_is_200(b"HTTP/1.1 200 OK\r\n\r\n"));
        assert!(http_status_is_200(b"HTTP/1.0 200 OK\n"));
        assert!(!http_status_is_200(b"HTTP/1.1 500 Internal Server Error\r\n"));
        assert!(!http_status_is_200(b"HTTP/1.1 404 Not Found\r\n"));
        assert!(!http_status_is_200(b"garbage"));
        assert!(!http_status_is_200(b""));
    }
}
