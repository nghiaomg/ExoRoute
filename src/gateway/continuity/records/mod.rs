//! Stream-run record storage barrel: implementation lives in `runs`, `journal`, and `replay_reads`.

mod journal;
mod replay_reads;
mod runs;

pub(crate) use journal::JournalBatch;
pub(in crate::gateway) use replay_reads::{
    read_events_with_page_size, remove_stream_run, stream_event_key, stream_run_api_key_index_key,
    truncate_error,
};
pub(in crate::gateway) use runs::{
    BackgroundRequestSettings, RunSnapshot, create_run_with_settings, finish_run,
    finish_run_with_settings, load_run_with_settings,
};
#[cfg(test)]
pub(in crate::gateway) use runs::{append_event, append_event_with_settings, create_run, load_run};
