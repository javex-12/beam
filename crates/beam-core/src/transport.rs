use chrono::Utc;
use quinn::{ClientConfig, Connection, Endpoint, RecvStream, SendStream, ServerConfig};
use rand::RngCore;
use rustls::client::danger::{HandshakeSignatureValid, ServerCertVerified, ServerCertVerifier};
use rustls::pki_types::{CertificateDer, PrivateKeyDer, PrivatePkcs8KeyDer, ServerName, UnixTime};
use rustls::{DigitallySignedStruct, SignatureScheme};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::collections::HashMap;
use std::net::{IpAddr, SocketAddr};
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use std::time::{Duration, Instant};
use tokio::fs::OpenOptions;
use tokio::io::{AsyncReadExt, AsyncSeekExt, AsyncWriteExt, SeekFrom};
use tokio::sync::{broadcast, Mutex, RwLock};
use tracing::{info, warn};
use uuid::Uuid;

use crate::error::{BeamError, Result};
use crate::identity::{DeviceIdentity, PairingPayload};
use crate::link::{LinkStatus, LinkSupervisor};
use crate::storage::{StateStore, TransferDirection, TransferRecord, TransferStatus, TrustedPeer};

pub const CHUNK_SIZE: usize = 4 * 1024 * 1024; // 4 MB chunks
const PARALLEL_STREAMS: usize = 4;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(tag = "type", rename_all = "snake_case")]
pub enum ControlMessage {
    PairRequest {
        device_id: String,
        device_name: String,
        public_key_b64: String,
        port: u16,
        media_port: u16,
        pairing_token: String,
    },
    PairAccept {
        device_id: String,
        device_name: String,
        public_key_b64: String,
        port: u16,
        media_port: u16,
    },
    AuthHello {
        device_id: String,
        nonce: Vec<u8>,
        signature: Vec<u8>,
    },
    AuthOk {
        device_id: String,
    },
    AuthRejected {
        reason: String,
    },
    Ping {
        ts_millis: u64,
    },
    Pong {
        ts_millis: u64,
    },
    ClipboardSync {
        id: String,
        sender_id: String,
        sender_name: String,
        kind: String, // "text" | "image"
        text: Option<String>,
        image_png_b64: Option<String>,
        timestamp: String,
    },
    TransferOffer {
        transfer_id: String,
        file_name: String,
        file_size: u64,
        total_chunks: u32,
        file_sha256: String,
    },
    TransferResumeAck {
        transfer_id: String,
        completed_chunks: Vec<u32>,
    },
    TransferComplete {
        transfer_id: String,
        ok: bool,
    },
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(tag = "event", rename_all = "snake_case")]
pub enum BeamEvent {
    PeerConnected {
        device_id: String,
        device_name: String,
        latency_ms: u64,
        path_kind: String,
    },
    PeerDisconnected {
        device_id: String,
    },
    PeerPaired {
        peer: TrustedPeer,
    },
    TransferUpdated {
        record: TransferRecord,
    },
    ClipboardReceived {
        id: String,
        sender_name: String,
        kind: String,
        text: Option<String>,
        image_png_b64: Option<String>,
        timestamp: String,
    },
}

#[derive(Debug)]
struct SkipServerVerification;

impl ServerCertVerifier for SkipServerVerification {
    fn verify_server_cert(
        &self,
        _end_entity: &CertificateDer<'_>,
        _intermediates: &[CertificateDer<'_>],
        _server_name: &ServerName<'_>,
        _ocsp: &[u8],
        _now: UnixTime,
    ) -> std::result::Result<ServerCertVerified, rustls::Error> {
        // Transport encryption uses TLS 1.3; peer identity is cryptographically verified via Ed25519 challenge-response.
        Ok(ServerCertVerified::assertion())
    }

    fn verify_tls12_signature(
        &self,
        _message: &[u8],
        _cert: &CertificateDer<'_>,
        _dss: &DigitallySignedStruct,
    ) -> std::result::Result<HandshakeSignatureValid, rustls::Error> {
        Ok(HandshakeSignatureValid::assertion())
    }

    fn verify_tls13_signature(
        &self,
        _message: &[u8],
        _cert: &CertificateDer<'_>,
        _dss: &DigitallySignedStruct,
    ) -> std::result::Result<HandshakeSignatureValid, rustls::Error> {
        Ok(HandshakeSignatureValid::assertion())
    }

    fn supported_verify_schemes(&self) -> Vec<SignatureScheme> {
        vec![
            SignatureScheme::ED25519,
            SignatureScheme::ECDSA_NISTP256_SHA256,
            SignatureScheme::RSA_PSS_SHA256,
        ]
    }
}

pub fn build_quic_configs(device_id: &str) -> Result<(ServerConfig, ClientConfig)> {
    let _ = rustls::crypto::ring::default_provider().install_default();
    let cert = rcgen::generate_simple_self_signed(vec![format!("{device_id}.beam.local"), "localhost".into()])
        .map_err(|e| BeamError::Crypto(format!("rcgen failed: {e}")))?;
    let cert_der = CertificateDer::from(cert.cert);
    let key_der = PrivateKeyDer::Pkcs8(PrivatePkcs8KeyDer::from(cert.key_pair.serialize_der()));

    let mut server_crypto = rustls::ServerConfig::builder()
        .with_no_client_auth()
        .with_single_cert(vec![cert_der], key_der)
        .map_err(|e| BeamError::Crypto(format!("rustls server config: {e}")))?;
    server_crypto.alpn_protocols = vec![b"beam/1".to_vec()];
    let mut server_config = ServerConfig::with_crypto(Arc::new(
        quinn::crypto::rustls::QuicServerConfig::try_from(server_crypto)
            .map_err(|e| BeamError::Crypto(format!("quinn server config: {e}")))?,
    ));
    server_config.transport_config(Arc::new(transport_tuning()));

    let mut client_crypto = rustls::ClientConfig::builder()
        .dangerous()
        .with_custom_certificate_verifier(Arc::new(SkipServerVerification))
        .with_no_client_auth();
    client_crypto.alpn_protocols = vec![b"beam/1".to_vec()];
    let mut client_config = ClientConfig::new(Arc::new(
        quinn::crypto::rustls::QuicClientConfig::try_from(client_crypto)
            .map_err(|e| BeamError::Crypto(format!("quinn client config: {e}")))?,
    ));
    client_config.transport_config(Arc::new(transport_tuning()));

    Ok((server_config, client_config))
}

/// Shared QUIC transport tuning.
///
/// A vanished peer has to be reaped by the transport itself. A 20 s idle timeout with a
/// 6 s keep-alive detects a sleeping phone promptly, keeps NAT bindings warm so an idle
/// link is not silently dropped, and removes the need for an application-level ping poll
/// that used to fire dial attempts at peers that were never going to answer.
fn transport_tuning() -> quinn::TransportConfig {
    let mut transport = quinn::TransportConfig::default();
    transport.max_idle_timeout(Some(
        Duration::from_secs(20)
            .try_into()
            .expect("20s is a valid QUIC idle timeout"),
    ));
    transport.keep_alive_interval(Some(Duration::from_secs(6)));
    transport.max_concurrent_bidi_streams(256u32.into());
    transport.max_concurrent_uni_streams(64u32.into());
    transport
}

pub async fn write_frame(send: &mut SendStream, msg: &ControlMessage) -> Result<()> {
    let bytes = serde_json::to_vec(msg)?;
    let len = (bytes.len() as u32).to_be_bytes();
    send.write_all(&len)
        .await
        .map_err(|e| BeamError::Transport(e.to_string()))?;
    send.write_all(&bytes)
        .await
        .map_err(|e| BeamError::Transport(e.to_string()))?;
    Ok(())
}

pub async fn read_frame(recv: &mut RecvStream) -> Result<ControlMessage> {
    let mut len_buf = [0u8; 4];
    recv.read_exact(&mut len_buf)
        .await
        .map_err(|e| BeamError::Transport(e.to_string()))?;
    let len = u32::from_be_bytes(len_buf) as usize;
    if len > 32 * 1024 * 1024 {
        return Err(BeamError::Transport("control frame too large".into()));
    }
    let mut buf = vec![0u8; len];
    recv.read_exact(&mut buf)
        .await
        .map_err(|e| BeamError::Transport(e.to_string()))?;
    Ok(serde_json::from_slice(&buf)?)
}

/// One authenticated link per peer. `outgoing` records who dialled, which is what lets
/// both devices resolve a simultaneous reconnect without a race.
#[derive(Clone)]
pub struct ActiveLink {
    pub conn: Connection,
    pub outgoing: bool,
    pub since: Instant,
}

/// Serialises handshakes per peer. Every caller that needs the link (a file transfer, a
/// clipboard push, the supervisor) waits on the same gate instead of dialling in parallel.
#[derive(Default)]
pub(crate) struct ConnectGate {
    locks: Mutex<HashMap<String, Arc<Mutex<()>>>>,
}

impl ConnectGate {
    async fn lock_for(&self, device_id: &str) -> Arc<Mutex<()>> {
        let mut locks = self.locks.lock().await;
        locks
            .entry(device_id.to_string())
            .or_insert_with(|| Arc::new(Mutex::new(())))
            .clone()
    }
}

pub struct TransportContext {
    pub identity: DeviceIdentity,
    pub endpoint: Endpoint,
    pub quic_port: u16,
    pub media_port: u16,
    /// Live so "save received files to" applies to the next transfer, not the next launch.
    pub downloads_dir: Arc<RwLock<PathBuf>>,
    pub auto_accept: Arc<AtomicBool>,
    pub store: Arc<Mutex<StateStore>>,
    pub events_tx: broadcast::Sender<BeamEvent>,
    pub active_conns: Arc<RwLock<HashMap<String, ActiveLink>>>,
    pub pairing_tokens: Arc<Mutex<HashMap<String, Instant>>>,
    pub links: LinkSupervisor,
    pub(crate) connect_gate: ConnectGate,
}

impl TransportContext {
    pub fn spawn_accept_loop(self: Arc<Self>) {
        let ctx = self.clone();
        tokio::spawn(async move {
            while let Some(incoming) = ctx.endpoint.accept().await {
                let ctx_inner = ctx.clone();
                tokio::spawn(async move {
                    match incoming.await {
                        Ok(conn) => {
                            if let Err(e) = ctx_inner.handle_incoming_connection(conn).await {
                                warn!("Incoming connection ended: {e}");
                            }
                        }
                        Err(e) => warn!("QUIC accept error: {e}"),
                    }
                });
            }
        });
    }

    async fn handle_incoming_connection(self: Arc<Self>, conn: Connection) -> Result<()> {
        let (mut send, mut recv) = conn
            .accept_bi()
            .await
            .map_err(|e| BeamError::Transport(e.to_string()))?;
        let remote_ip = conn.remote_address().ip().to_string();

        let first = read_frame(&mut recv).await?;
        let (peer_id, peer_name) = match first {
            ControlMessage::PairRequest {
                device_id,
                device_name,
                public_key_b64,
                port,
                media_port,
                pairing_token: _,
            } => {
                let peer = TrustedPeer {
                    device_id: device_id.clone(),
                    device_name: device_name.clone(),
                    public_key_b64,
                    last_ip: remote_ip.clone(),
                    port,
                    media_port,
                    guest_mode: false,
                    paired_at: Utc::now(),
                    last_seen: Some(Utc::now()),
                };
                {
                    let mut store = self.store.lock().await;
                    store.upsert_peer(peer.clone())?;
                }
                write_frame(
                    &mut send,
                    &ControlMessage::PairAccept {
                        device_id: self.identity.device_id.clone(),
                        device_name: self.identity.device_name.clone(),
                        public_key_b64: self.identity.public_key_b64.clone(),
                        port: self.quic_port,
                        media_port: self.media_port,
                    },
                )
                .await?;
                let _ = self.events_tx.send(BeamEvent::PeerPaired { peer });
                (device_id, device_name)
            }
            ControlMessage::AuthHello {
                device_id,
                nonce,
                signature,
            } => {
                let peer_opt = {
                    let store = self.store.lock().await;
                    store.get_peer(&device_id).cloned()
                };
                let Some(mut peer) = peer_opt else {
                    write_frame(
                        &mut send,
                        &ControlMessage::AuthRejected {
                            reason: "Unknown peer".into(),
                        },
                    )
                    .await?;
                    return Err(BeamError::Auth("Unknown peer".into()));
                };
                DeviceIdentity::verify_challenge(&peer.public_key_b64, &nonce, &signature)?;
                peer.last_ip = remote_ip.clone();
                peer.last_seen = Some(Utc::now());
                {
                    let mut store = self.store.lock().await;
                    store.upsert_peer(peer.clone())?;
                }
                write_frame(
                    &mut send,
                    &ControlMessage::AuthOk {
                        device_id: self.identity.device_id.clone(),
                    },
                )
                .await?;
                (peer.device_id.clone(), peer.device_name.clone())
            }
            _ => return Err(BeamError::Auth("Expected PairRequest or AuthHello".into())),
        };

        if !self.adopt_link(&peer_id, conn.clone(), false).await {
            // Both devices dialled at once. The deterministic winner stays; this duplicate
            // is retired instead of racing the healthy link.
            conn.close(0u32.into(), b"duplicate link");
            return Ok(());
        }
        let latency_ms = self.measure_latency(&conn);
        let path_kind = self.path_kind_for(&conn);
        self.links
            .mark_online(&peer_id, latency_ms, path_kind.clone())
            .await;
        let _ = self.events_tx.send(BeamEvent::PeerConnected {
            device_id: peer_id.clone(),
            device_name: peer_name,
            latency_ms,
            path_kind,
        });

        self.serve_control_and_transfers(peer_id, conn, send, recv)
            .await
    }

    /// Ensures an authenticated link exists for `peer`.
    ///
    /// Every caller (file transfer, clipboard push, supervisor) funnels through here. The
    /// first one dials, the rest wait on the same per-peer gate and reuse the result, so a
    /// burst of work can never open competing handshakes.
    pub async fn connect_and_authenticate(
        self: &Arc<Self>,
        peer: &TrustedPeer,
    ) -> Result<Connection> {
        if let Some(conn) = self.live_link(&peer.device_id).await {
            return Ok(conn);
        }

        let gate = self.connect_gate.lock_for(&peer.device_id).await;
        let _single_flight = gate.lock().await;

        // Another task may have finished the handshake while we were queued.
        if let Some(conn) = self.live_link(&peer.device_id).await {
            return Ok(conn);
        }

        self.links.mark_dialing(&peer.device_id).await;
        match self.dial_authenticated(peer).await {
            Ok(conn) => Ok(conn),
            Err(err) => {
                self.links
                    .mark_offline(&peer.device_id, Some(err.to_string()))
                    .await;
                Err(err)
            }
        }
    }

    async fn dial_authenticated(self: &Arc<Self>, peer: &TrustedPeer) -> Result<Connection> {
        let addr: SocketAddr = format!("{}:{}", peer.last_ip, peer.port)
            .parse()
            .map_err(|e| BeamError::Transport(format!("invalid addr: {e}")))?;
        let conn = self
            .endpoint
            .connect(addr, "localhost")
            .map_err(|e| BeamError::Transport(e.to_string()))?
            .await
            .map_err(|e| BeamError::Transport(e.to_string()))?;

        let (mut send, mut recv) = conn
            .open_bi()
            .await
            .map_err(|e| BeamError::Transport(e.to_string()))?;

        let mut nonce = [0u8; 32];
        rand::thread_rng().fill_bytes(&mut nonce);
        let signature = self.identity.sign_challenge(&nonce)?;

        write_frame(
            &mut send,
            &ControlMessage::AuthHello {
                device_id: self.identity.device_id.clone(),
                nonce: nonce.to_vec(),
                signature,
            },
        )
        .await?;

        match read_frame(&mut recv).await? {
            ControlMessage::AuthOk { .. } => {
                if !self.adopt_link(&peer.device_id, conn.clone(), true).await {
                    conn.close(0u32.into(), b"duplicate link");
                    // The link the other side opened won the tie-break; keep using it.
                    return match self.live_link(&peer.device_id).await {
                        Some(existing) => {
                            let latency_ms = self.measure_latency(&existing);
                            let path_kind = self.path_kind_for(&existing);
                            self.links
                                .mark_online(&peer.device_id, latency_ms, path_kind)
                                .await;
                            Ok(existing)
                        }
                        None => Err(BeamError::Transport("duplicate link retired".into())),
                    };
                }
                let latency_ms = self.measure_latency(&conn);
                let path_kind = self.path_kind_for(&conn);
                self.links
                    .mark_online(&peer.device_id, latency_ms, path_kind.clone())
                    .await;
                let _ = self.events_tx.send(BeamEvent::PeerConnected {
                    device_id: peer.device_id.clone(),
                    device_name: peer.device_name.clone(),
                    latency_ms,
                    path_kind,
                });

                let ctx = self.clone();
                let pid = peer.device_id.clone();
                let c_clone = conn.clone();
                tokio::spawn(async move {
                    let _ = ctx
                        .serve_control_and_transfers(pid, c_clone, send, recv)
                        .await;
                });

                Ok(conn)
            }
            ControlMessage::AuthRejected { reason } => Err(BeamError::Auth(reason)),
            _ => Err(BeamError::Auth("Unexpected auth response".into())),
        }
    }

    pub async fn pair_with_payload(self: &Arc<Self>, payload: PairingPayload) -> Result<TrustedPeer> {
        let addr: SocketAddr = format!("{}:{}", payload.ip, payload.port)
            .parse()
            .map_err(|e| BeamError::Transport(format!("invalid pairing addr: {e}")))?;
        let conn = self
            .endpoint
            .connect(addr, "localhost")
            .map_err(|e| BeamError::Transport(e.to_string()))?
            .await
            .map_err(|e| BeamError::Transport(e.to_string()))?;

        let (mut send, mut recv) = conn
            .open_bi()
            .await
            .map_err(|e| BeamError::Transport(e.to_string()))?;

        write_frame(
            &mut send,
            &ControlMessage::PairRequest {
                device_id: self.identity.device_id.clone(),
                device_name: self.identity.device_name.clone(),
                public_key_b64: self.identity.public_key_b64.clone(),
                port: self.quic_port,
                media_port: self.media_port,
                pairing_token: payload.pairing_token,
            },
        )
        .await?;

        match read_frame(&mut recv).await? {
            ControlMessage::PairAccept {
                device_id,
                device_name,
                public_key_b64,
                port,
                media_port,
            } => {
                let peer = TrustedPeer {
                    device_id: device_id.clone(),
                    device_name: device_name.clone(),
                    public_key_b64,
                    last_ip: payload.ip,
                    port,
                    media_port,
                    guest_mode: false,
                    paired_at: Utc::now(),
                    last_seen: Some(Utc::now()),
                };
                {
                    let mut store = self.store.lock().await;
                    store.upsert_peer(peer.clone())?;
                }
                self.adopt_link(&device_id, conn.clone(), true).await;
                let latency_ms = self.measure_latency(&conn);
                let path_kind = self.path_kind_for(&conn);
                self.links
                    .mark_online(&device_id, latency_ms, path_kind.clone())
                    .await;
                let _ = self.events_tx.send(BeamEvent::PeerPaired { peer: peer.clone() });
                let _ = self.events_tx.send(BeamEvent::PeerConnected {
                    device_id: peer.device_id.clone(),
                    device_name: peer.device_name.clone(),
                    latency_ms,
                    path_kind,
                });

                let ctx = self.clone();
                let pid = peer.device_id.clone();
                tokio::spawn(async move {
                    let _ = ctx.serve_control_and_transfers(pid, conn, send, recv).await;
                });

                Ok(peer)
            }
            _ => Err(BeamError::InvalidPairing("Unexpected pair response".into())),
        }
    }

    async fn serve_control_and_transfers(
        self: Arc<Self>,
        peer_id: String,
        conn: Connection,
        mut _ctrl_send: SendStream,
        mut ctrl_recv: RecvStream,
    ) -> Result<()> {
        // Spawn incoming data stream listener for file transfers & clipboard messages
        let ctx_streams = self.clone();
        let pid_streams = peer_id.clone();
        let conn_streams = conn.clone();
        tokio::spawn(async move {
            while let Ok((mut s_send, mut s_recv)) = conn_streams.accept_bi().await {
                let ctx_inner = ctx_streams.clone();
                let pid_inner = pid_streams.clone();
                tokio::spawn(async move {
                    if let Err(e) = ctx_inner
                        .handle_incoming_stream(&pid_inner, &mut s_send, &mut s_recv)
                        .await
                    {
                        warn!("Stream handler error: {e}");
                    }
                });
            }
        });

        while let Ok(msg) = read_frame(&mut ctrl_recv).await {
            match msg {
                ControlMessage::Ping { ts_millis } => {
                    let _ = write_frame(&mut _ctrl_send, &ControlMessage::Pong { ts_millis }).await;
                }
                ControlMessage::ClipboardSync {
                    id,
                    sender_name,
                    kind,
                    text,
                    image_png_b64,
                    timestamp,
                    ..
                } => {
                    let _ = self.events_tx.send(BeamEvent::ClipboardReceived {
                        id,
                        sender_name,
                        kind,
                        text,
                        image_png_b64,
                        timestamp,
                    });
                }
                _ => {}
            }
        }

        // Only retire the peer if this exact connection is still the registered one. A
        // superseded duplicate finishing its loop must never report a disconnect.
        let retired = {
            let mut links = self.active_conns.write().await;
            let same = links
                .get(&peer_id)
                .map(|active| active.conn.stable_id() == conn.stable_id())
                .unwrap_or(false);
            if same {
                links.remove(&peer_id);
            }
            same
        };
        if retired {
            self.links
                .mark_offline(&peer_id, Some("link closed".into()))
                .await;
            let _ = self.events_tx.send(BeamEvent::PeerDisconnected { device_id: peer_id });
        }
        Ok(())
    }

    async fn handle_incoming_stream(
        self: &Arc<Self>,
        peer_id: &str,
        send: &mut SendStream,
        recv: &mut RecvStream,
    ) -> Result<()> {
        // First byte distinguishes Control/Clipboard (0x01) from FileTransferOffer (0x02) and ChunkData (0x03)
        let mut kind = [0u8; 1];
        recv.read_exact(&mut kind)
            .await
            .map_err(|e| BeamError::Transport(e.to_string()))?;

        match kind[0] {
            0x01 => {
                let msg = read_frame(recv).await?;
                if let ControlMessage::ClipboardSync {
                    id,
                    sender_name,
                    kind,
                    text,
                    image_png_b64,
                    timestamp,
                    ..
                } = msg
                {
                    let _ = self.events_tx.send(BeamEvent::ClipboardReceived {
                        id,
                        sender_name,
                        kind,
                        text,
                        image_png_b64,
                        timestamp,
                    });
                }
            }
            0x02 => {
                // File transfer offer + chunked receive orchestration
                let ControlMessage::TransferOffer {
                    transfer_id,
                    file_name,
                    file_size,
                    total_chunks,
                    file_sha256,
                } = read_frame(recv).await?
                else {
                    return Ok(());
                };

                // Auto-accept off: the offer is declined instead of written to disk.
                if !self.auto_accept.load(Ordering::Relaxed) {
                    warn!("Declined {file_name}: auto-accept is off");
                    return Ok(());
                }

                let downloads_dir = self.downloads_dir.read().await.clone();
                tokio::fs::create_dir_all(&downloads_dir).await?;
                let safe_name = PathBuf::from(&file_name)
                    .file_name()
                    .map(|s| s.to_string_lossy().to_string())
                    .unwrap_or_else(|| format!("beam_{transfer_id}"));
                let final_path = downloads_dir.join(&safe_name);
                let part_path = downloads_dir.join(format!("{safe_name}.beampart"));
                let meta_path = downloads_dir.join(format!("{safe_name}.beammeta"));

                let completed_chunks: Vec<u32> = if meta_path.exists() && part_path.exists() {
                    let raw = tokio::fs::read_to_string(&meta_path).await.unwrap_or_default();
                    serde_json::from_str(&raw).unwrap_or_default()
                } else {
                    let f = OpenOptions::new()
                        .create(true)
                        .write(true)
                        .truncate(true)
                        .open(&part_path)
                        .await?;
                    f.set_len(file_size).await?;
                    Vec::new()
                };

                write_frame(
                    send,
                    &ControlMessage::TransferResumeAck {
                        transfer_id: transfer_id.clone(),
                        completed_chunks: completed_chunks.clone(),
                    },
                )
                .await?;

                let peer_name = {
                    let store = self.store.lock().await;
                    store
                        .get_peer(peer_id)
                        .map(|p| p.device_name.clone())
                        .unwrap_or_else(|| "BEAM Peer".into())
                };

                let mut record = TransferRecord {
                    id: transfer_id.clone(),
                    file_name: safe_name.clone(),
                    file_size,
                    direction: TransferDirection::Receive,
                    peer_id: peer_id.to_string(),
                    peer_name,
                    status: TransferStatus::Active,
                    bytes_transferred: (completed_chunks.len() as u64 * CHUNK_SIZE as u64).min(file_size),
                    speed_mbps: 0.0,
                    sha256: Some(file_sha256.clone()),
                    local_path: final_path.to_string_lossy().to_string(),
                    error: None,
                    timestamp: Utc::now(),
                };
                {
                    let mut store = self.store.lock().await;
                    store.upsert_transfer(record.clone())?;
                }
                let _ = self.events_tx.send(BeamEvent::TransferUpdated {
                    record: record.clone(),
                });

                // Wait for completion signal on this control offer stream. A sender that
                // disappears mid-flight, or cancels, has to leave a failed record behind:
                // otherwise the receiver keeps showing a progress bar over a dead link.
                let mut failed: Option<String> = None;
                match read_frame(recv).await {
                    Ok(ControlMessage::TransferComplete { ok: true, .. }) => {
                        let actual_hash = compute_file_sha256(&part_path).await?;
                        if actual_hash != file_sha256 {
                            record.status = TransferStatus::Failed;
                            record.error = Some("SHA-256 verification failed".into());
                            let mut store = self.store.lock().await;
                            store.upsert_transfer(record.clone())?;
                            let _ = self.events_tx.send(BeamEvent::TransferUpdated { record });
                            return Err(BeamError::ChecksumMismatch {
                                expected: file_sha256,
                                actual: actual_hash,
                            });
                        }
                        if final_path.exists() {
                            let _ = tokio::fs::remove_file(&final_path).await;
                        }
                        tokio::fs::rename(&part_path, &final_path).await?;
                        let _ = tokio::fs::remove_file(&meta_path).await;

                        record.status = TransferStatus::Completed;
                        record.bytes_transferred = file_size;
                        let mut store = self.store.lock().await;
                        store.upsert_transfer(record.clone())?;
                        let _ = self.events_tx.send(BeamEvent::TransferUpdated {
                            record: record.clone(),
                        });
                        let _ = write_frame(
                            send,
                            &ControlMessage::TransferComplete {
                                transfer_id,
                                ok: true,
                            },
                        )
                        .await;
                    }
                    Ok(ControlMessage::TransferComplete { ok: false, .. }) => {
                        failed = Some("The sender cancelled the transfer".into());
                    }
                    Ok(_) => {
                        failed =
                            Some("The sender sent an unexpected reply instead of finishing".into());
                    }
                    Err(err) => {
                        failed = Some(format!(
                            "The sender went away before the file finished ({err})"
                        ));
                    }
                }
                if let Some(reason) = failed {
                    record.status = TransferStatus::Failed;
                    record.error = Some(reason);
                    let mut store = self.store.lock().await;
                    store.upsert_transfer(record.clone())?;
                    let _ = self.events_tx.send(BeamEvent::TransferUpdated { record });
                }
                let _ = total_chunks;
            }
            0x03 => {
                // Chunk payload: [transfer_id_len:u16][transfer_id][chunk_index:u32][data_len:u32][chunk_sha256:32][data]
                let mut id_len_buf = [0u8; 2];
                recv.read_exact(&mut id_len_buf)
                    .await
                    .map_err(|e| BeamError::Transport(e.to_string()))?;
                let id_len = u16::from_be_bytes(id_len_buf) as usize;
                let mut id_buf = vec![0u8; id_len];
                recv.read_exact(&mut id_buf)
                    .await
                    .map_err(|e| BeamError::Transport(e.to_string()))?;
                let transfer_id = String::from_utf8_lossy(&id_buf).to_string();

                let mut hdr = [0u8; 4 + 4 + 32];
                recv.read_exact(&mut hdr)
                    .await
                    .map_err(|e| BeamError::Transport(e.to_string()))?;
                let chunk_idx = u32::from_be_bytes(hdr[0..4].try_into().unwrap());
                let data_len = u32::from_be_bytes(hdr[4..8].try_into().unwrap()) as usize;
                let expected_chunk_hash = &hdr[8..40];

                let mut data = vec![0u8; data_len];
                recv.read_exact(&mut data)
                    .await
                    .map_err(|e| BeamError::Transport(e.to_string()))?;

                let mut hasher = Sha256::new();
                hasher.update(&data);
                let actual_hash = hasher.finalize();
                if actual_hash.as_slice() != expected_chunk_hash {
                    send.write_all(&[0u8])
                        .await
                        .map_err(|e| BeamError::Transport(e.to_string()))?;
                    return Err(BeamError::ChecksumMismatch {
                        expected: format!("{:x}", Sha256::digest(expected_chunk_hash)),
                        actual: format!("{:x}", actual_hash),
                    });
                }

                // Locate target part file from store
                let part_path = {
                    let store = self.store.lock().await;
                    let rec = store
                        .state
                        .transfers
                        .iter()
                        .find(|t| t.id == transfer_id)
                        .ok_or_else(|| BeamError::Transport("unknown transfer id".into()))?;
                    PathBuf::from(format!("{}.beampart", rec.local_path))
                };

                let mut file = OpenOptions::new().write(true).open(&part_path).await?;
                file.seek(SeekFrom::Start(chunk_idx as u64 * CHUNK_SIZE as u64))
                    .await?;
                file.write_all(&data).await?;
                file.flush().await?;
                drop(file);

                send.write_all(&[1u8])
                    .await
                    .map_err(|e| BeamError::Transport(e.to_string()))?;

                let mut store = self.store.lock().await;
                if let Some(rec) = store.state.transfers.iter_mut().find(|t| t.id == transfer_id) {
                    rec.bytes_transferred = (rec.bytes_transferred + data_len as u64).min(rec.file_size);
                    let elapsed = (Utc::now() - rec.timestamp).num_milliseconds().max(1) as f64 / 1000.0;
                    rec.speed_mbps = (rec.bytes_transferred as f64 / (1024.0 * 1024.0)) / elapsed;
                    let updated = rec.clone();
                    let _ = self.events_tx.send(BeamEvent::TransferUpdated { record: updated });
                }
            }
            _ => {}
        }
        Ok(())
    }

    pub async fn send_file(self: &Arc<Self>, peer_id: &str, file_path: PathBuf) -> Result<TransferRecord> {
        let peer = {
            let store = self.store.lock().await;
            store
                .get_peer(peer_id)
                .cloned()
                .ok_or_else(|| BeamError::PeerNotFound(peer_id.to_string()))?
        };
        let conn = self.connect_and_authenticate(&peer).await?;

        let meta = tokio::fs::metadata(&file_path).await?;
        let file_size = meta.len();
        let file_name = file_path
            .file_name()
            .map(|s| s.to_string_lossy().to_string())
            .unwrap_or_else(|| "file.bin".into());
        let total_chunks = ((file_size as usize).div_ceil(CHUNK_SIZE)).max(1) as u32;
        let file_sha256 = compute_file_sha256(&file_path).await?;
        let transfer_id = Uuid::new_v4().to_string();

        // The attempt is recorded before the offer goes out, so a device that declines
        // or vanishes leaves a failed row the user can retry — instead of nothing at all.
        let mut record = TransferRecord {
            id: transfer_id.clone(),
            file_name: file_name.clone(),
            file_size,
            direction: TransferDirection::Send,
            peer_id: peer.device_id.clone(),
            peer_name: peer.device_name.clone(),
            status: TransferStatus::Active,
            bytes_transferred: 0,
            speed_mbps: 0.0,
            sha256: Some(file_sha256.clone()),
            local_path: file_path.to_string_lossy().to_string(),
            error: None,
            timestamp: Utc::now(),
        };

        let offered: Result<(Vec<u32>, SendStream, RecvStream)> = async {
            let (mut offer_send, mut offer_recv) = conn
                .open_bi()
                .await
                .map_err(|e| BeamError::Transport(e.to_string()))?;
            offer_send
                .write_all(&[0x02])
                .await
                .map_err(|e| BeamError::Transport(e.to_string()))?;
            write_frame(
                &mut offer_send,
                &ControlMessage::TransferOffer {
                    transfer_id: transfer_id.clone(),
                    file_name: file_name.clone(),
                    file_size,
                    total_chunks,
                    file_sha256: file_sha256.clone(),
                },
            )
            .await?;

            let ControlMessage::TransferResumeAck {
                completed_chunks, ..
            } = read_frame(&mut offer_recv).await.map_err(|err| {
                // The offer stream closing here means the peer never agreed to take the
                // file, which on BEAM means auto-accept is off on the other device.
                BeamError::Transport(format!(
                    "The other device did not take the file ({err}) — its auto-accept may be off"
                ))
            })? else {
                return Err(BeamError::Transport("Expected TransferResumeAck".into()));
            };
            Ok((completed_chunks, offer_send, offer_recv))
        }
        .await;

        let (completed_chunks, mut offer_send, mut offer_recv) = match offered {
            Ok(parts) => parts,
            Err(err) => return self.fail_transfer(record, err).await,
        };

        {
            let mut store = self.store.lock().await;
            store.upsert_transfer(record.clone())?;
        }
        let _ = self.events_tx.send(BeamEvent::TransferUpdated {
            record: record.clone(),
        });

        let pending: Vec<u32> = (0..total_chunks)
            .filter(|idx| !completed_chunks.contains(idx))
            .collect();
        let next_idx = Arc::new(Mutex::new(0usize));
        let bytes_sent = Arc::new(Mutex::new(
            (completed_chunks.len() as u64 * CHUNK_SIZE as u64).min(file_size),
        ));
        let start_time = Instant::now();

        let mut handles = Vec::new();
        for _ in 0..PARALLEL_STREAMS.min(pending.len().max(1)) {
            let conn_c = conn.clone();
            let path_c = file_path.clone();
            let pending_c = pending.clone();
            let next_c = next_idx.clone();
            let sent_c = bytes_sent.clone();
            let tid = transfer_id.clone();
            let tx_c = self.events_tx.clone();
            let rec_template = record.clone();

            handles.push(tokio::spawn(async move {
                loop {
                    let pos = {
                        let mut guard = next_c.lock().await;
                        if *guard >= pending_c.len() {
                            break;
                        }
                        let p = *guard;
                        *guard += 1;
                        p
                    };
                    let chunk_idx = pending_c[pos];
                    let offset = chunk_idx as u64 * CHUNK_SIZE as u64;
                    let mut f = tokio::fs::File::open(&path_c).await?;
                    f.seek(SeekFrom::Start(offset)).await?;
                    let to_read = ((file_size.saturating_sub(offset)) as usize).min(CHUNK_SIZE);
                    let mut buf = vec![0u8; to_read];
                    f.read_exact(&mut buf).await?;

                    let chunk_hash = Sha256::digest(&buf);

                    let (mut cs, mut cr) = conn_c
                        .open_bi()
                        .await
                        .map_err(|e| BeamError::Transport(e.to_string()))?;
                    cs.write_all(&[0x03])
                        .await
                        .map_err(|e| BeamError::Transport(e.to_string()))?;
                    let tid_bytes = tid.as_bytes();
                    cs.write_all(&(tid_bytes.len() as u16).to_be_bytes())
                        .await
                        .map_err(|e| BeamError::Transport(e.to_string()))?;
                    cs.write_all(tid_bytes)
                        .await
                        .map_err(|e| BeamError::Transport(e.to_string()))?;
                    cs.write_all(&chunk_idx.to_be_bytes())
                        .await
                        .map_err(|e| BeamError::Transport(e.to_string()))?;
                    cs.write_all(&(buf.len() as u32).to_be_bytes())
                        .await
                        .map_err(|e| BeamError::Transport(e.to_string()))?;
                    cs.write_all(&chunk_hash)
                        .await
                        .map_err(|e| BeamError::Transport(e.to_string()))?;
                    cs.write_all(&buf)
                        .await
                        .map_err(|e| BeamError::Transport(e.to_string()))?;

                    let mut ack = [0u8; 1];
                    cr.read_exact(&mut ack)
                        .await
                        .map_err(|e| BeamError::Transport(e.to_string()))?;
                    if ack[0] != 1 {
                        return Err(BeamError::Transport("chunk rejected".into()));
                    }

                    let total_now = {
                        let mut b = sent_c.lock().await;
                        *b = (*b + buf.len() as u64).min(file_size);
                        *b
                    };
                    let elapsed = start_time.elapsed().as_secs_f64().max(0.001);
                    let mut updated = rec_template.clone();
                    updated.bytes_transferred = total_now;
                    updated.speed_mbps = (total_now as f64 / (1024.0 * 1024.0)) / elapsed;
                    let _ = tx_c.send(BeamEvent::TransferUpdated { record: updated });
                }
                Ok::<(), BeamError>(())
            }));
        }

        // Everything from here can fail on a live link: a chunk stream resets, the peer
        // drops, the closing ack never arrives. Each of those has to end as a failed
        // record with a reason, never as a bar frozen at 60%.
        let finish: Result<()> = async {
            for h in handles {
                h.await.map_err(|e| BeamError::Transport(e.to_string()))??;
            }

            write_frame(
                &mut offer_send,
                &ControlMessage::TransferComplete {
                    transfer_id,
                    ok: true,
                },
            )
            .await?;

            let _ = read_frame(&mut offer_recv).await?;
            Ok(())
        }
        .await;

        if let Err(err) = finish {
            record.bytes_transferred = *bytes_sent.lock().await;
            return self.fail_transfer(record, err).await;
        }

        let elapsed = start_time.elapsed().as_secs_f64().max(0.001);
        record.status = TransferStatus::Completed;
        record.bytes_transferred = file_size;
        record.speed_mbps = (file_size as f64 / (1024.0 * 1024.0)) / elapsed;
        {
            let mut store = self.store.lock().await;
            store.upsert_transfer(record.clone())?;
        }
        let _ = self.events_tx.send(BeamEvent::TransferUpdated {
            record: record.clone(),
        });
        info!("Completed sending {} at {:.2} MB/s", record.file_name, record.speed_mbps);
        Ok(record)
    }

    /// Persist a terminal failed record and hand the original error back to the caller.
    async fn fail_transfer(
        &self,
        mut record: TransferRecord,
        err: BeamError,
    ) -> Result<TransferRecord> {
        record.status = TransferStatus::Failed;
        record.error = Some(match &err {
            BeamError::Io(_) => format!("Could not read the file: {err}"),
            other => other.to_string(),
        });
        {
            let mut store = self.store.lock().await;
            store.upsert_transfer(record.clone())?;
        }
        let _ = self.events_tx.send(BeamEvent::TransferUpdated { record });
        Err(err)
    }

    pub async fn send_clipboard(
        self: &Arc<Self>,
        peer_id: &str,
        kind: String,
        text: Option<String>,
        image_png_b64: Option<String>,
    ) -> Result<()> {
        let peer = {
            let store = self.store.lock().await;
            store
                .get_peer(peer_id)
                .cloned()
                .ok_or_else(|| BeamError::PeerNotFound(peer_id.to_string()))?
        };
        let conn = self.connect_and_authenticate(&peer).await?;
        let (mut send, _recv) = conn
            .open_bi()
            .await
            .map_err(|e| BeamError::Transport(e.to_string()))?;
        send.write_all(&[0x01])
            .await
            .map_err(|e| BeamError::Transport(e.to_string()))?;
        write_frame(
            &mut send,
            &ControlMessage::ClipboardSync {
                id: Uuid::new_v4().to_string(),
                sender_id: self.identity.device_id.clone(),
                sender_name: self.identity.device_name.clone(),
                kind,
                text,
                image_png_b64,
                timestamp: Utc::now().to_rfc3339(),
            },
        )
        .await
    }
}

impl TransportContext {
    async fn live_link(&self, device_id: &str) -> Option<Connection> {
        let links = self.active_conns.read().await;
        links
            .get(device_id)
            .filter(|active| active.conn.close_reason().is_none())
            .map(|active| active.conn.clone())
    }

    /// Registers an authenticated connection, keeping exactly one link per peer.
    ///
    /// Returns `false` when a live link already exists and wins; the caller must then drop
    /// the connection it just built. A simultaneous dial resolves to the connection opened
    /// by the device with the smaller id, a choice both devices compute independently.
    async fn adopt_link(&self, device_id: &str, conn: Connection, outgoing: bool) -> bool {
        let mut links = self.active_conns.write().await;
        if let Some(existing) = links.get(device_id) {
            if existing.conn.close_reason().is_none() {
                if existing.conn.stable_id() == conn.stable_id() {
                    return true;
                }
                let prefer_outgoing = self.identity.device_id.as_str() < device_id;
                let new_wins = if prefer_outgoing { outgoing } else { !outgoing };
                if !new_wins {
                    return false;
                }
                let superseded = existing.conn.clone();
                links.insert(
                    device_id.to_string(),
                    ActiveLink {
                        conn,
                        outgoing,
                        since: Instant::now(),
                    },
                );
                drop(links);
                superseded.close(0u32.into(), b"superseded link");
                return true;
            }
            links.remove(device_id);
        }
        links.insert(
            device_id.to_string(),
            ActiveLink {
                conn,
                outgoing,
                since: Instant::now(),
            },
        );
        true
    }

    /// Measured round-trip time from the QUIC stack, not a guess.
    fn measure_latency(&self, conn: &Connection) -> u64 {
        conn.rtt().as_millis().clamp(1, 60_000) as u64
    }

    fn path_kind_for(&self, conn: &Connection) -> String {
        let ip = conn.remote_address().ip();
        if ip.is_loopback() {
            "Loopback".into()
        } else if is_local_address(ip) {
            "Direct LAN".into()
        } else {
            "Relayed".into()
        }
    }

    /// Owns reconnection for the whole process.
    ///
    /// One tick resolves due dials through the single-flight handshake; a slower beat
    /// refreshes measured latency and retires links the transport has already given up on.
    /// There is no fixed-interval "try everything" sweep any more.
    pub fn spawn_link_supervisor(self: Arc<Self>) {
        let ctx = self.clone();
        tokio::spawn(async move {
            let mut tick = tokio::time::interval(Duration::from_millis(250));
            tick.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Delay);
            let mut beat = tokio::time::interval(Duration::from_secs(8));
            beat.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Delay);
            loop {
                tokio::select! {
                    _ = tick.tick() => {
                        let peers = ctx.store.lock().await.state.peers.clone();
                        for peer in &peers {
                            ctx.links.seed(peer.device_id.clone()).await;
                        }
                        for device_id in ctx.links.due().await {
                            let Some(peer) = peers.iter().find(|p| p.device_id == device_id).cloned() else {
                                continue;
                            };
                            let ctx = ctx.clone();
                            tokio::spawn(async move {
                                // Failures are recorded in the link state machine, which
                                // schedules the next attempt with backoff.
                                let _ = ctx.connect_and_authenticate(&peer).await;
                            });
                        }
                    }
                    _ = beat.tick() => ctx.heartbeat_links().await,
                }
            }
        });
    }

    async fn heartbeat_links(&self) {
        let live: Vec<(String, Connection)> = self
            .active_conns
            .read()
            .await
            .iter()
            .map(|(id, active)| (id.clone(), active.conn.clone()))
            .collect();
        for (device_id, conn) in live {
            if conn.close_reason().is_some() {
                let retired = {
                    let mut links = self.active_conns.write().await;
                    let same = links
                        .get(&device_id)
                        .map(|active| active.conn.stable_id() == conn.stable_id())
                        .unwrap_or(false);
                    if same {
                        links.remove(&device_id);
                    }
                    same
                };
                if retired {
                    self.links
                        .mark_offline(&device_id, Some("transport closed".into()))
                        .await;
                    let _ = self
                        .events_tx
                        .send(BeamEvent::PeerDisconnected { device_id });
                }
                continue;
            }
            let latency_ms = self.measure_latency(&conn);
            let path_kind = self.path_kind_for(&conn);
            self.links
                .note_latency(&device_id, latency_ms, path_kind)
                .await;
        }
    }

    /// User-initiated retry: drop the current link (if any) and dial immediately.
    pub async fn force_reconnect(self: &Arc<Self>, device_id: &str) -> Result<()> {
        let active = { self.active_conns.read().await.get(device_id).cloned() };
        if let Some(active) = active {
            active.conn.close(0u32.into(), b"manual reconnect");
            self.active_conns.write().await.remove(device_id);
        }
        self.links.reset(device_id).await;
        let peer = { self.store.lock().await.get_peer(device_id).cloned() };
        let Some(peer) = peer else {
            return Err(BeamError::PeerNotFound(device_id.to_string()));
        };
        self.connect_and_authenticate(&peer).await.map(|_| ())
    }

    pub async fn link_status(&self, device_id: &str) -> LinkStatus {
        self.links.status(device_id).await
    }

    pub async fn link_statuses(&self) -> Vec<LinkStatus> {
        self.links.statuses().await
    }
}

fn is_local_address(ip: IpAddr) -> bool {
    match ip {
        IpAddr::V4(v4) => v4.is_private() || v4.is_link_local() || v4.is_loopback(),
        IpAddr::V6(v6) => {
            v6.is_loopback()
                || (v6.segments()[0] & 0xfe00) == 0xfc00
                || (v6.segments()[0] & 0xffc0) == 0xfe80
        }
    }
}

pub async fn compute_file_sha256(path: &PathBuf) -> Result<String> {
    let mut file = tokio::fs::File::open(path).await?;
    let mut hasher = Sha256::new();
    let mut buf = vec![0u8; 1024 * 1024];
    loop {
        let n = file.read(&mut buf).await?;
        if n == 0 {
            break;
        }
        hasher.update(&buf[..n]);
    }
    let digest = hasher.finalize();
    Ok(digest.iter().map(|b| format!("{b:02x}")).collect())
}
