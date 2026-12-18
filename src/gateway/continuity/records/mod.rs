//! Stream-run record storage barrel: implementation lives in `runs`, `journal`, and `replay_reads`.

mod journal;
mod replay_reads;
mod runs;

pub(crate) use journal::JournalBatch;
pub(in crate::gateway) use replay_reads::read_events_with_page_size;
#[cfg(test)]
pub(in crate::gateway) use runs::RunSnapshot;
pub(in crate::gateway) use runs::{
    BackgroundRequestSettings, create_run_with_settings, finish_run, load_run_with_settings,
};
#[cfg(test)]
pub(in crate::gateway) use runs::{append_event, append_event_with_settings, create_run, load_run};
