use axum::{
    body::Body,
    extract::{Path as AxumPath, State},
    http::{header, HeaderMap, StatusCode},
    response::{IntoResponse, Response},
    routing::get,
    Json, Router,
};
use serde::{Deserialize, Serialize};
use std::path::PathBuf;
use std::sync::Arc;
use tokio::fs::File;
use tokio::io::{AsyncReadExt, AsyncSeekExt, SeekFrom};
use tokio::sync::RwLock;
use tokio_util::io::ReaderStream;

use crate::storage::SharedFolder;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct MediaItem {
    pub id: String,
    pub name: String,
    pub size: u64,
    pub mime: String,
    pub folder_name: String,
}

#[derive(Clone)]
struct MediaState {
    folders: Arc<RwLock<Vec<SharedFolder>>>,
}

pub async fn start_media_server(
    port: u16,
    folders: Arc<RwLock<Vec<SharedFolder>>>,
) -> std::io::Result<u16> {
    let state = MediaState { folders };
    let app = Router::new()
        .route("/api/media/list", get(list_media))
        .route("/api/media/stream/:id", get(stream_media))
        .with_state(state);

    let addr = format!("0.0.0.0:{port}");
    let listener = tokio::net::TcpListener::bind(&addr).await?;
    let actual_port = listener.local_addr()?.port();
    tokio::spawn(async move {
        let _ = axum::serve(listener, app).await;
    });
    Ok(actual_port)
}

async fn collect_media_items(folders: &[SharedFolder]) -> Vec<(MediaItem, PathBuf)> {
    let mut items = Vec::new();
    for folder in folders {
        let root = PathBuf::from(&folder.path);
        if let Ok(mut entries) = tokio::fs::read_dir(&root).await {
            while let Ok(Some(entry)) = entries.next_entry().await {
                let path = entry.path();
                if path.is_file() {
                    if let Ok(meta) = entry.metadata().await {
                        let name = entry.file_name().to_string_lossy().to_string();
                        let mime = mime_guess::from_path(&path)
                            .first_or_octet_stream()
                            .to_string();
                        if mime.starts_with("video/") || mime.starts_with("audio/") || mime.starts_with("image/") {
                            let id = format!("{:x}", md5_like_hash(&path.to_string_lossy()));
                            items.push((
                                MediaItem {
                                    id,
                                    name,
                                    size: meta.len(),
                                    mime,
                                    folder_name: folder.name.clone(),
                                },
                                path,
                            ));
                        }
                    }
                }
            }
        }
    }
    items
}

fn md5_like_hash(input: &str) -> u64 {
    use sha2::{Digest, Sha256};
    let mut hasher = Sha256::new();
    hasher.update(input.as_bytes());
    let res = hasher.finalize();
    u64::from_le_bytes(res[0..8].try_into().unwrap_or([0; 8]))
}

async fn list_media(State(state): State<MediaState>) -> Json<Vec<MediaItem>> {
    let folders = state.folders.read().await.clone();
    let items = collect_media_items(&folders)
        .await
        .into_iter()
        .map(|(item, _)| item)
        .collect();
    Json(items)
}

async fn stream_media(
    State(state): State<MediaState>,
    AxumPath(id): AxumPath<String>,
    headers: HeaderMap,
) -> Response {
    let folders = state.folders.read().await.clone();
    let items = collect_media_items(&folders).await;
    let Some((item, path)) = items.into_iter().find(|(i, _)| i.id == id) else {
        return (StatusCode::NOT_FOUND, "Media not found").into_response();
    };

    let Ok(mut file) = File::open(&path).await else {
        return (StatusCode::INTERNAL_SERVER_ERROR, "Cannot open file").into_response();
    };
    let total_size = item.size;

    if let Some(range_val) = headers.get(header::RANGE).and_then(|v| v.to_str().ok()) {
        if let Some((start, end)) = parse_byte_range(range_val, total_size) {
            let chunk_len = end - start + 1;
            if file.seek(SeekFrom::Start(start)).await.is_err() {
                return (StatusCode::RANGE_NOT_SATISFIABLE, "Seek failed").into_response();
            }
            let limited = file.take(chunk_len);
            let stream = ReaderStream::new(limited);
            return Response::builder()
                .status(StatusCode::PARTIAL_CONTENT)
                .header(header::CONTENT_TYPE, item.mime)
                .header(header::ACCEPT_RANGES, "bytes")
                .header(header::CONTENT_LENGTH, chunk_len.to_string())
                .header(
                    header::CONTENT_RANGE,
                    format!("bytes {start}-{end}/{total_size}"),
                )
                .body(Body::from_stream(stream))
                .unwrap_or_else(|_| StatusCode::INTERNAL_SERVER_ERROR.into_response());
        }
    }

    let stream = ReaderStream::new(file);
    Response::builder()
        .status(StatusCode::OK)
        .header(header::CONTENT_TYPE, item.mime)
        .header(header::ACCEPT_RANGES, "bytes")
        .header(header::CONTENT_LENGTH, total_size.to_string())
        .body(Body::from_stream(stream))
        .unwrap_or_else(|_| StatusCode::INTERNAL_SERVER_ERROR.into_response())
}

fn parse_byte_range(header_val: &str, total: u64) -> Option<(u64, u64)> {
    let raw = header_val.strip_prefix("bytes=")?;
    let (s, e) = raw.split_once('-')?;
    if total == 0 {
        return None;
    }
    let start: u64 = if s.is_empty() { 0 } else { s.parse().ok()? };
    let end: u64 = if e.is_empty() {
        (start + 4 * 1024 * 1024 - 1).min(total - 1)
    } else {
        e.parse::<u64>().ok()?.min(total - 1)
    };
    if start > end || start >= total {
        return None;
    }
    Some((start, end))
}

#[cfg(test)]
mod tests {
    use super::*;
    use tempfile::tempdir;

    #[tokio::test]
    async fn media_server_serves_206_range() {
        let dir = tempdir().unwrap();
        let file_path = dir.path().join("sample.mp4");
        tokio::fs::write(&file_path, b"0123456789ABCDEF").await.unwrap();

        let folders = Arc::new(RwLock::new(vec![SharedFolder {
            id: "f1".into(),
            name: "Videos".into(),
            path: dir.path().to_string_lossy().to_string(),
        }]));
        let port = start_media_server(0, folders).await.unwrap();

        let client = reqwest::Client::new();
        let list: Vec<MediaItem> = client
            .get(format!("http://127.0.0.1:{port}/api/media/list"))
            .send()
            .await
            .unwrap()
            .json()
            .await
            .unwrap();
        assert_eq!(list.len(), 1);

        let resp = client
            .get(format!("http://127.0.0.1:{port}/api/media/stream/{}", list[0].id))
            .header("Range", "bytes=4-9")
            .send()
            .await
            .unwrap();
        assert_eq!(resp.status(), reqwest::StatusCode::PARTIAL_CONTENT);
        let body = resp.bytes().await.unwrap();
        assert_eq!(&body[..], b"456789");
    }
}
