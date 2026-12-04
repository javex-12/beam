use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};

use crate::error::Result;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct TrustedPeer {
    pub device_id: String,
    pub device_name: String,
    pub public_key_b64: String,
    pub last_ip: String,
    pub port: u16,
    pub media_port: u16,
    pub guest_mode: bool,
    pub paired_at: DateTime<Utc>,
    pub last_seen: Option<DateTime<Utc>>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum TransferDirection {
    Send,
    Receive,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum TransferStatus {
    Queued,
    Active,
    Completed,
    Failed,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct TransferRecord {
    pub id: String,
    pub file_name: String,
    pub file_size: u64,
    pub direction: TransferDirection,
    pub peer_id: String,
    pub peer_name: String,
    pub status: TransferStatus,
    pub bytes_transferred: u64,
    pub speed_mbps: f64,
    pub sha256: Option<String>,
    pub local_path: String,
    pub error: Option<String>,
    pub timestamp: DateTime<Utc>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SharedFolder {
    pub id: String,
    pub name: String,
    pub path: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PersistedState {
    pub peers: Vec<TrustedPeer>,
    pub transfers: Vec<TransferRecord>,
    pub shared_folders: Vec<SharedFolder>,
    pub daemon_enabled: bool,
    /// Files offered by a paired device are accepted without a prompt unless this is off.
    #[serde(default = "accept_by_default")]
    pub auto_accept: bool,
    /// Where received files land. `None` keeps the historic `<data_dir>/downloads`.
    #[serde(default)]
    pub downloads_dir: Option<String>,
}

fn accept_by_default() -> bool {
    true
}

impl Default for PersistedState {
    fn default() -> Self {
        Self {
            peers: Vec::new(),
            transfers: Vec::new(),
            shared_folders: Vec::new(),
            daemon_enabled: true,
            auto_accept: true,
            downloads_dir: None,
        }
    }
}

pub struct StateStore {
    path: PathBuf,
    pub state: PersistedState,
}

impl StateStore {
    pub fn load_or_create(data_dir: &Path) -> Result<Self> {
        std::fs::create_dir_all(data_dir)?;
        let path = data_dir.join("state.json");
        let state = if path.exists() {
            let raw = std::fs::read_to_string(&path)?;
            serde_json::from_str(&raw).unwrap_or_else(|_| default_state())
        } else {
            default_state()
        };
        Ok(Self { path, state })
    }

    pub fn save(&self) -> Result<()> {
        let tmp = self.path.with_extension("json.tmp");
        std::fs::write(&tmp, serde_json::to_string_pretty(&self.state)?)?;
        std::fs::rename(&tmp, &self.path)?;
        Ok(())
    }

    pub fn upsert_peer(&mut self, peer: TrustedPeer) -> Result<()> {
        if let Some(existing) = self.state.peers.iter_mut().find(|p| p.device_id == peer.device_id) {
            *existing = peer;
        } else {
            self.state.peers.push(peer);
        }
        self.save()
    }

    pub fn get_peer(&self, device_id: &str) -> Option<&TrustedPeer> {
        self.state.peers.iter().find(|p| p.device_id == device_id)
    }

    pub fn upsert_transfer(&mut self, record: TransferRecord) -> Result<()> {
        if let Some(existing) = self.state.transfers.iter_mut().find(|t| t.id == record.id) {
            *existing = record;
        } else {
            self.state.transfers.insert(0, record);
            if self.state.transfers.len() > 200 {
                self.state.transfers.truncate(200);
            }
        }
        self.save()
    }
}

fn default_state() -> PersistedState {
    let mut folders = Vec::new();
    if let Some(vid) = dirs::video_dir() {
        if vid.exists() {
            folders.push(SharedFolder {
                id: "default-videos".into(),
                name: "Videos".into(),
                path: vid.to_string_lossy().to_string(),
            });
        }
    }
    PersistedState {
        peers: Vec::new(),
        transfers: Vec::new(),
        shared_folders: folders,
        daemon_enabled: true,
        auto_accept: true,
        downloads_dir: None,
    }
}
