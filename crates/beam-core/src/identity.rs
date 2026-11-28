use base64::{engine::general_purpose::{STANDARD, URL_SAFE_NO_PAD}, Engine as _};
use ed25519_dalek::{Signature, Signer, SigningKey, Verifier, VerifyingKey};
use rand::rngs::OsRng;
use serde::{Deserialize, Serialize};
use std::path::Path;
use uuid::Uuid;

use crate::error::{BeamError, Result};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DeviceIdentity {
    pub device_id: String,
    pub device_name: String,
    pub public_key_b64: String,
    signing_key_b64: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PairingPayload {
    pub device_id: String,
    pub device_name: String,
    pub public_key_b64: String,
    pub ip: String,
    pub port: u16,
    pub media_port: u16,
    pub pairing_token: String,
}

impl DeviceIdentity {
    /// Loads existing identity from `<data_dir>/identity.json` or generates a new persistent Ed25519 identity.
    pub fn load_or_create(data_dir: &Path, default_name: Option<String>) -> Result<Self> {
        std::fs::create_dir_all(data_dir)?;
        let path = data_dir.join("identity.json");
        if path.exists() {
            let raw = std::fs::read_to_string(&path)?;
            let id: DeviceIdentity = serde_json::from_str(&raw)?;
            return Ok(id);
        }

        let signing_key = SigningKey::generate(&mut OsRng);
        let verifying_key = signing_key.verifying_key();
        let device_id = Uuid::new_v4().to_string();
        let device_name = default_name.unwrap_or_else(default_device_name);

        let identity = DeviceIdentity {
            device_id,
            device_name,
            public_key_b64: STANDARD.encode(verifying_key.to_bytes()),
            signing_key_b64: STANDARD.encode(signing_key.to_bytes()),
        };

        let tmp = data_dir.join("identity.json.tmp");
        std::fs::write(&tmp, serde_json::to_string_pretty(&identity)?)?;
        std::fs::rename(&tmp, &path)?;
        Ok(identity)
    }

    pub fn signing_key(&self) -> Result<SigningKey> {
        let bytes = STANDARD
            .decode(&self.signing_key_b64)
            .map_err(|e| BeamError::Crypto(format!("invalid signing key base64: {e}")))?;
        let arr: [u8; 32] = bytes
            .try_into()
            .map_err(|_| BeamError::Crypto("signing key must be 32 bytes".into()))?;
        Ok(SigningKey::from_bytes(&arr))
    }

    pub fn sign_challenge(&self, nonce: &[u8]) -> Result<Vec<u8>> {
        let key = self.signing_key()?;
        let sig = key.sign(nonce);
        Ok(sig.to_bytes().to_vec())
    }

    pub fn verify_challenge(public_key_b64: &str, nonce: &[u8], signature: &[u8]) -> Result<()> {
        let pk_bytes = STANDARD
            .decode(public_key_b64)
            .map_err(|e| BeamError::Auth(format!("invalid public key base64: {e}")))?;
        let pk_arr: [u8; 32] = pk_bytes
            .try_into()
            .map_err(|_| BeamError::Auth("public key must be 32 bytes".into()))?;
        let verifying_key = VerifyingKey::from_bytes(&pk_arr)
            .map_err(|e| BeamError::Auth(format!("invalid ed25519 key: {e}")))?;

        let sig_arr: [u8; 64] = signature
            .try_into()
            .map_err(|_| BeamError::Auth("signature must be 64 bytes".into()))?;
        let sig = Signature::from_bytes(&sig_arr);
        verifying_key
            .verify(nonce, &sig)
            .map_err(|_| BeamError::Auth("Ed25519 signature verification failed".into()))
    }
}

impl PairingPayload {
    pub fn to_qr_uri(&self) -> Result<String> {
        let json = serde_json::to_vec(self)?;
        let encoded = URL_SAFE_NO_PAD.encode(json);
        Ok(format!("beam://pair?data={encoded}"))
    }

    pub fn from_input(input: &str) -> Result<Self> {
        let trimmed = input.trim();
        if let Some(rest) = trimmed.strip_prefix("beam://pair?data=") {
            let bytes = URL_SAFE_NO_PAD
                .decode(rest.trim())
                .map_err(|e| BeamError::InvalidPairing(format!("base64 decode failed: {e}")))?;
            let payload: PairingPayload = serde_json::from_slice(&bytes)
                .map_err(|e| BeamError::InvalidPairing(format!("json decode failed: {e}")))?;
            return Ok(payload);
        }
        serde_json::from_str::<PairingPayload>(trimmed)
            .map_err(|e| BeamError::InvalidPairing(format!("invalid pairing json/uri: {e}")))
    }
}

fn default_device_name() -> String {
    std::env::var("COMPUTERNAME")
        .or_else(|_| std::env::var("HOSTNAME"))
        .unwrap_or_else(|_| "BEAM-PC".to_string())
}

#[cfg(test)]
mod tests {
    use super::*;
    use tempfile::tempdir;

    #[test]
    fn identity_persists_and_verifies_challenge() {
        let dir = tempdir().unwrap();
        let id1 = DeviceIdentity::load_or_create(dir.path(), Some("TestPC".into())).unwrap();
        let id2 = DeviceIdentity::load_or_create(dir.path(), Some("Other".into())).unwrap();
        assert_eq!(id1.device_id, id2.device_id);
        assert_eq!(id1.public_key_b64, id2.public_key_b64);

        let nonce = b"beam-auth-nonce-123456";
        let sig = id1.sign_challenge(nonce).unwrap();
        DeviceIdentity::verify_challenge(&id1.public_key_b64, nonce, &sig).unwrap();
        assert!(DeviceIdentity::verify_challenge(&id1.public_key_b64, b"wrong", &sig).is_err());
    }

    #[test]
    fn pairing_payload_roundtrip() {
        let payload = PairingPayload {
            device_id: "dev-1".into(),
            device_name: "Pixel 9".into(),
            public_key_b64: "AAAA".into(),
            ip: "192.168.1.42".into(),
            port: 49152,
            media_port: 49252,
            pairing_token: "tok-99".into(),
        };
        let uri = payload.to_qr_uri().unwrap();
        assert!(uri.starts_with("beam://pair?data="));
        let parsed = PairingPayload::from_input(&uri).unwrap();
        assert_eq!(parsed.device_id, "dev-1");
        assert_eq!(parsed.port, 49152);
    }
}
