//! Saved dashboard chats. Titles and transcripts arrive already encrypted.

use crate::infra::storage::{Database, Field, Record, StorageError, Table, WriteTxn};

/// A full table is rejected rather than trimmed, so nothing disappears
/// without the operator deleting it.
pub(crate) const MAX_CONVERSATIONS: usize = 200;

pub(crate) struct StoredConversation {
    pub id: String,
    pub title: Vec<u8>,
    pub transcript: Vec<u8>,
    pub model_label: String,
    pub pinned: bool,
    pub updated_ms: i64,
}

#[derive(Debug, PartialEq, Eq)]
pub(crate) enum SaveOutcome {
    Saved,
    Full,
    Missing,
}

fn from_record(id: String, record: &Record) -> Result<StoredConversation, StorageError> {
    Ok(StoredConversation {
        id,
        title: record.bytes("title")?.to_vec(),
        transcript: record.bytes("transcript")?.to_vec(),
        model_label: record.text("model_label")?.to_owned(),
        pinned: record.boolean("pinned")?,
        updated_ms: record.integer("updated_ms")?,
    })
}

fn to_record(conversation: &StoredConversation) -> Record {
    Record::new()
        .with("title", Field::Bytes(conversation.title.clone()))
        .with("transcript", Field::Bytes(conversation.transcript.clone()))
        .with("model_label", Field::Text(conversation.model_label.clone()))
        .with("pinned", Field::Bool(conversation.pinned))
        .with("updated_ms", Field::I64(conversation.updated_ms))
}

pub(crate) async fn all(db: &Database) -> Result<Vec<StoredConversation>, StorageError> {
    db.read(|transaction| {
        transaction
            .scan_prefix::<Record>(Table::Conversations, "", MAX_CONVERSATIONS)?
            .into_iter()
            .map(|(id, record)| from_record(id, &record))
            .collect()
    })
    .await
}

pub(crate) async fn load(
    db: &Database,
    id: &str,
) -> Result<Option<StoredConversation>, StorageError> {
    let id = id.to_owned();
    db.read(move |transaction| {
        transaction
            .get::<Record>(Table::Conversations, &id)?
            .map(|record| from_record(id.clone(), &record))
            .transpose()
    })
    .await
}

fn is_full(transaction: &mut WriteTxn<'_, '_>) -> Result<bool, StorageError> {
    Ok(transaction
        .scan_prefix::<Record>(Table::Conversations, "", MAX_CONVERSATIONS)?
        .len()
        >= MAX_CONVERSATIONS)
}

/// Creates the conversation, or replaces the content of an existing one and
/// keeps its title and pin.
pub(crate) async fn save(
    db: &Database,
    conversation: StoredConversation,
    create: bool,
) -> Result<SaveOutcome, StorageError> {
    db.write(move |transaction| {
        let existing = transaction.get::<Record>(Table::Conversations, &conversation.id)?;
        let record = match (existing, create) {
            (None, false) => return Ok(SaveOutcome::Missing),
            (None, true) if is_full(transaction)? => return Ok(SaveOutcome::Full),
            (None, true) => to_record(&conversation),
            (Some(mut record), _) => {
                record.insert("transcript", Field::Bytes(conversation.transcript.clone()));
                record.insert("model_label", Field::Text(conversation.model_label.clone()));
                record.insert("updated_ms", Field::I64(conversation.updated_ms));
                record
            }
        };
        transaction.put(Table::Conversations, &conversation.id, &record)?;
        Ok(SaveOutcome::Saved)
    })
    .await
}

/// Renames or pins. Returns false when there is no such conversation.
pub(crate) async fn update(
    db: &Database,
    id: &str,
    title: Option<Vec<u8>>,
    pinned: Option<bool>,
) -> Result<bool, StorageError> {
    let id = id.to_owned();
    db.write(move |transaction| {
        let Some(mut record) = transaction.get::<Record>(Table::Conversations, &id)? else {
            return Ok(false);
        };
        if let Some(title) = title.clone() {
            record.insert("title", Field::Bytes(title));
        }
        if let Some(pinned) = pinned {
            record.insert("pinned", Field::Bool(pinned));
        }
        transaction.put(Table::Conversations, &id, &record)?;
        Ok(true)
    })
    .await
}

pub(crate) async fn delete(db: &Database, id: &str) -> Result<bool, StorageError> {
    let id = id.to_owned();
    db.write(move |transaction| transaction.delete(Table::Conversations, &id))
        .await
}

pub(crate) async fn delete_all(db: &Database) -> Result<(), StorageError> {
    db.write(|transaction| transaction.clear(Table::Conversations))
        .await
}
