mod windows_shell;

use beam_core::link::LinkStatus;
use beam_core::storage::{SharedFolder, TransferRecord, TrustedPeer};
use beam_core::transport::BeamEvent;
use beam_core::BeamEngine;
use clap::Parser;
use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};
use std::sync::Arc;
use tauri::{Emitter, Manager, State, WindowEvent};
use tauri_plugin_dialog::DialogExt;
use tauri_plugin_fs::FsExt;
use tauri_plugin_notification::NotificationExt;
use tokio::sync::RwLock;

#[cfg(desktop)]
use base64::{engine::general_purpose::STANDARD, Engine as _};
#[cfg(desktop)]
use tauri::menu::{Menu, MenuItem};
#[cfg(desktop)]
use tauri::tray::{MouseButton, TrayIconBuilder, TrayIconEvent};

#[derive(Debug, Parser)]
#[command(name = "beam-desktop", about = "BEAM — Zero-Friction Device Bridge")]
struct CliArgs {
    #[arg(long, env = "BEAM_PORT", default_value_t = 49152)]
    port: u16,
    #[arg(long, env = "BEAM_MEDIA_PORT", default_value_t = 0)]
    media_port: u16,
    #[arg(long, env = "BEAM_DATA_DIR")]
    data_dir: Option<PathBuf>,
    #[arg(long, env = "BEAM_NAME")]
    name: Option<String>,
    #[arg(long)]
    send: Option<PathBuf>,
}

struct AppState {
    engine: Arc<BeamEngine>,
    daemon_enabled: Arc<RwLock<bool>>,
    data_dir: PathBuf,
}

#[derive(Debug, Serialize, Deserialize)]
struct IdentityInfo {
    device_id: String,
    device_name: String,
    public_key_b64: String,
    quic_port: u16,
    media_port: u16,
}

#[derive(Debug, Serialize, Deserialize)]
struct PairingQrInfo {
    uri: String,
    json: String,
}

#[derive(Debug, Serialize, Deserialize)]
struct PeerView {
    #[serde(flatten)]
    peer: TrustedPeer,
    connected: bool,
    latency_ms: u64,
    path_kind: String,
    /// Authoritative reconnect state, including the backoff countdown for the UI.
    link: LinkStatus,
}

#[tauri::command]
async fn get_local_identity(state: State<'_, AppState>) -> Result<IdentityInfo, String> {
    let ctx = &state.engine.ctx;
    Ok(IdentityInfo {
        device_id: ctx.identity.device_id.clone(),
        device_name: ctx.identity.device_name.clone(),
        public_key_b64: ctx.identity.public_key_b64.clone(),
        quic_port: ctx.quic_port,
        media_port: ctx.media_port,
    })
}

#[tauri::command]
async fn get_pairing_qr(state: State<'_, AppState>) -> Result<PairingQrInfo, String> {
    let payload = state
        .engine
        .create_pairing_payload()
        .await
        .map_err(|e| e.to_string())?;
    let uri = payload.to_qr_uri().map_err(|e| e.to_string())?;
    let json = serde_json::to_string_pretty(&payload).map_err(|e| e.to_string())?;
    Ok(PairingQrInfo { uri, json })
}

#[tauri::command]
async fn pair_with_payload(state: State<'_, AppState>, input: String) -> Result<TrustedPeer, String> {
    state
        .engine
        .pair_with_input(&input)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn list_peers(state: State<'_, AppState>) -> Result<Vec<PeerView>, String> {
    let peers = state.engine.list_peers().await;
    let statuses = state.engine.link_statuses().await;
    Ok(peers
        .into_iter()
        .map(|peer| {
            let link = statuses
                .iter()
                .find(|status| status.device_id == peer.device_id)
                .cloned()
                .unwrap_or_else(|| LinkStatus::idle(peer.device_id.clone()));
            PeerView {
                connected: link.phase.is_live(),
                latency_ms: link.latency_ms,
                path_kind: link.path_kind.clone(),
                link,
                peer,
            }
        })
        .collect())
}

#[tauri::command]
async fn list_link_statuses(state: State<'_, AppState>) -> Result<Vec<LinkStatus>, String> {
    Ok(state.engine.link_statuses().await)
}

#[tauri::command]
async fn reconnect_peer(state: State<'_, AppState>, peer_id: String) -> Result<(), String> {
    state
        .engine
        .reconnect_peer(&peer_id)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn send_files(
    state: State<'_, AppState>,
    peer_id: String,
    paths: Vec<String>,
) -> Result<Vec<TransferRecord>, String> {
    let mut results = Vec::new();
    for p in paths {
        let rec = state
            .engine
            .send_file(&peer_id, PathBuf::from(p))
            .await
            .map_err(|e| e.to_string())?;
        results.push(rec);
    }
    Ok(results)
}

/// Opens the platform file picker and hands back paths the transfer engine can read.
///
/// Android and iOS return `content://` / `file://` URIs rather than paths, so anything
/// that is not a plain path is streamed into the app cache first.
#[tauri::command]
async fn pick_files(app: tauri::AppHandle) -> Result<Vec<String>, String> {
    let dialog_handle = app.clone();
    let picked = tauri::async_runtime::spawn_blocking(move || {
        dialog_handle.dialog().file().blocking_pick_files()
    })
    .await
    .map_err(|e| e.to_string())?
    .unwrap_or_default();

    let mut paths = Vec::new();
    for file in picked {
        if let Some(path) = file.as_path() {
            paths.push(path.to_string_lossy().to_string());
            continue;
        }

        let mut options = tauri_plugin_fs::OpenOptions::new();
        options.read(true);
        let mut source = app
            .fs()
            .open(file.clone(), options)
            .map_err(|e| e.to_string())?;

        let cache_dir = app.path().app_cache_dir().map_err(|e| e.to_string())?;
        std::fs::create_dir_all(&cache_dir).map_err(|e| e.to_string())?;
        let destination = cache_dir.join(format!(
            "beam-upload-{}-{}",
            now_nanos(),
            file_name_of(&file)
        ));
        let mut target = std::fs::File::create(&destination).map_err(|e| e.to_string())?;
        std::io::copy(&mut source, &mut target).map_err(|e| e.to_string())?;
        paths.push(destination.to_string_lossy().to_string());
    }
    Ok(paths)
}

fn file_name_of(file: &tauri_plugin_dialog::FilePath) -> String {
    use tauri_plugin_dialog::FilePath;
    let raw = match file {
        FilePath::Path(path) => path
            .file_name()
            .map(|name| name.to_string_lossy().to_string()),
        FilePath::Url(url) => url
            .path_segments()
            .and_then(|mut segments| segments.next_back())
            .map(|segment| segment.to_string()),
    };
    raw.filter(|name| !name.trim().is_empty())
        .unwrap_or_else(|| "upload.bin".to_string())
}

fn now_nanos() -> u128 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|elapsed| elapsed.as_nanos())
        .unwrap_or(0)
}

#[tauri::command]
async fn send_clipboard_text(
    state: State<'_, AppState>,
    peer_id: String,
    text: String,
) -> Result<(), String> {
    state
        .engine
        .send_clipboard(&peer_id, "text".into(), Some(text), None)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
#[allow(unreachable_code)]
async fn send_current_clipboard(
    app: tauri::AppHandle,
    state: State<'_, AppState>,
    peer_id: String,
) -> Result<String, String> {
    #[cfg(desktop)]
    {
        let _ = &app;
        let mut cb = arboard::Clipboard::new().map_err(|e| e.to_string())?;
        if let Ok(text) = cb.get_text() {
            if !text.trim().is_empty() {
                state
                    .engine
                    .send_clipboard(&peer_id, "text".into(), Some(text.clone()), None)
                    .await
                    .map_err(|e| e.to_string())?;
                return Ok(text);
            }
        }
        if let Ok(img) = cb.get_image() {
            let rgba = image::RgbaImage::from_raw(
                img.width as u32,
                img.height as u32,
                img.bytes.into_owned(),
            )
            .ok_or_else(|| "Invalid clipboard image buffer".to_string())?;
            let mut png_bytes = Vec::new();
            image::DynamicImage::ImageRgba8(rgba)
                .write_to(&mut std::io::Cursor::new(&mut png_bytes), image::ImageFormat::Png)
                .map_err(|e| e.to_string())?;
            let b64 = STANDARD.encode(&png_bytes);
            state
                .engine
                .send_clipboard(&peer_id, "image".into(), None, Some(b64))
                .await
                .map_err(|e| e.to_string())?;
            return Ok("[Image beamed from clipboard]".into());
        }
        return Err("Clipboard is empty".into());
    }

    #[cfg(mobile)]
    {
        use tauri_plugin_clipboard_manager::ClipboardExt;

        let text = app
            .clipboard()
            .read_text()
            .map_err(|_| "Clipboard is empty".to_string())?;
        if text.trim().is_empty() {
            return Err("Clipboard is empty".into());
        }
        state
            .engine
            .send_clipboard(&peer_id, "text".into(), Some(text.clone()), None)
            .await
            .map_err(|e| e.to_string())?;
        return Ok(text);
    }

    Err("Clipboard sharing is not available on this platform".into())
}

#[tauri::command]
#[allow(unreachable_code)]
async fn copy_to_clipboard(
    app: tauri::AppHandle,
    text: Option<String>,
    image_png_b64: Option<String>,
) -> Result<(), String> {
    #[cfg(desktop)]
    {
        let _ = &app;
        let mut cb = arboard::Clipboard::new().map_err(|e| e.to_string())?;
        if let Some(t) = text {
            cb.set_text(t).map_err(|e| e.to_string())?;
        } else if let Some(b64) = image_png_b64 {
            let bytes = STANDARD.decode(b64).map_err(|e| e.to_string())?;
            let dyn_img = image::load_from_memory(&bytes).map_err(|e| e.to_string())?;
            let rgba = dyn_img.to_rgba8();
            let img_data = arboard::ImageData {
                width: rgba.width() as usize,
                height: rgba.height() as usize,
                bytes: std::borrow::Cow::Owned(rgba.into_raw()),
            };
            cb.set_image(img_data).map_err(|e| e.to_string())?;
        }
        return Ok(());
    }

    #[cfg(mobile)]
    {
        use tauri_plugin_clipboard_manager::ClipboardExt;

        let _ = &image_png_b64;
        if let Some(t) = text {
            app.clipboard()
                .write_text(t)
                .map_err(|e| e.to_string())?;
            return Ok(());
        }
        return Err("Only text can be copied on this device".into());
    }

    Ok(())
}

#[tauri::command]
async fn list_transfers(state: State<'_, AppState>) -> Result<Vec<TransferRecord>, String> {
    Ok(state.engine.list_transfers().await)
}

#[tauri::command]
fn open_in_folder(path: String) -> Result<(), String> {
    windows_shell::open_in_folder(&path)
}

#[tauri::command]
async fn get_shared_folders(state: State<'_, AppState>) -> Result<Vec<SharedFolder>, String> {
    Ok(state.engine.shared_folders.read().await.clone())
}

#[tauri::command]
async fn add_shared_folder(
    state: State<'_, AppState>,
    name: String,
    path: String,
) -> Result<Vec<SharedFolder>, String> {
    let folder = SharedFolder {
        id: format!("folder-{}", std::time::SystemTime::now().elapsed().unwrap_or_default().as_millis()),
        name,
        path,
    };
    {
        let mut folders = state.engine.shared_folders.write().await;
        folders.push(folder.clone());
    }
    let updated = state.engine.shared_folders.read().await.clone();
    {
        let mut store = state.engine.ctx.store.lock().await;
        store.state.shared_folders = updated.clone();
        store.save().map_err(|e| e.to_string())?;
    }
    Ok(updated)
}

#[tauri::command]
async fn remove_shared_folder(
    state: State<'_, AppState>,
    id: String,
) -> Result<Vec<SharedFolder>, String> {
    {
        let mut folders = state.engine.shared_folders.write().await;
        folders.retain(|f| f.id != id);
    }
    let updated = state.engine.shared_folders.read().await.clone();
    {
        let mut store = state.engine.ctx.store.lock().await;
        store.state.shared_folders = updated.clone();
        store.save().map_err(|e| e.to_string())?;
    }
    Ok(updated)
}

#[tauri::command]
async fn get_daemon_enabled(state: State<'_, AppState>) -> Result<bool, String> {
    Ok(*state.daemon_enabled.read().await)
}

#[tauri::command]
async fn set_daemon_enabled(state: State<'_, AppState>, enabled: bool) -> Result<bool, String> {
    *state.daemon_enabled.write().await = enabled;
    // With the daemon off nothing reconnects in the background; turning it back on
    // resumes the supervised backoff instead of firing every peer at once.
    state.engine.set_reconnect_paused(!enabled).await;
    let mut store = state.engine.ctx.store.lock().await;
    store.state.daemon_enabled = enabled;
    store.save().map_err(|e| e.to_string())?;
    Ok(enabled)
}

#[derive(Debug, Serialize, Deserialize)]
struct TransferSettings {
    auto_accept: bool,
    downloads_dir: String,
}

#[tauri::command]
async fn get_transfer_settings(state: State<'_, AppState>) -> Result<TransferSettings, String> {
    Ok(TransferSettings {
        auto_accept: state.engine.auto_accept().await,
        downloads_dir: state.engine.downloads_dir().await.to_string_lossy().to_string(),
    })
}

#[tauri::command]
async fn set_auto_accept(state: State<'_, AppState>, enabled: bool) -> Result<bool, String> {
    state
        .engine
        .set_auto_accept(enabled)
        .await
        .map_err(|e| e.to_string())?;
    Ok(enabled)
}

#[tauri::command]
async fn set_downloads_dir(state: State<'_, AppState>, path: String) -> Result<String, String> {
    let dir = PathBuf::from(path.trim());
    if dir.as_os_str().is_empty() {
        return Err("Pick a folder first".into());
    }
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    state
        .engine
        .set_downloads_dir(dir)
        .await
        .map_err(|e| e.to_string())?;
    Ok(state
        .engine
        .downloads_dir()
        .await
        .to_string_lossy()
        .to_string())
}

/// Opens the platform folder picker.
///
/// Folder selection is desktop-only in the dialog plugin: Android's storage access
/// framework hands back a `content://` tree the media server and transfer engine cannot
/// read as a path, so mobile returns `None` and the UI asks for a path instead of
/// pretending the pick worked.
#[tauri::command]
async fn pick_folder(app: tauri::AppHandle) -> Result<Option<String>, String> {
    #[cfg(desktop)]
    {
        let dialog_handle = app.clone();
        let picked = tauri::async_runtime::spawn_blocking(move || {
            dialog_handle.dialog().file().blocking_pick_folder()
        })
        .await
        .map_err(|e| e.to_string())?;

        return Ok(picked
            .and_then(|file| file.as_path().map(|path| path.to_string_lossy().to_string())));
    }

    #[cfg(mobile)]
    {
        let _ = app;
        Ok(None)
    }
}

/// Renames this device. The engine announces the new name on its next launch, so the
/// caller is told to expect that (the identity file is what future runs read).
#[tauri::command]
async fn rename_device(state: State<'_, AppState>, name: String) -> Result<String, String> {
    let name = name.trim();
    if name.is_empty() {
        return Err("A name is required".into());
    }
    if name.chars().count() > 40 {
        return Err("Keep the name under 40 characters".into());
    }

    let path = state.data_dir.join("identity.json");
    let raw = std::fs::read_to_string(&path).map_err(|e| e.to_string())?;
    let mut identity: serde_json::Value = serde_json::from_str(&raw).map_err(|e| e.to_string())?;
    identity["device_name"] = serde_json::Value::String(name.to_string());

    let tmp = state.data_dir.join("identity.json.tmp");
    std::fs::write(&tmp, serde_json::to_string_pretty(&identity).map_err(|e| e.to_string())?)
        .map_err(|e| e.to_string())?;
    std::fs::rename(&tmp, &path).map_err(|e| e.to_string())?;
    Ok(name.to_string())
}

#[tauri::command]
fn is_context_menu_enabled() -> bool {
    windows_shell::is_context_menu_registered()
}

#[tauri::command]
fn set_context_menu_enabled(enabled: bool) -> Result<bool, String> {
    windows_shell::set_context_menu_registered(enabled)?;
    Ok(windows_shell::is_context_menu_registered())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tracing_subscriber::fmt::init();
    // Android hands the process its own argv, which clap would reject.
    let args = if cfg!(mobile) {
        CliArgs::parse_from(["beam-desktop"])
    } else {
        CliArgs::parse()
    };

    let builder = tauri::Builder::default()
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init());

    #[cfg(mobile)]
    let builder = builder.plugin(tauri_plugin_clipboard_manager::init());

    builder
        .setup(move |app| {
            let app_handle = app.handle().clone();

            // The data directory lives in the platform sandbox, which is only known
            // once the app handle exists — so the engine starts here, not before.
            let data_dir = args
                .data_dir
                .clone()
                .unwrap_or_else(|| default_data_dir(&app_handle, args.port));
            let stored_data_dir = data_dir.clone();
            let downloads_dir = data_dir.join("downloads");
            let media_port = if args.media_port == 0 {
                args.port.saturating_add(100)
            } else {
                args.media_port
            };

            let engine = tauri::async_runtime::block_on(BeamEngine::start(
                data_dir,
                downloads_dir,
                args.port,
                media_port,
                args.name.clone(),
            ))
            .expect("Failed to start BeamEngine");
            let engine = Arc::new(engine);

            let initial_daemon = tauri::async_runtime::block_on(async {
                engine.ctx.store.lock().await.state.daemon_enabled
            });

            app.manage(AppState {
                engine: engine.clone(),
                daemon_enabled: Arc::new(RwLock::new(initial_daemon)),
                data_dir: stored_data_dir.clone(),
            });

            // System Tray — there is no tray on mobile.
            #[cfg(desktop)]
            {
                let open_item = MenuItem::with_id(app, "open", "Open BEAM", true, None::<&str>)?;
                let quit_item = MenuItem::with_id(app, "quit", "Quit BEAM", true, None::<&str>)?;
                let tray_menu = Menu::with_items(app, &[&open_item, &quit_item])?;

                let _tray = TrayIconBuilder::new()
                    .menu(&tray_menu)
                    .tooltip("BEAM — Always-Ready Device Bridge")
                    .on_menu_event(|app, event| match event.id.as_ref() {
                        "open" => {
                            if let Some(win) = app.get_webview_window("main") {
                                let _ = win.show();
                                let _ = win.set_focus();
                            }
                        }
                        "quit" => {
                            app.exit(0);
                        }
                        _ => {}
                    })
                    .on_tray_icon_event(|tray, event| {
                        if let TrayIconEvent::Click {
                            button: MouseButton::Left,
                            ..
                        } = event
                        {
                            if let Some(win) = tray.app_handle().get_webview_window("main") {
                                let _ = win.show();
                                let _ = win.set_focus();
                            }
                        }
                    })
                    .build(app)?;
            }

            // Forward BeamEvents to React frontend & show native toast notifications on receive
            let mut rx = engine.subscribe_events();
            let handle_ev = app_handle.clone();
            tauri::async_runtime::spawn(async move {
                while let Ok(ev) = rx.recv().await {
                    match &ev {
                        BeamEvent::PeerConnected { .. } => {
                            let _ = handle_ev.emit("beam://peer-event", &ev);
                        }
                        BeamEvent::PeerDisconnected { .. } => {
                            let _ = handle_ev.emit("beam://peer-event", &ev);
                        }
                        BeamEvent::PeerPaired { .. } => {
                            let _ = handle_ev.emit("beam://peer-event", &ev);
                        }
                        BeamEvent::TransferUpdated { record } => {
                            let _ = handle_ev.emit("beam://transfer-updated", record);
                            if record.direction == beam_core::storage::TransferDirection::Receive
                                && record.status == beam_core::storage::TransferStatus::Completed
                            {
                                let _ = handle_ev
                                    .notification()
                                    .builder()
                                    .title("BEAM Transfer Complete")
                                    .body(format!("Received {} from {}", record.file_name, record.peer_name))
                                    .show();
                            }
                        }
                        BeamEvent::ClipboardReceived { .. } => {
                            let _ = handle_ev.emit("beam://clipboard-received", &ev);
                        }
                    }
                }
            });

            // Link supervision lives in beam-core: single-flight dials, jittered backoff,
            // and duplicate-link resolution. The UI only mirrors its state.
            let mut link_rx = engine.subscribe_links();
            let handle_link = app_handle.clone();
            tauri::async_runtime::spawn(async move {
                while let Ok(status) = link_rx.recv().await {
                    let _ = handle_link.emit("beam://link-status", &status);
                }
            });

            if let Some(send_path) = args.send.clone() {
                let handle_send = app_handle.clone();
                tauri::async_runtime::spawn(async move {
                    tokio::time::sleep(std::time::Duration::from_millis(800)).await;
                    let _ = handle_send.emit(
                        "beam://cli-send",
                        send_path.to_string_lossy().to_string(),
                    );
                });
            }

            Ok(())
        })
        .on_window_event(|window, event| {
            if let WindowEvent::CloseRequested { api, .. } = event {
                #[cfg(desktop)]
                {
                    // Closing the window keeps the daemon listening; quitting does not.
                    let daemon = window
                        .try_state::<AppState>()
                        .and_then(|state| state.daemon_enabled.try_read().ok().map(|guard| *guard))
                        .unwrap_or(true);
                    if daemon {
                        api.prevent_close();
                        let _ = window.hide();
                    }
                }
                #[cfg(mobile)]
                {
                    let _ = (api, window);
                }
            }
        })
        .invoke_handler(tauri::generate_handler![
            get_local_identity,
            get_pairing_qr,
            pair_with_payload,
            list_peers,
            list_link_statuses,
            reconnect_peer,
            send_files,
            pick_files,
            send_clipboard_text,
            send_current_clipboard,
            copy_to_clipboard,
            list_transfers,
            open_in_folder,
            get_shared_folders,
            add_shared_folder,
            remove_shared_folder,
            get_daemon_enabled,
            set_daemon_enabled,
            is_context_menu_enabled,
            set_context_menu_enabled,
            get_transfer_settings,
            set_auto_accept,
            set_downloads_dir,
            pick_folder,
            rename_device,
        ])
        .run(tauri::generate_context!())
        .expect("error while running BEAM desktop");
}

fn default_data_dir(app: &tauri::AppHandle, port: u16) -> PathBuf {
    #[cfg(mobile)]
    {
        let base = app
            .path()
            .app_local_data_dir()
            .unwrap_or_else(|_| PathBuf::from("."));
        return data_subdir(&base, port);
    }

    #[cfg(desktop)]
    {
        let _ = app;
        let base = std::env::var("LOCALAPPDATA")
            .map(PathBuf::from)
            .ok()
            .or_else(dirs::data_local_dir)
            .unwrap_or_else(|| PathBuf::from("."));
        data_subdir(&base, port)
    }
}

fn data_subdir(base: &Path, port: u16) -> PathBuf {
    if port == 49152 {
        base.join("BEAM")
    } else {
        base.join(format!("BEAM-{port}"))
    }
}
