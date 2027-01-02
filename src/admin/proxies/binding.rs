//! Rules for binding a proxy to a provider.

use super::*;

/// Whether a stored proxy record is mid-deletion. Reserved for a future delete
/// marker; the current delete removes the record in one transaction, so this is
/// always false and exists so `save_proxy` has one guard to extend.
pub(in crate::admin) fn ensure_proxy_not_deleting(_proxy: &Record) -> Result<(), StorageError> {
    Ok(())
}

/// Provider-side helper: validates that a proxy id exists and may be bound.
pub(crate) fn ensure_proxy_bindable(
    transaction: &crate::infra::storage::ReadTxn<'_, '_>,
    proxy_id: &str,
) -> Result<(), StorageError> {
    if transaction.proxy_record(proxy_id)?.is_none() {
        return Err(StorageError::Invalid(
            "the selected proxy does not exist".to_owned(),
        ));
    }
    Ok(())
}

pub(crate) fn ensure_proxy_bindable_write(
    transaction: &crate::infra::storage::WriteTxn<'_, '_>,
    proxy_id: &str,
) -> Result<(), StorageError> {
    let Some(proxy) = transaction.proxy_record(proxy_id)? else {
        return Err(StorageError::NotFound);
    };
    ensure_proxy_not_deleting(&proxy)
}

/// Provider-side helper: records or clears one provider's proxy binding.
pub(crate) fn set_provider_proxy_binding(
    transaction: &mut crate::infra::storage::WriteTxn<'_, '_>,
    provider_id: &str,
    previous_proxy_id: Option<&str>,
    next_proxy_id: Option<&str>,
) -> Result<(), StorageError> {
    if let Some(previous) = previous_proxy_id
        && Some(previous) != next_proxy_id
    {
        transaction.delete_proxy_provider_index(previous, provider_id)?;
    }
    if let Some(next) = next_proxy_id
        && Some(next) != previous_proxy_id
    {
        transaction.put_proxy_provider_index(next, provider_id)?;
    }
    Ok(())
}
