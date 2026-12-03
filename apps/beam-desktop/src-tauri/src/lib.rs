mod windows_shell;

use base64::{engine::general_purpose::STANDARD, Engine as _};
use beam_core::link::LinkStatus;
use beam_core::storage::{SharedFolder, TransferRecord, TrustedPeer};
use beam_core::transport::BeamEvent;
use beam_core::BeamEngine;
use clap::Parser;
use serde::{Deserialize, Serialize};
use std::path::PathBuf;
use std::sync::Arc;
use tauri::menu::{Menu, MenuItem};
use tauri::tray::{MouseButton, TrayIconBuilder, TrayIconEvent};
use tauri::{Emitter, Manager, State, WindowEvent};
use tauri_plugin_notification::NotificationExt;
use tokio::sync::RwLock;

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
async fn send_current_clipboard(state: State<'_, AppState>, peer_id: String) -> Result<String, String> {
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
    Err("Clipboard is empty".into())
}

#[tauri::command]
async fn copy_to_clipboard(text: Option<String>, image_png_b64: Option<String>) -> Result<(), String> {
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

#[tauri::command]
fn is_context_menu_enabled() -> bool {
    windows_shell::is_context_menu_registered()
}

#[tauri::command]
fn set_context_menu_enabled(enabled: bool) -> Result<bool, String> {
    windows_shell::set_context_menu_registered(enabled)?;
    Ok(windows_shell::is_context_menu_registered())
}

pub fn run() {
    tracing_subscriber::fmt::init();
    let args = CliArgs::parse();

    let default_data_dir = dirs_data_dir(args.port);
    let data_dir = args.data_dir.unwrap_or(default_data_dir);
    let downloads_dir = data_dir.join("downloads");
    let media_port = if args.media_port == 0 {
        args.port.saturating_add(100)
    } else {
        args.media_port
    };

    let rt = tokio::runtime::Runtime::new().expect("tokio runtime");
    let engine = rt
        .block_on(BeamEngine::start(
            data_dir,
            downloads_dir,
            args.port,
            media_port,
            args.name,
        ))
        .expect("Failed to start BeamEngine");
    let engine = Arc::new(engine);

    let initial_daemon = rt.block_on(async {
        engine.ctx.store.lock().await.state.daemon_enabled
    });
    let daemon_enabled = Arc::new(RwLock::new(initial_daemon));

    let engine_events = engine.clone();
    let daemon_for_window = daemon_enabled.clone();
    let initial_send = args.send.clone();

    tauri::Builder::default()
        .plugin(tauri_plugin_notification::init())
        .manage(AppState {
            engine: engine.clone(),
            daemon_enabled,
        })
        .setup(move |app| {
            let app_handle = app.handle().clone();

            // System Tray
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

            // Forward BeamEvents to React frontend & show native toast notifications on receive
            let mut rx = engine_events.subscribe_events();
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
            let mut link_rx = engine_events.subscribe_links();
            let handle_link = app_handle.clone();
            tauri::async_runtime::spawn(async move {
                while let Ok(status) = link_rx.recv().await {
                    let _ = handle_link.emit("beam://link-status", &status);
                }
            });

            if let Some(send_path) = initial_send {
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
        .on_window_event(move |window, event| {
            if let WindowEvent::CloseRequested { api, .. } = event {
                let daemon = daemon_for_window.try_read().map(|g| *g).unwrap_or(true);
                if daemon {
                    api.prevent_close();
                    let _ = window.hide();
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
        ])
        .run(tauri::generate_context!())
        .expect("error while running BEAM desktop");
}

fn dirs_data_dir(port: u16) -> PathBuf {
    let base = std::env::var("LOCALAPPDATA")
        .map(PathBuf::from)
        .unwrap_or_else(|_| PathBuf::from("."));
    if port == 49152 {
        base.join("BEAM")
    } else {
        base.join(format!("BEAM-{port}"))
    }
}
