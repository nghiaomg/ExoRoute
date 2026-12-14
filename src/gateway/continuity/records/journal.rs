//! Stream-run record storage: creation with retention, event journal
//! append/replay reads, completion, and bounded cleanup helpers.

use super::replay_reads::truncate_error;
use super::runs::{
    JOURNAL_BATCH_SIZE, JOURNAL_FLUSH_INTERVAL, JOURNAL_QUEUE_CAPACITY, ReplayLimits,
    append_event_in_txn, finish_run_in_txn, mark_replay_incomplete_in_txn,
};
use crate::{
    config::UpstreamSettings,
    infra::db::{
        add_stream_retained_bytes, deduct_stream_retained_bytes, set_stream_retained_bytes,
        stream_retained_bytes,
    },
    infra::storage::{Database, Field, Record, StorageError, Table, WriteTxn},
    infra::telemetry::RequestAnalytics,
};
use bytes::Bytes;
use std::{sync::Arc, time::Duration};
use tokio::{
    sync::{mpsc, oneshot},
    task::JoinHandle,
};
// ---------------------------------------------------------------------------
// Bounded mpsc batch writer
// ---------------------------------------------------------------------------

#[derive(Clone)]
enum JournalOp {
    Append {
        run_id: String,
        payload: Bytes,
        upstream: ReplayLimits,
    },
    Finish {
        run_id: String,
        status: String,
        error: Option<String>,
        finished_at: String,
    },
    Incomplete {
        run_id: String,
        latest_sequence: i64,
    },
}

enum JournalOutcome {
    Sequence(i64),
    Applied,
}

struct JournalMessage {
    op: JournalOp,
    reply: oneshot::Sender<Result<JournalOutcome, StorageError>>,
}

/// One bounded queue shared by every stream worker, feeding a single flush
/// task so commits (and their fsyncs) are amortized across concurrent runs.
/// Each message carries its own oneshot reply: a logical error on one op is
/// reported only to that caller, while other ops in the same transaction still
/// commit. The task exits when the last handle is dropped and the channel
/// closes.
#[derive(Clone)]
pub(crate) struct JournalBatch {
    sender: mpsc::Sender<JournalMessage>,
    _writer: Arc<JoinHandle<()>>,
}

impl JournalBatch {
    pub(crate) fn start(db: Database) -> Self {
        let (sender, receiver) = mpsc::channel(JOURNAL_QUEUE_CAPACITY);
        let writer = tokio::spawn(journal_writer(db, receiver));
        Self {
            sender,
            _writer: Arc::new(writer),
        }
    }

    pub(in crate::gateway) async fn append(
        &self,
        run_id: &str,
        payload: &Bytes,
        upstream: UpstreamSettings,
    ) -> Result<i64, StorageError> {
        let outcome = self
            .request(JournalOp::Append {
                run_id: run_id.to_owned(),
                payload: payload.clone(),
                upstream: ReplayLimits::from(upstream),
            })
            .await?;
        match outcome {
            JournalOutcome::Sequence(sequence) => Ok(sequence),
            JournalOutcome::Applied => Err(StorageError::Task(
                "continuity journal returned an unexpected append outcome".to_owned(),
            )),
        }
    }

    pub(in crate::gateway) async fn finish(
        &self,
        run_id: &str,
        status: &str,
        error: Option<&str>,
        upstream: UpstreamSettings,
    ) -> Result<(), StorageError> {
        let finished_at = crate::infra::db::utc_timestamp_now()?;
        let error =
            error.map(|message| truncate_error(message, upstream.continuity_setup_error_bytes));
        match self
            .request(JournalOp::Finish {
                run_id: run_id.to_owned(),
                status: status.to_owned(),
                error,
                finished_at,
            })
            .await?
        {
            JournalOutcome::Applied => Ok(()),
            JournalOutcome::Sequence(_) => Err(StorageError::Task(
                "continuity journal returned an unexpected finish outcome".to_owned(),
            )),
        }
    }

    pub(in crate::gateway) async fn mark_incomplete(
        &self,
        run_id: &str,
        latest_sequence: i64,
    ) -> Result<(), StorageError> {
        match self
            .request(JournalOp::Incomplete {
                run_id: run_id.to_owned(),
                latest_sequence,
            })
            .await?
        {
            JournalOutcome::Applied => Ok(()),
            JournalOutcome::Sequence(_) => Err(StorageError::Task(
                "continuity journal returned an unexpected outcome".to_owned(),
            )),
        }
    }

    async fn request(&self, op: JournalOp) -> Result<JournalOutcome, StorageError> {
        let (reply, receiver) = oneshot::channel();
        self.sender
            .try_send(JournalMessage { op, reply })
            .map_err(|_| StorageError::Busy)?;
        receiver
            .await
            .map_err(|_| StorageError::Task("continuity journal writer stopped".to_owned()))?
    }
}

async fn journal_writer(db: Database, mut receiver: mpsc::Receiver<JournalMessage>) {
    let mut batch = Vec::with_capacity(JOURNAL_BATCH_SIZE);
    let mut interval = tokio::time::interval(JOURNAL_FLUSH_INTERVAL);
    interval.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Delay);
    interval.tick().await;
    loop {
        tokio::select! {
            message = receiver.recv(), if batch.len() < JOURNAL_BATCH_SIZE => match message {
                Some(message) => batch.push(message),
                None => break,
            },
            _ = interval.tick(), if !batch.is_empty() => {}
        }
        // Coalesce everything already queued without adding latency when the
        // worker is idle; a full batch still flushes immediately.
        while batch.len() < JOURNAL_BATCH_SIZE {
            match receiver.try_recv() {
                Ok(message) => batch.push(message),
                Err(_) => break,
            }
        }
        if !batch.is_empty() {
            flush_journal_batch(&db, std::mem::take(&mut batch)).await;
        }
    }
    if !batch.is_empty() {
        flush_journal_batch(&db, batch).await;
    }
}

async fn flush_journal_batch(db: &Database, batch: Vec<JournalMessage>) {
    let ops: Vec<JournalOp> = batch.iter().map(|message| message.op.clone()).collect();
    let result = db
        .write(move |transaction| {
            let mut outcomes = Vec::with_capacity(ops.len());
            for op in &ops {
                outcomes.push(apply_journal_op(transaction, op));
            }
            Ok::<_, StorageError>(outcomes)
        })
        .await;
    match result {
        Ok(outcomes) => {
            for (message, outcome) in batch.into_iter().zip(outcomes) {
                let _ = message.reply.send(outcome);
            }
        }
        Err(error) => {
            tracing::warn!(%error, records = batch.len(), "continuity journal batch failed");
            for message in batch {
                let _ = message.reply.send(Err(StorageError::Backend(format!(
                    "continuity journal batch failed: {error}"
                ))));
            }
        }
    }
}

fn apply_journal_op(
    transaction: &mut WriteTxn<'_, '_>,
    op: &JournalOp,
) -> Result<JournalOutcome, StorageError> {
    match op {
        JournalOp::Append {
            run_id,
            payload,
            upstream,
        } => append_event_in_txn(transaction, run_id, payload, *upstream)
            .map(JournalOutcome::Sequence),
        JournalOp::Finish {
            run_id,
            status,
            error,
            finished_at,
        } => finish_run_in_txn(transaction, run_id, status, error.as_deref(), finished_at)
            .map(|()| JournalOutcome::Applied),
        JournalOp::Incomplete {
            run_id,
            latest_sequence,
        } => mark_replay_incomplete_in_txn(transaction, run_id, *latest_sequence)
            .map(|()| JournalOutcome::Applied),
    }
}
