//! Per-peer link supervision.
//!
//! The old reconnect path was a three second heartbeat that fired an unbounded dial
//! attempt at every offline peer, from every caller, forever. That produced the
//! "always reconnecting" chain: overlapping handshakes, duplicate connections from
//! both sides, and a device list that flickered between live and dead.
//!
//! This module replaces it with an explicit per-peer state machine:
//!
//! * one dial in flight per peer (single-flight), so callers and the supervisor share
//!   the same attempt instead of racing each other,
//! * jittered exponential backoff capped at 20 s, so an unreachable peer costs a
//!   handful of packets instead of four dials a second,
//! * a fresh discovery sighting resets the backoff, so a peer that reappears on the
//!   LAN reconnects on the next tick,
//! * every transition is broadcast, so the UI can show the real phase
//!   (`dialing`, `backoff`, `online`) including the countdown to the next attempt.

use chrono::{DateTime, Utc};
use rand::Rng;
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::sync::Arc;
use std::time::{Duration, Instant};
use tokio::sync::{broadcast, RwLock};

/// First retry is quick so a dropped phone link heals before the user notices.
const BASE_DELAY_MS: f64 = 300.0;
/// Cap for a peer that has been unreachable for a while.
const MAX_DELAY_MS: f64 = 20_000.0;
/// Growth per failed attempt.
const GROWTH: f64 = 1.9;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum LinkPhase {
    /// Known peer, no attempt made yet.
    Idle,
    /// A handshake is in flight right now.
    Dialing,
    /// Authenticated and carrying traffic.
    Online,
    /// Last attempt failed; waiting out the backoff window.
    Backoff,
    /// Automatic reconnection is paused (daemon off / user paused).
    Paused,
}

impl LinkPhase {
    pub fn is_live(self) -> bool {
        matches!(self, LinkPhase::Online)
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct LinkStatus {
    pub device_id: String,
    pub phase: LinkPhase,
    pub attempt: u32,
    /// Milliseconds until the next automatic attempt, for the UI countdown.
    pub retry_in_ms: Option<u64>,
    pub latency_ms: u64,
    pub path_kind: String,
    pub last_error: Option<String>,
    pub last_online_at: Option<DateTime<Utc>>,
}

impl LinkStatus {
    pub fn idle(device_id: impl Into<String>) -> Self {
        Self {
            device_id: device_id.into(),
            phase: LinkPhase::Idle,
            attempt: 0,
            retry_in_ms: None,
            latency_ms: 0,
            path_kind: "Offline".into(),
            last_error: None,
            last_online_at: None,
        }
    }
}

/// Jittered exponential delay before the next attempt.
fn backoff_ms(attempt: u32) -> u64 {
    let step = GROWTH.powi(attempt.saturating_sub(1) as i32);
    let base = (BASE_DELAY_MS * step).min(MAX_DELAY_MS);
    // Jitter keeps two devices from retrying in lockstep forever.
    let jitter = rand::thread_rng().gen_range(0.82..=1.18);
    (base * jitter).round() as u64
}

struct PeerLink {
    phase: LinkPhase,
    attempt: u32,
    retry_at: Option<Instant>,
    latency_ms: u64,
    path_kind: String,
    last_error: Option<String>,
    last_online_at: Option<DateTime<Utc>>,
}

impl PeerLink {
    fn new() -> Self {
        Self {
            phase: LinkPhase::Idle,
            attempt: 0,
            retry_at: None,
            latency_ms: 0,
            path_kind: "Offline".into(),
            last_error: None,
            last_online_at: None,
        }
    }

    fn snapshot(&self, device_id: &str) -> LinkStatus {
        let retry_in_ms = match (self.phase, self.retry_at) {
            (LinkPhase::Backoff | LinkPhase::Idle, Some(at)) => {
                Some(at.saturating_duration_since(Instant::now()).as_millis() as u64)
            }
            _ => None,
        };
        LinkStatus {
            device_id: device_id.to_string(),
            phase: self.phase,
            attempt: self.attempt,
            retry_in_ms,
            latency_ms: self.latency_ms,
            path_kind: self.path_kind.clone(),
            last_error: self.last_error.clone(),
            last_online_at: self.last_online_at,
        }
    }
}

struct Inner {
    peers: HashMap<String, PeerLink>,
    paused: bool,
}

/// Cheap-to-clone handle shared by the transport, the supervisor loop and the UI.
#[derive(Clone)]
pub struct LinkSupervisor {
    inner: Arc<RwLock<Inner>>,
    tx: broadcast::Sender<LinkStatus>,
}

impl LinkSupervisor {
    pub fn new() -> Self {
        let (tx, _) = broadcast::channel(128);
        Self {
            inner: Arc::new(RwLock::new(Inner {
                peers: HashMap::new(),
                paused: false,
            })),
            tx,
        }
    }

    pub fn subscribe(&self) -> broadcast::Receiver<LinkStatus> {
        self.tx.subscribe()
    }

    /// Registers a trusted peer the first time we see it, without touching its state.
    pub async fn seed(&self, device_id: String) {
        let mut inner = self.inner.write().await;
        if inner.peers.contains_key(&device_id) {
            return;
        }
        inner.peers.insert(device_id, PeerLink::new());
    }

    pub async fn status(&self, device_id: &str) -> LinkStatus {
        let inner = self.inner.read().await;
        match inner.peers.get(device_id) {
            Some(link) => link.snapshot(device_id),
            None => LinkStatus::idle(device_id),
        }
    }

    pub async fn statuses(&self) -> Vec<LinkStatus> {
        let inner = self.inner.read().await;
        inner
            .peers
            .iter()
            .map(|(id, link)| link.snapshot(id))
            .collect()
    }

    pub async fn is_live(&self, device_id: &str) -> bool {
        let inner = self.inner.read().await;
        inner
            .peers
            .get(device_id)
            .map(|l| l.phase.is_live())
            .unwrap_or(false)
    }

    pub async fn mark_dialing(&self, device_id: &str) {
        let mut inner = self.inner.write().await;
        let paused = inner.paused;
        let link = inner
            .peers
            .entry(device_id.to_string())
            .or_insert_with(PeerLink::new);
        link.phase = if paused { LinkPhase::Paused } else { LinkPhase::Dialing };
        link.retry_at = None;
        let status = link.snapshot(device_id);
        let _ = self.tx.send(status);
    }

    pub async fn mark_online(&self, device_id: &str, latency_ms: u64, path_kind: String) {
        let mut inner = self.inner.write().await;
        let link = inner
            .peers
            .entry(device_id.to_string())
            .or_insert_with(PeerLink::new);
        link.phase = LinkPhase::Online;
        // A successful handshake clears the whole backoff history.
        link.attempt = 0;
        link.retry_at = None;
        link.latency_ms = latency_ms;
        link.path_kind = path_kind;
        link.last_error = None;
        link.last_online_at = Some(Utc::now());
        let status = link.snapshot(device_id);
        let _ = self.tx.send(status);
    }

    /// Schedules the next attempt using jittered exponential backoff.
    pub async fn mark_offline(&self, device_id: &str, error: impl Into<Option<String>>) {
        let mut inner = self.inner.write().await;
        let paused = inner.paused;
        let link = inner
            .peers
            .entry(device_id.to_string())
            .or_insert_with(PeerLink::new);
        // Already counted down: do not let a second "disconnected" report double the delay.
        if matches!(link.phase, LinkPhase::Backoff) {
            if let Some(err) = error.into() {
                link.last_error = Some(err);
            }
            let status = link.snapshot(device_id);
            let _ = self.tx.send(status);
            return;
        }
        link.attempt = link.attempt.saturating_add(1);
        link.latency_ms = 0;
        link.path_kind = "Offline".into();
        if let Some(err) = error.into() {
            link.last_error = Some(err);
        }
        if paused {
            link.phase = LinkPhase::Paused;
            link.retry_at = None;
        } else {
            link.phase = LinkPhase::Backoff;
            link.retry_at = Some(Instant::now() + Duration::from_millis(backoff_ms(link.attempt)));
        }
        let status = link.snapshot(device_id);
        let _ = self.tx.send(status);
    }

    /// A peer showed up in discovery: drop the backoff and dial on the next tick.
    pub async fn note_discovered(&self, device_id: &str) {
        let mut inner = self.inner.write().await;
        if inner.paused {
            return;
        }
        let Some(link) = inner.peers.get_mut(device_id) else {
            return;
        };
        if link.phase.is_live() || link.phase == LinkPhase::Dialing {
            return;
        }
        link.attempt = 0;
        link.phase = LinkPhase::Backoff;
        link.retry_at = Some(Instant::now());
        let status = link.snapshot(device_id);
        let _ = self.tx.send(status);
    }

    /// Manual retry: clear the failure history and dial now.
    pub async fn reset(&self, device_id: &str) {
        let mut inner = self.inner.write().await;
        let paused = inner.paused;
        let link = inner
            .peers
            .entry(device_id.to_string())
            .or_insert_with(PeerLink::new);
        link.attempt = 0;
        link.last_error = None;
        link.retry_at = Some(Instant::now());
        link.phase = if paused { LinkPhase::Paused } else { LinkPhase::Backoff };
        let status = link.snapshot(device_id);
        let _ = self.tx.send(status);
    }

    /// Refreshes the measured latency of a live peer without touching its backoff.
    pub async fn note_latency(&self, device_id: &str, latency_ms: u64, path_kind: String) {
        let mut inner = self.inner.write().await;
        if let Some(link) = inner.peers.get_mut(device_id) {
            if !link.phase.is_live() {
                return;
            }
            if link.latency_ms == latency_ms && link.path_kind == path_kind {
                return;
            }
            link.latency_ms = latency_ms;
            link.path_kind = path_kind;
            let status = link.snapshot(device_id);
            let _ = self.tx.send(status);
        }
    }

    pub async fn set_paused(&self, paused: bool) {
        let mut inner = self.inner.write().await;
        if inner.paused == paused {
            return;
        }
        inner.paused = paused;
        let mut outgoing = Vec::new();
        for (id, link) in inner.peers.iter_mut() {
            if paused && !link.phase.is_live() {
                link.phase = LinkPhase::Paused;
                link.retry_at = None;
            } else if !paused && link.phase == LinkPhase::Paused {
                link.phase = LinkPhase::Idle;
                link.retry_at = None;
                link.attempt = 0;
            }
            outgoing.push(link.snapshot(id));
        }
        for status in outgoing {
            let _ = self.tx.send(status);
        }
    }

    /// Returns peers whose backoff window has elapsed and atomically moves them to `dialing`,
    /// so two supervisor ticks can never start the same dial twice.
    pub async fn due(&self) -> Vec<String> {
        let mut inner = self.inner.write().await;
        if inner.paused {
            return Vec::new();
        }
        let now = Instant::now();
        let mut due = Vec::new();
        for (id, link) in inner.peers.iter_mut() {
            let ready = matches!(link.phase, LinkPhase::Idle | LinkPhase::Backoff)
                && link.retry_at.map(|at| at <= now).unwrap_or(true);
            if ready {
                link.phase = LinkPhase::Dialing;
                link.retry_at = None;
                due.push(id.clone());
            }
        }
        due
    }
}

impl Default for LinkSupervisor {
    fn default() -> Self {
        Self::new()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn backoff_grows_and_is_capped() {
        let first = backoff_ms(1);
        let second = backoff_ms(2);
        let far = backoff_ms(40);
        assert!((245..=355).contains(&first), "first retry stays snappy: {first}");
        assert!(second > 400, "second retry backs off: {second}");
        assert!(far <= 24_000, "delay is capped with jitter: {far}");
    }

    #[tokio::test]
    async fn offline_peer_is_dialed_once_then_waits_out_backoff() {
        let sup = LinkSupervisor::new();
        sup.seed("peer-1".into()).await;

        let due = sup.due().await;
        assert_eq!(due, vec!["peer-1".to_string()]);
        assert_eq!(sup.status("peer-1").await.phase, LinkPhase::Dialing);

        // Still dialing: a second tick must not queue another attempt.
        assert!(sup.due().await.is_empty());

        sup.mark_offline("peer-1", Some("refused".into())).await;
        let status = sup.status("peer-1").await;
        assert_eq!(status.phase, LinkPhase::Backoff);
        assert_eq!(status.attempt, 1);
        assert!(status.retry_in_ms.unwrap() > 0);
        assert!(sup.due().await.is_empty(), "backoff window is respected");
    }

    #[tokio::test]
    async fn online_resets_backoff_and_discovery_reopens_the_window() {
        let sup = LinkSupervisor::new();
        sup.seed("peer-1".into()).await;
        sup.due().await;
        sup.mark_offline("peer-1", None).await;
        sup.mark_online("peer-1", 9, "Direct LAN".into()).await;

        let online = sup.status("peer-1").await;
        assert_eq!(online.phase, LinkPhase::Online);
        assert_eq!(online.attempt, 0);
        assert!(online.path_kind.contains("LAN"));

        sup.mark_offline("peer-1", Some("link closed".into())).await;
        sup.note_discovered("peer-1").await;
        assert_eq!(sup.status("peer-1").await.attempt, 0);
        assert_eq!(sup.due().await, vec!["peer-1".to_string()]);
    }

    #[tokio::test]
    async fn paused_supervisor_stops_dialing() {
        let sup = LinkSupervisor::new();
        sup.seed("peer-1".into()).await;
        sup.set_paused(true).await;
        assert!(sup.due().await.is_empty());
        assert_eq!(sup.status("peer-1").await.phase, LinkPhase::Paused);
        sup.set_paused(false).await;
        assert_eq!(sup.due().await, vec!["peer-1".to_string()]);
    }
}
