//! Record codec shared by the SQLite engine, the snapshot path and the legacy
//! database importer.
//!
//! Every stored row carries an explicit encoding tag, so compression never
//! depends on guessing from the first payload byte. Values are raw bincode,
//! plain zstd frames, or zstd frames trained with the request-log dictionary.
//! Snapshots keep the portable request-log frame (`0x5A` marker) so existing
//! backups stay readable and the backup format does not change.

use std::borrow::Cow;
use std::cell::RefCell;

use super::Table;
use super::dictionary::current_request_log_dictionary;
use crate::infra::storage::StorageError;
use serde::{Serialize, de::DeserializeOwned};

thread_local! {
    /// Per-thread zstd contexts preloaded with the current request-log
    /// dictionary, keyed by dictionary identity so a reload swaps them. This
    /// pays the dictionary load once per reload instead of once per record.
    static DICT_COMPRESSOR: RefCell<Option<(&'static [u8], zstd::bulk::Compressor<'static>)>> =
        const { RefCell::new(None) };
    static DICT_DECOMPRESSOR: RefCell<Option<(&'static [u8], zstd::bulk::Decompressor<'static>)>> =
        const { RefCell::new(None) };
}

/// Stored encoding tag: the value is raw bincode.
pub(super) const ENCODING_RAW: u8 = 0;
/// Stored encoding tag: the value is a plain zstd frame.
pub(super) const ENCODING_ZSTD: u8 = 1;
/// Stored encoding tag: the value is a zstd frame trained with the
/// request-log dictionary. It is only decodable while that dictionary is loaded.
pub(super) const ENCODING_ZSTD_DICTIONARY: u8 = 2;

/// Format marker for request-log frames inside snapshots (backups). Values in
/// backups are either raw bincode or this marker followed by a zstd frame.
pub(super) const SNAPSHOT_FRAME_PREFIX: u8 = 0x5A; // b'Z' for zstd

/// Compression level: zstd's middle range, where the ratio is close to the
/// maximum while encode cost stays far below the write's durability cost.
pub(super) const COMPRESSION_LEVEL: i32 = 7;

/// Compression is only profitable above this size; smaller values stay raw so
/// tiny rows do not pay the frame header and dictionary warm-up.
pub(super) const COMPRESSION_MIN_BYTES: usize = 512;

/// A compressed value may legitimately expand to a multiple of its frame size,
/// but never to hundreds of megabytes. Anything larger is treated as corrupt
/// input rather than an allocation request. The bound is generous next to
/// `MAX_RECORD_FIELD_BYTES` (16 MiB) plus framing overhead.
pub(super) const MAX_COMPRESSED_EXPANSION: usize = 17 * 1024 * 1024;

pub(super) fn encode_record<T: Serialize>(record: &T) -> Result<Vec<u8>, StorageError> {
    bincode::serialize(record).map_err(|error| StorageError::Codec(error.to_string()))
}

pub(super) fn decode_record<T: DeserializeOwned>(bytes: &[u8]) -> Result<T, StorageError> {
    bincode::deserialize(bytes).map_err(|error| StorageError::Codec(error.to_string()))
}

/// Choose the stored form of one raw bincode payload. Request logs use the
/// dictionary when one is loaded; other tables use plain zstd.
pub(super) fn encode_stored(table: Table, raw: &[u8]) -> Result<(u8, Cow<'_, [u8]>), StorageError> {
    if table == Table::RequestLogs
        && raw.len() >= COMPRESSION_MIN_BYTES
        && let Some(dictionary) = current_request_log_dictionary()
    {
        let compressed = compress_with_dictionary(raw, dictionary)?;
        if compressed.len() < raw.len() {
            return Ok((ENCODING_ZSTD_DICTIONARY, Cow::Owned(compressed)));
        }
        return Ok((ENCODING_RAW, Cow::Borrowed(raw)));
    }
    encode_plain(raw)
}

/// Store a payload with plain zstd or raw, never with the request-log
/// dictionary. Used by paths that must not depend on process-wide dictionary
/// state, such as the legacy import.
pub(super) fn encode_plain(raw: &[u8]) -> Result<(u8, Cow<'_, [u8]>), StorageError> {
    if raw.len() < COMPRESSION_MIN_BYTES {
        return Ok((ENCODING_RAW, Cow::Borrowed(raw)));
    }
    let compressed = zstd::bulk::compress(raw, COMPRESSION_LEVEL)
        .map_err(|error| StorageError::Codec(format!("record compression failed: {error}")))?;
    if compressed.len() >= raw.len() {
        return Ok((ENCODING_RAW, Cow::Borrowed(raw)));
    }
    Ok((ENCODING_ZSTD, Cow::Owned(compressed)))
}

/// Recover the raw bincode payload of a stored value. Raw values are borrowed;
/// compressed values are decompressed with a bounded output size.
pub(super) fn decode_stored(encoding: u8, bytes: &[u8]) -> Result<Cow<'_, [u8]>, StorageError> {
    match encoding {
        ENCODING_RAW => Ok(Cow::Borrowed(bytes)),
        ENCODING_ZSTD => zstd::bulk::decompress(bytes, MAX_COMPRESSED_EXPANSION)
            .map(Cow::Owned)
            .map_err(|error| StorageError::Codec(format!("record decompression failed: {error}"))),
        ENCODING_ZSTD_DICTIONARY => {
            let dictionary = current_request_log_dictionary().ok_or_else(|| {
                StorageError::Codec(
                    "a request-log frame needs its compression dictionary, which is not loaded"
                        .to_owned(),
                )
            })?;
            decompress_with_dictionary(bytes, dictionary).map(Cow::Owned)
        }
        other => Err(StorageError::Codec(format!(
            "stored record uses unknown encoding {other}"
        ))),
    }
}

/// Decode a snapshot request-log value with an explicit dictionary. Accepts
/// both the marker frame and raw bincode, so backups written before and after
/// the storage change restore the same way.
pub(crate) fn decode_request_log_bytes<T: DeserializeOwned>(
    bytes: &[u8],
    dictionary: Option<&[u8]>,
) -> Result<T, StorageError> {
    let payload = decode_snapshot_payload(bytes, dictionary)?;
    bincode::deserialize(&payload).map_err(|error| StorageError::Codec(error.to_string()))
}

/// Return the raw bincode payload of a snapshot value, decompressing a
/// request-log marker frame with `dictionary` when present.
pub(crate) fn decode_snapshot_payload<'a>(
    bytes: &'a [u8],
    dictionary: Option<&[u8]>,
) -> Result<Cow<'a, [u8]>, StorageError> {
    if bytes.first() == Some(&SNAPSHOT_FRAME_PREFIX) {
        decompress_frame_with(&bytes[1..], dictionary).map(Cow::Owned)
    } else {
        Ok(Cow::Borrowed(bytes))
    }
}

/// Wrap a raw payload as a snapshot request-log frame using the loaded
/// dictionary. Frames are self-contained when no dictionary is loaded.
pub(super) fn compress_record_payload(payload: &[u8]) -> Result<Vec<u8>, StorageError> {
    let compressed = match current_request_log_dictionary() {
        Some(dictionary) => compress_with_dictionary(payload, dictionary)?,
        None => zstd::bulk::compress(payload, COMPRESSION_LEVEL)
            .map_err(|error| StorageError::Codec(format!("record compression failed: {error}")))?,
    };
    let mut frame = compressed;
    frame.insert(0, SNAPSHOT_FRAME_PREFIX);
    Ok(frame)
}

/// Compress into a frame that requires `dictionary` to decode. Contexts are
/// cached per thread and rebuilt only when the dictionary changes.
pub(super) fn compress_with_dictionary(
    payload: &[u8],
    dictionary: &'static [u8],
) -> Result<Vec<u8>, StorageError> {
    DICT_COMPRESSOR.with(|slot| {
        let mut slot = slot.borrow_mut();
        if slot
            .as_ref()
            .is_none_or(|(cached, _)| *cached != dictionary)
        {
            let compressor = zstd::bulk::Compressor::with_dictionary(COMPRESSION_LEVEL, dictionary)
                .map_err(|error| {
                    StorageError::Codec(format!("record compression failed: {error}"))
                })?;
            *slot = Some((dictionary, compressor));
        }
        match slot.as_mut() {
            Some((_, compressor)) => compressor.compress(payload).map_err(|error| {
                StorageError::Codec(format!("record compression failed: {error}"))
            }),
            // The cache was populated directly above; this is unreachable.
            None => Err(StorageError::Codec(
                "compression context was not initialized".to_owned(),
            )),
        }
    })
}

/// Decode one frame with a borrowed dictionary that may not be `'static` (a
/// dictionary read out of a snapshot being validated). Contexts are built per
/// call; the snapshot path is bounded and admin-initiated.
fn decompress_frame_with(frame: &[u8], dictionary: Option<&[u8]>) -> Result<Vec<u8>, StorageError> {
    match dictionary {
        Some(dictionary) => zstd::bulk::Decompressor::with_dictionary(dictionary)
            .map_err(|error| StorageError::Codec(format!("record decompression failed: {error}")))?
            .decompress(frame, MAX_COMPRESSED_EXPANSION)
            .map_err(|error| StorageError::Codec(format!("record decompression failed: {error}"))),
        None => zstd::bulk::decompress(frame, MAX_COMPRESSED_EXPANSION)
            .map_err(|error| StorageError::Codec(format!("record decompression failed: {error}"))),
    }
}

fn decompress_with_dictionary(
    frame: &[u8],
    dictionary: &'static [u8],
) -> Result<Vec<u8>, StorageError> {
    DICT_DECOMPRESSOR.with(|slot| {
        let mut slot = slot.borrow_mut();
        if slot
            .as_ref()
            .is_none_or(|(cached, _)| *cached != dictionary)
        {
            let decompressor =
                zstd::bulk::Decompressor::with_dictionary(dictionary).map_err(|error| {
                    StorageError::Codec(format!("record decompression failed: {error}"))
                })?;
            *slot = Some((dictionary, decompressor));
        }
        match slot.as_mut() {
            Some((_, decompressor)) => decompressor
                .decompress(frame, MAX_COMPRESSED_EXPANSION)
                .map_err(|error| {
                    StorageError::Codec(format!("record decompression failed: {error}"))
                }),
            // The cache was populated directly above; this is unreachable.
            None => Err(StorageError::Codec(
                "decompression context was not initialized".to_owned(),
            )),
        }
    })
}
