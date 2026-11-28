use mdns_sd::{ServiceDaemon, ServiceEvent, ServiceInfo};
use serde::{Deserialize, Serialize};
use std::collections::HashSet;
use std::net::{IpAddr, Ipv4Addr, SocketAddr};
use std::sync::Arc;
use tokio::net::UdpSocket;
use tokio::sync::broadcast;
use tokio::time::{interval, Duration};
use tracing::{debug, warn};

const MDNS_SERVICE_TYPE: &str = "_beam._udp.local.";
const UDP_BEACON_PORT: u16 = 49151;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DiscoveredPeer {
    pub device_id: String,
    pub device_name: String,
    pub ip: String,
    pub port: u16,
    pub media_port: u16,
    pub path_kind: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
struct UdpBeacon {
    device_id: String,
    device_name: String,
    port: u16,
    media_port: u16,
}

/// Parses `arp -a` output to extract IPv4 neighbors for active subnet probing when mDNS/AP isolation blocks broadcasts.
pub fn parse_arp_ipv4_neighbors() -> Vec<Ipv4Addr> {
    let output = match std::process::Command::new("arp").arg("-a").output() {
        Ok(o) => o,
        Err(_) => return Vec::new(),
    };
    let text = String::from_utf8_lossy(&output.stdout);
    let mut ips = HashSet::new();
    for line in text.lines() {
        for token in line.split_whitespace() {
            if let Ok(ip) = token.trim_matches(|c| c == '(' || c == ')').parse::<Ipv4Addr>() {
                if !ip.is_loopback() && !ip.is_multicast() && !ip.is_broadcast() && ip.octets()[0] != 224 && ip.octets()[0] != 239 {
                    // Skip network/broadcast-like .255 addresses
                    if ip.octets()[3] != 255 && ip.octets()[3] != 0 {
                        ips.insert(ip);
                    }
                }
            }
        }
    }
    ips.into_iter().collect()
}

pub fn local_ipv4_string() -> String {
    local_ip_address::local_ip()
        .map(|ip| ip.to_string())
        .unwrap_or_else(|_| "127.0.0.1".to_string())
}

pub fn spawn_discovery(
    device_id: String,
    device_name: String,
    quic_port: u16,
    media_port: u16,
    discovered_tx: broadcast::Sender<DiscoveredPeer>,
) {
    // 1. mDNS Advertiser + Browser
    let id_mdns = device_id.clone();
    let name_mdns = device_name.clone();
    let tx_mdns = discovered_tx.clone();
    std::thread::spawn(move || {
        let Ok(mdns) = ServiceDaemon::new() else {
            warn!("mDNS daemon failed to start");
            return;
        };
        let ip = local_ipv4_string();
        let host_label = format!("{}.local.", id_mdns);
        let props = [
            ("id", id_mdns.as_str()),
            ("name", name_mdns.as_str()),
            ("port", &quic_port.to_string()),
            ("media_port", &media_port.to_string()),
        ];
        if let Ok(info) = ServiceInfo::new(
            MDNS_SERVICE_TYPE,
            &id_mdns,
            &host_label,
            &ip,
            quic_port,
            &props[..],
        ) {
            let _ = mdns.register(info);
        }

        if let Ok(receiver) = mdns.browse(MDNS_SERVICE_TYPE) {
            while let Ok(event) = receiver.recv() {
                if let ServiceEvent::ServiceResolved(info) = event {
                    let props = info.get_properties();
                    let peer_id = props.get_property_val_str("id").unwrap_or_default().to_string();
                    if peer_id.is_empty() || peer_id == id_mdns {
                        continue;
                    }
                    let peer_name = props
                        .get_property_val_str("name")
                        .unwrap_or("BEAM Device")
                        .to_string();
                    let port = props
                        .get_property_val_str("port")
                        .and_then(|s| s.parse::<u16>().ok())
                        .unwrap_or(info.get_port());
                    let m_port = props
                        .get_property_val_str("media_port")
                        .and_then(|s| s.parse::<u16>().ok())
                        .unwrap_or(port + 100);
                    if let Some(addr) = info.get_addresses().iter().find(|a| a.is_ipv4()) {
                        let _ = tx_mdns.send(DiscoveredPeer {
                            device_id: peer_id,
                            device_name: peer_name,
                            ip: addr.to_string(),
                            port,
                            media_port: m_port,
                            path_kind: "5GHz LAN (mDNS)".to_string(),
                        });
                    }
                }
            }
        }
    });

    // 2. UDP Broadcast Beacon + Direct ARP Probe Listener
    let id_udp = device_id.clone();
    let name_udp = device_name.clone();
    let tx_udp = discovered_tx;
    tokio::spawn(async move {
        let bind_addr = SocketAddr::new(IpAddr::V4(Ipv4Addr::UNSPECIFIED), UDP_BEACON_PORT);
        let socket = match UdpSocket::bind(bind_addr).await {
            Ok(s) => {
                let _ = s.set_broadcast(true);
                Arc::new(s)
            }
            Err(e) => {
                debug!("UDP beacon port {} busy (normal for 2nd local instance): {}", UDP_BEACON_PORT, e);
                // Bind ephemeral port so this instance can still send beacons & ARP probes
                match UdpSocket::bind("0.0.0.0:0").await {
                    Ok(s) => {
                        let _ = s.set_broadcast(true);
                        Arc::new(s)
                    }
                    Err(_) => return,
                }
            }
        };

        let recv_sock = socket.clone();
        let my_id = id_udp.clone();
        tokio::spawn(async move {
            let mut buf = [0u8; 2048];
            while let Ok((len, src)) = recv_sock.recv_from(&mut buf).await {
                if let Ok(beacon) = serde_json::from_slice::<UdpBeacon>(&buf[..len]) {
                    if beacon.device_id != my_id {
                        let _ = tx_udp.send(DiscoveredPeer {
                            device_id: beacon.device_id,
                            device_name: beacon.device_name,
                            ip: src.ip().to_string(),
                            port: beacon.port,
                            media_port: beacon.media_port,
                            path_kind: "5GHz LAN".to_string(),
                        });
                    }
                }
            }
        });

        let beacon_bytes = serde_json::to_vec(&UdpBeacon {
            device_id: id_udp,
            device_name: name_udp,
            port: quic_port,
            media_port,
        })
        .unwrap_or_default();

        let mut tick = interval(Duration::from_secs(4));
        loop {
            tick.tick().await;
            let broadcast_target = SocketAddr::new(IpAddr::V4(Ipv4Addr::BROADCAST), UDP_BEACON_PORT);
            let _ = socket.send_to(&beacon_bytes, broadcast_target).await;

            // Active ARP-table subnet probing for routers with mDNS/AP isolation
            let neighbors = parse_arp_ipv4_neighbors();
            for ip in neighbors.into_iter().take(32) {
                let target = SocketAddr::new(IpAddr::V4(ip), UDP_BEACON_PORT);
                let _ = socket.send_to(&beacon_bytes, target).await;
            }
        }
    });
}
