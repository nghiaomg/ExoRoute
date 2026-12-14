//! Admin session token lifecycle: issue, rotate, and revoke.
//!
//! Owns the refresh-token state machine and family-cap eviction. Record
//! encoding lives in `records.rs`; HTTP handlers live in `handlers.rs`.

use super::records::{
    SESSION_CREATED_INDEX, digest_key, refresh_token_record, remove_session_family_ref,
    revoke_family_record_ref, session_created_index_key, session_family_active,
    session_family_record, session_token_index_key,
};
use super::{IssuedAdminSession, MAX_REFRESH_GENERATION, MAX_SESSION_FAMILIES, RefreshResult};
use crate::{
    infra::db::stores::{AdminAuthStore, AdminAuthStoreMut},
    infra::storage::{Field, Record, StorageError, Table, WriteTxn},
    state::AppState,
};

pub(crate) async fn issue_admin_session(
    state: &crate::state::AdminRuntime,
    must_change_password: bool,
) -> Result<IssuedAdminSession, StorageError> {
    issue_admin_session_at(state, must_change_password, super::db_now_unix_seconds()?).await
}

pub(crate) async fn issue_admin_session_at(
    state: &crate::state::AdminRuntime,
    must_change_password: bool,
    now: i64,
) -> Result<IssuedAdminSession, StorageError> {
    let family_id = uuid::Uuid::new_v4().simple().to_string();
    let refresh_token = super::new_token()?;
    let access_token = state
        .generate_admin_access_token()
        .map_err(|_| StorageError::Invalid("secure random source is unavailable".into()))?;
    let refresh_hash = super::token_digest(&refresh_token);
    let idle_expiry = now.saturating_add(super::IDLE_TTL_SECONDS);
    let absolute_expiry = now.saturating_add(super::ABSOLUTE_TTL_SECONDS);
    let refresh_hash_key = digest_key(&refresh_hash);
    let family = session_family_record(
        &family_id,
        now,
        now,
        idle_expiry,
        absolute_expiry,
        must_change_password,
        None,
    );
    let token_record = refresh_token_record(&family_id, 0, now, None);
    let family_for_write = family_id.clone();
    let evicted_family = state
        .db
        .write(move |transaction| {
            // Reconcile every stale or inactive family inside this
            // transaction before applying the cap. A stale index entry is
            // repaired (its dangling index row is removed) instead of
            // permanently blocking login, and cleanup runs before the cap
            // check so an over-cap table of expired families self-heals
            // rather than wedging every login and password change.
            cleanup_expired_session_families(transaction, now)?;
            let evicted = evict_oldest_active_session_family(transaction, now)?;
            transaction.put_session_family_if_absent(&family_for_write, &family)?;
            let created_index = session_created_index_key(now, &family_for_write)?;
            transaction.put_session_index_if_absent(&created_index, &family_for_write)?;
            transaction.put_refresh_token_if_absent(&refresh_hash_key, &token_record)?;
            let token_index = session_token_index_key(&family_for_write, 0)?;
            transaction.put_session_index_if_absent(&token_index, &refresh_hash_key)?;
            Ok(evicted)
        })
        .await?;

    if let Some(evicted_family) = evicted_family {
        state.revoke_admin_family(&evicted_family).await;
    }
    state
        .cache_admin_access_token(access_token.clone(), family_id, must_change_password)
        .await;
    Ok(IssuedAdminSession {
        access_token,
        refresh_token,
        must_change_password,
        refresh_max_age: super::IDLE_TTL_SECONDS,
    })
}

/// Hard bound on the families a single cleanup pass may remove. The window
/// is paged by cursor so an arbitrarily large stale table still drains over
/// successive login/refresh transactions instead of one unbounded scan.
pub(crate) const SESSION_CLEANUP_BATCH_LIMIT: usize = 512;
/// Hard bound on the families `revoke_all_sessions_in_transaction` will
/// rewrite. Beyond this the caller fails closed rather than scanning a
/// corrupted table without limit; the bound is far above the live cap and
/// cleanup continuously drains inactive rows, so it is not reachable on
/// data produced by the issue path.
const SESSION_REVOKE_ALL_LIMIT: usize = 1_000_000;

fn session_family_cap() -> usize {
    usize::try_from(MAX_SESSION_FAMILIES).unwrap_or(128)
}

/// Remove every inactive (expired or revoked) family reachable in one
/// bounded pass, repairing stale index entries (a created-index row whose
/// family record is gone) by deleting the dangling row. Never fails on
/// stale data: corruption heals instead of wedging login.
pub(crate) fn cleanup_expired_session_families(
    transaction: &mut WriteTxn<'_, '_>,
    now: i64,
) -> Result<(), StorageError> {
    let mut removed = 0usize;
    let mut cursor: Option<String> = None;
    loop {
        let page = transaction.session_created_index_after(
            SESSION_CREATED_INDEX,
            cursor.as_deref(),
            SESSION_CLEANUP_BATCH_LIMIT.saturating_add(1),
        )?;
        if page.is_empty() {
            break;
        }
        let page_len = page.len();
        for (index, family_id) in &page {
            cursor = Some(index.clone());
            let Some(record) = transaction.session_family_record(family_id)? else {
                // Stale created-index entry: drop the dangling index row so
                // later logins stop tripping over it.
                tracing::warn!(
                    family_id,
                    "removing stale admin session index entry with no family record"
                );
                transaction.delete_session_index(index)?;
                removed += 1;
                continue;
            };
            if !session_family_active(&record, now)? {
                remove_session_family_ref(transaction, family_id, index)?;
                removed += 1;
            }
            if removed >= SESSION_CLEANUP_BATCH_LIMIT {
                break;
            }
        }
        if page_len <= SESSION_CLEANUP_BATCH_LIMIT || removed >= SESSION_CLEANUP_BATCH_LIMIT {
            break;
        }
    }
    if removed > 0 {
        tracing::warn!(
            removed,
            "cleaned up inactive or stale admin session families before issuing a session"
        );
    }
    Ok(())
}

/// When the active-family count is at the cap, remove the oldest active
/// family (lowest created-index key) and return its id so the caller can
/// revoke its in-memory access tokens. Runs after cleanup, so expired
/// families never consume the cap. A table holding more active families
/// than the cap (only reachable through direct corruption: backup restore
/// excludes session tables and the issue path enforces the cap) is drained
/// back to the cap here instead of failing the login.
fn evict_oldest_active_session_family(
    transaction: &mut WriteTxn<'_, '_>,
    now: i64,
) -> Result<Option<String>, StorageError> {
    let cap = session_family_cap();
    // One bounded scan collects the active families in created order. The
    // scan window (cap + one cleanup batch) is far above the live cap.
    let scan_limit = cap.saturating_add(SESSION_CLEANUP_BATCH_LIMIT);
    let page = transaction.session_created_index_page(SESSION_CREATED_INDEX, scan_limit)?;
    let mut active: Vec<(String, String)> = Vec::new();
    for (index, family_id) in &page {
        let Some(record) = transaction.session_family_record(family_id)? else {
            continue;
        };
        if session_family_active(&record, now)? {
            active.push((index.clone(), family_id.clone()));
        }
    }
    if active.len() < cap {
        return Ok(None);
    }
    // Remove the surplus so the insertion below lands at the cap, and
    // report the oldest eviction so the caller revokes its access tokens.
    let surplus = active.len().saturating_sub(cap).saturating_add(1);
    let mut evicted_oldest: Option<String> = None;
    for (position, (index, family_id)) in active.iter().enumerate() {
        if position >= surplus {
            break;
        }
        remove_session_family_ref(transaction, family_id, index)?;
        if evicted_oldest.is_none() {
            evicted_oldest = Some(family_id.clone());
        }
    }
    if active.len() > cap {
        tracing::warn!(
            active = active.len(),
            cap,
            "admin session family table exceeded its cap; drained the oldest families"
        );
    }
    Ok(evicted_oldest)
}

pub(crate) async fn rotate_refresh_token(
    state: &crate::state::AdminRuntime,
    presented_token: &str,
) -> Result<RefreshResult, StorageError> {
    rotate_refresh_token_at(state, presented_token, super::db_now_unix_seconds()?).await
}

pub(crate) async fn rotate_refresh_token_at(
    state: &crate::state::AdminRuntime,
    presented_token: &str,
    now: i64,
) -> Result<RefreshResult, StorageError> {
    let presented_hash = super::token_digest(presented_token);
    let next_token = super::new_token()?;
    let access_token = state
        .generate_admin_access_token()
        .map_err(|_| StorageError::Invalid("secure random source is unavailable".into()))?;
    let next_hash = super::token_digest(&next_token);
    let presented_hash_key = digest_key(&presented_hash);
    let next_hash_key = digest_key(&next_hash);
    let rotation = state
        .db
        .write(move |transaction| {
            cleanup_expired_session_families(transaction, now)?;
            let Some(mut token_record) = transaction.refresh_token_record(&presented_hash_key)?
            else {
                return Ok(super::RotationCommit::Invalid(None));
            };
            let family_id = token_record.text("family_id")?.to_owned();
            let generation = token_record.integer("generation")?;
            if token_record.optional_integer("consumed_at")?.is_some() {
                revoke_family_record_ref(transaction, &family_id, now)?;
                return Ok(super::RotationCommit::Invalid(Some(family_id)));
            }
            let Some(mut family) = transaction.session_family_record(&family_id)? else {
                return Ok(super::RotationCommit::Invalid(None));
            };
            let absolute_expiry = family.integer("absolute_expires_at")?;
            let must_change_password = family.boolean("must_change_password")?;
            if !session_family_active(&family, now)? {
                revoke_family_record_ref(transaction, &family_id, now)?;
                return Ok(super::RotationCommit::Invalid(Some(family_id)));
            }
            let Some(next_generation) = generation
                .checked_add(1)
                .filter(|next| *next <= MAX_REFRESH_GENERATION)
            else {
                revoke_family_record_ref(transaction, &family_id, now)?;
                return Ok(super::RotationCommit::Invalid(Some(family_id)));
            };
            token_record.insert("consumed_at", Field::I64(now));
            transaction.put_refresh_token(&presented_hash_key, &token_record)?;
            let next_idle_expiry = now
                .saturating_add(super::IDLE_TTL_SECONDS)
                .min(absolute_expiry);
            family.insert("last_refresh_at", Field::I64(now));
            family.insert("idle_expires_at", Field::I64(next_idle_expiry));
            transaction.put_session_family(&family_id, &family)?;
            let next_record = refresh_token_record(&family_id, next_generation, now, None);
            transaction.put_refresh_token_if_absent(&next_hash_key, &next_record)?;
            let next_index = session_token_index_key(&family_id, next_generation)?;
            transaction.put_session_index_if_absent(&next_index, &next_hash_key)?;
            Ok(super::RotationCommit::Rotated {
                family_id,
                must_change_password,
                next_idle_expiry,
            })
        })
        .await?;

    let (family_id, must_change_password, next_idle_expiry) = match rotation {
        super::RotationCommit::Invalid(Some(family_id)) => {
            state.revoke_admin_family(&family_id).await;
            return Ok(RefreshResult::Invalid);
        }
        super::RotationCommit::Invalid(None) => return Ok(RefreshResult::Invalid),
        super::RotationCommit::Rotated {
            family_id,
            must_change_password,
            next_idle_expiry,
        } => (family_id, must_change_password, next_idle_expiry),
    };

    state
        .cache_admin_access_token(access_token.clone(), family_id, must_change_password)
        .await;
    Ok(RefreshResult::Rotated(IssuedAdminSession {
        access_token,
        refresh_token: next_token,
        must_change_password,
        refresh_max_age: next_idle_expiry.saturating_sub(now).max(0),
    }))
}

pub(crate) async fn revoke_family_in_database(
    state: &crate::state::AdminRuntime,
    family_id: &str,
) -> Result<(), StorageError> {
    let now = super::db_now_unix_seconds()?;
    let family_id_owned = family_id.to_owned();
    state
        .db
        .write(move |transaction| revoke_family_record_ref(transaction, &family_id_owned, now))
        .await?;
    state.revoke_admin_family(family_id).await;
    Ok(())
}

pub(crate) async fn family_is_active(
    state: &crate::state::AdminRuntime,
    family_id: &str,
) -> Result<bool, StorageError> {
    let now = super::db_now_unix_seconds()?;
    let family_id = family_id.to_owned();
    state
        .db
        .read(move |transaction| {
            let Some(family) = transaction.session_family_record(&family_id)? else {
                return Ok(false);
            };
            session_family_active(&family, now)
        })
        .await
}

/// Revoke every session family in this transaction (password change).
/// Pages through the whole table up to a large hard bound instead of
/// failing when the table exceeds the live cap: a corrupt over-cap table
/// must not wedge the password change that is the recovery path. Inactive
/// rows are drained continuously by cleanup on the issue/rotate paths, so
/// the bound is not reachable from data the issue path produced.
pub(crate) fn revoke_all_sessions_in_transaction(
    transaction: &mut WriteTxn<'_, '_>,
) -> Result<(), StorageError> {
    let now = super::db_now_unix_seconds()?;
    let mut cursor: Option<String> = None;
    let mut revoked = 0usize;
    loop {
        let page = transaction.session_families_after(
            cursor.as_deref(),
            SESSION_CLEANUP_BATCH_LIMIT.saturating_add(1),
        )?;
        if page.is_empty() {
            break;
        }
        let page_len = page.len();
        for (id, mut family) in page {
            cursor = Some(id.clone());
            revoked += 1;
            if revoked > SESSION_REVOKE_ALL_LIMIT {
                return Err(StorageError::Invalid(
                    "admin session family table exceeds its recovery bound".to_owned(),
                ));
            }
            if family.optional_integer("revoked_at")?.is_none() {
                family.insert("revoked_at", Field::I64(now));
                transaction.put_session_family(&id, &family)?;
            }
        }
        if page_len <= SESSION_CLEANUP_BATCH_LIMIT {
            break;
        }
    }
    Ok(())
}
