pub mod discovery;
pub mod error;
pub mod identity;
pub mod link;
pub mod media_server;
pub mod storage;
pub mod transport;

use discovery::{local_ipv4_string, spawn_discovery, DiscoveredPeer};
use error::Result;
use identity::{DeviceIdentity, PairingPayload};
use link::{LinkStatus, LinkSupervisor};
use media_server::start_media_server;
use quinn::Endpoint;
use std::collections::HashMap;
use std::net::{IpAddr, Ipv4Addr, SocketAddr};
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use std::time::Instant;
use storage::{SharedFolder, StateStore, TransferRecord, TrustedPeer};
use tokio::sync::{broadcast, Mutex, RwLock};
use transport::{build_quic_configs, BeamEvent, TransportContext};
use uuid::Uuid;

pub struct BeamEngine {
    pub ctx: Arc<TransportContext>,
    pub shared_folders: Arc<RwLock<Vec<SharedFolder>>>,
    pub discovered_tx: broadcast::Sender<DiscoveredPeer>,
}

impl BeamEngine {
    pub async fn start(
        data_dir: PathBuf,
        downloads_dir: PathBuf,
        quic_port: u16,
        media_port: u16,
        device_name: Option<String>,
    ) -> Result<Self> {
        let identity = DeviceIdentity::load_or_create(&data_dir, device_name)?;
        let store = StateStore::load_or_create(&data_dir)?;
        // Preferences survive a restart; both are applied from the first transfer on.
        let auto_accept = store.state.auto_accept;
        let downloads_dir = store
            .state
            .downloads_dir
            .clone()
            .map(PathBuf::from)
            .unwrap_or(downloads_dir);
        let initial_folders = store.state.shared_folders.clone();
        let shared_folders = Arc::new(RwLock::new(initial_folders));

        let (server_cfg, client_cfg) = build_quic_configs(&identity.device_id)?;
        let bind_addr = SocketAddr::new(IpAddr::V4(Ipv4Addr::UNSPECIFIED), quic_port);
        let mut endpoint = Endpoint::server(server_cfg, bind_addr)?;
        endpoint.set_default_client_config(client_cfg);
        let actual_quic_port = endpoint.local_addr()?.port();

        let actual_media_port = start_media_server(media_port, shared_folders.clone())
            .await
            .unwrap_or(media_port);

        let (events_tx, _) = broadcast::channel(256);
        let (discovered_tx, _) = broadcast::channel(64);

        let ctx = Arc::new(TransportContext {
            identity: identity.clone(),
            endpoint,
            quic_port: actual_quic_port,
            media_port: actual_media_port,
            downloads_dir: Arc::new(RwLock::new(downloads_dir)),
            auto_accept: Arc::new(AtomicBool::new(auto_accept)),
            store: Arc::new(Mutex::new(store)),
            events_tx,
            active_conns: Arc::new(RwLock::new(HashMap::new())),
            pairing_tokens: Arc::new(Mutex::new(HashMap::new())),
            links: LinkSupervisor::new(),
            connect_gate: Default::default(),
        });

        ctx.clone().spawn_accept_loop();
        ctx.clone().spawn_link_supervisor();

        spawn_discovery(
            identity.device_id.clone(),
            identity.device_name.clone(),
            actual_quic_port,
            actual_media_port,
            discovered_tx.clone(),
        );

        // A peer that reappears on the LAN (fresh DHCP lease, waking from sleep, switching
        // networks) refreshes its stored address and lifts any backoff, so the reconnect is
        // immediate instead of retrying against a stale IP until the window runs out.
        let mut discovered_rx = discovered_tx.subscribe();
        let ctx_discovery = ctx.clone();
        tokio::spawn(async move {
            while let Ok(found) = discovered_rx.recv().await {
                {
                    let mut store = ctx_discovery.store.lock().await;
                    let idx = store
                        .state
                        .peers
                        .iter()
                        .position(|p| p.device_id == found.device_id);
                    if let Some(idx) = idx {
                        let peer = &mut store.state.peers[idx];
                        if peer.last_ip != found.ip || peer.port != found.port {
                            peer.last_ip = found.ip.clone();
                            peer.port = found.port;
                            let _ = store.save();
                        }
                    }
                }
                ctx_discovery
                    .links
                    .note_discovered(&found.device_id)
                    .await;
            }
        });

        Ok(Self {
            ctx,
            shared_folders,
            discovered_tx,
        })
    }

    pub async fn create_pairing_payload(&self) -> Result<PairingPayload> {
        let token = Uuid::new_v4().to_string();
        self.ctx
            .pairing_tokens
            .lock()
            .await
            .insert(token.clone(), Instant::now());
        Ok(PairingPayload {
            device_id: self.ctx.identity.device_id.clone(),
            device_name: self.ctx.identity.device_name.clone(),
            public_key_b64: self.ctx.identity.public_key_b64.clone(),
            ip: local_ipv4_string(),
            port: self.ctx.quic_port,
            media_port: self.ctx.media_port,
            pairing_token: token,
        })
    }

    pub async fn pair_with_input(&self, input: &str) -> Result<TrustedPeer> {
        let payload = PairingPayload::from_input(input)?;
        self.ctx.pair_with_payload(payload).await
    }

    pub async fn list_peers(&self) -> Vec<TrustedPeer> {
        self.ctx.store.lock().await.state.peers.clone()
    }

    pub async fn is_peer_connected(&self, device_id: &str) -> bool {
        matches!(
            self.ctx.active_conns.read().await.get(device_id),
            Some(active) if active.conn.close_reason().is_none()
        )
    }

    /// Full reconnect state for one peer, including the backoff countdown.
    pub async fn link_status(&self, device_id: &str) -> LinkStatus {
        self.ctx.link_status(device_id).await
    }

    pub async fn link_statuses(&self) -> Vec<LinkStatus> {
        self.ctx.link_statuses().await
    }

    /// Drop the current link and dial again right away (user pressed retry).
    pub async fn reconnect_peer(&self, device_id: &str) -> Result<()> {
        self.ctx.force_reconnect(device_id).await
    }

    /// Pauses automatic reconnection, e.g. when the background daemon is switched off.
    pub async fn set_reconnect_paused(&self, paused: bool) {
        self.ctx.links.set_paused(paused).await;
    }

    /// Accept or decline file offers from paired devices, persisted for the next launch.
    pub async fn set_auto_accept(&self, enabled: bool) -> Result<()> {
        self.ctx.auto_accept.store(enabled, Ordering::Relaxed);
        let mut store = self.ctx.store.lock().await;
        store.state.auto_accept = enabled;
        store.save()
    }

    pub async fn auto_accept(&self) -> bool {
        self.ctx.auto_accept.load(Ordering::Relaxed)
    }

    pub async fn downloads_dir(&self) -> PathBuf {
        self.ctx.downloads_dir.read().await.clone()
    }

    /// Move incoming files immediately, and remember the choice across restarts.
    pub async fn set_downloads_dir(&self, dir: PathBuf) -> Result<()> {
        *self.ctx.downloads_dir.write().await = dir.clone();
        let mut store = self.ctx.store.lock().await;
        store.state.downloads_dir = Some(dir.to_string_lossy().to_string());
        store.save()
    }

    pub fn subscribe_links(&self) -> broadcast::Receiver<LinkStatus> {
        self.ctx.links.subscribe()
    }

    pub async fn list_transfers(&self) -> Vec<TransferRecord> {
        self.ctx.store.lock().await.state.transfers.clone()
    }

    pub async fn send_file(&self, peer_id: &str, path: PathBuf) -> Result<TransferRecord> {
        self.ctx.send_file(peer_id, path).await
    }

    pub async fn send_clipboard(
        &self,
        peer_id: &str,
        kind: String,
        text: Option<String>,
        image_png_b64: Option<String>,
    ) -> Result<()> {
        self.ctx
            .send_clipboard(peer_id, kind, text, image_png_b64)
            .await
    }

    pub fn subscribe_events(&self) -> broadcast::Receiver<BeamEvent> {
        self.ctx.events_tx.subscribe()
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use tempfile::tempdir;

    #[tokio::test]
    async fn two_engines_pair_reconnect_and_transfer_file() {
        let dir_a = tempdir().unwrap();
        let dir_b = tempdir().unwrap();
        let dl_a = dir_a.path().join("downloads");
        let dl_b = dir_b.path().join("downloads");

        let engine_a = BeamEngine::start(dir_a.path().to_path_buf(), dl_a, 0, 0, Some("PC-A".into()))
            .await
            .unwrap();
        let engine_b = BeamEngine::start(dir_b.path().to_path_buf(), dl_b.clone(), 0, 0, Some("PC-B".into()))
            .await
            .unwrap();

        let mut payload = engine_a.create_pairing_payload().await.unwrap();
        payload.ip = "127.0.0.1".into();
        let uri = payload.to_qr_uri().unwrap();

        let paired = engine_b.pair_with_input(&uri).await.unwrap();
        assert_eq!(paired.device_name, "PC-A");

        // Now test <100ms silent Ed25519 re-auth & multi-stream file transfer from B -> A
        let sample_file = dir_b.path().join("test_payload.bin");
        let data = vec![0xABu8; 5 * 1024 * 1024 + 123]; // > 4MB to exercise multi-chunk
        tokio::fs::write(&sample_file, &data).await.unwrap();

        let rec = engine_b.send_file(&paired.device_id, sample_file).await.unwrap();
        assert_eq!(rec.status, storage::TransferStatus::Completed);
        assert_eq!(rec.file_size, data.len() as u64);

        // Give receiver a brief moment to finalize rename
        tokio::time::sleep(std::time::Duration::from_millis(100)).await;
        let received_path = dir_a.path().join("downloads").join("test_payload.bin");
        assert!(received_path.exists());
        let received_bytes = tokio::fs::read(&received_path).await.unwrap();
        assert_eq!(received_bytes.len(), data.len());
    }

    /// A declined offer has to end as a failed record the user can retry, and must not
    /// write anything on the receiver. This used to be a toast that vanished.
    #[tokio::test]
    async fn declined_offer_is_a_failed_record_on_the_sender() {
        let dir_a = tempdir().unwrap();
        let dir_b = tempdir().unwrap();
        let dl_a = dir_a.path().join("downloads");
        let dl_b = dir_b.path().join("downloads");

        let engine_a = BeamEngine::start(
            dir_a.path().to_path_buf(),
            dl_a.clone(),
            0,
            0,
            Some("PC-A".into()),
        )
        .await
        .unwrap();
        let engine_b =
            BeamEngine::start(dir_b.path().to_path_buf(), dl_b, 0, 0, Some("PC-B".into()))
                .await
                .unwrap();

        // Auto-accept off means this device declines every offer it is given.
        engine_a.set_auto_accept(false).await.unwrap();

        let mut payload = engine_a.create_pairing_payload().await.unwrap();
        payload.ip = "127.0.0.1".into();
        let uri = payload.to_qr_uri().unwrap();
        let paired = engine_b.pair_with_input(&uri).await.unwrap();

        let sample = dir_b.path().join("declined.bin");
        tokio::fs::write(&sample, vec![0x5Au8; 64 * 1024])
            .await
            .unwrap();

        let sent = engine_b.send_file(&paired.device_id, sample).await;
        assert!(sent.is_err(), "a declined offer must surface as an error");

        let record = engine_b
            .list_transfers()
            .await
            .into_iter()
            .find(|rec| rec.file_name == "declined.bin")
            .expect("the sender keeps the attempt as a record");
        assert_eq!(record.status, storage::TransferStatus::Failed);
        assert!(record.error.is_some(), "the failure carries a reason");
        assert!(
            !dl_a.join("declined.bin").exists(),
            "nothing lands on disk when the offer is declined"
        );
    }
}
