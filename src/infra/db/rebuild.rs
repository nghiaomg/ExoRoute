//! Per-domain secondary-index rebuild for backup restore.
//!
//! Each domain owns its `rebuild_indexes` here; `admin::database` only
//! coordinates the registered list and strips derived tables first.

use crate::{
    infra::{
        db::{
            fields::{
                api_key_fields as akf, provider_api_key_fields as pkf, provider_fields as pf,
                provider_model_fields as pmf, proxy_endpoint_fields as pef, proxy_fields as pxf,
                route_fields as rf, route_target_fields as rtf,
            },
            providers as prov, proxies as prox, stores as st,
        },
        storage::{Record, SnapshotEntry, Table},
    },
    provider_adapters,
};

pub fn put_index(
    indexes: &mut Vec<SnapshotEntry>,
    table: Table,
    key: String,
    value: String,
) -> Result<(), &'static str> {
    let encoded = bincode::serialize(&value).map_err(|_| "The backup indexes are invalid.")?;
    indexes.push(SnapshotEntry {
        table,
        key,
        value: encoded,
    });
    Ok(())
}

pub fn is_derived_index(table: Table) -> bool {
    matches!(
        table,
        Table::Indexes
            | Table::RequestLogIndex
            | Table::StatisticsIndex
            | Table::ApiKeyIndex
            | Table::ApiKeyTokenIndex
            | Table::ProviderNameIndex
            | Table::ProviderApiKeyIndex
            | Table::ProviderApiKeyAvailabilityIndex
            | Table::ProviderApiKeyCreatedIndex
            | Table::ProviderModelIndex
            | Table::RouteNameIndex
            | Table::RouteTargetProviderIndex
            | Table::RouteTargetComboIndex
            | Table::ProxyNameIndex
            | Table::ProxyEndpointRefIndex
            | Table::ProxyProviderIndex
    )
}

pub fn index_provider_record(
    indexes: &mut Vec<SnapshotEntry>,
    record: &Record,
) -> Result<(), &'static str> {
    let id = record
        .text(pf::ID)
        .map_err(|_| "The backup contains an invalid provider record.")?;
    let name = record
        .text(pf::NAME)
        .map_err(|_| "The backup contains an invalid provider record.")?;
    let adapter_id = record
        .optional_text(pf::ADAPTER_ID)
        .map_err(|_| "The backup contains an invalid provider record.")?
        .unwrap_or(provider_adapters::GENERIC_ADAPTER_ID);
    let prefix = prov::normalized_provider_model_prefix_for_adapter(
        record.optional_text(pf::MODEL_PREFIX).ok().flatten(),
        id,
        adapter_id,
    )
    .map_err(|_| "The backup contains an invalid provider model prefix.")?;
    if prov::validate_provider_deletion_state(record)
        .map_err(|_| "The backup contains invalid provider deletion state.")?
    {
        put_index(
            indexes,
            Table::Indexes,
            prov::provider_deletion_index_key(id)
                .map_err(|_| "The backup contains an invalid provider deletion index.")?,
            id.to_owned(),
        )?;
    }
    put_index(
        indexes,
        Table::ProviderNameIndex,
        prov::provider_name_index_key(name, id)
            .map_err(|_| "The backup contains an invalid provider index.")?,
        id.to_owned(),
    )?;
    put_index(
        indexes,
        Table::Indexes,
        prov::provider_prefix_index_key(&prefix)
            .map_err(|_| "The backup contains an invalid provider index.")?,
        id.to_owned(),
    )?;
    if let Some(proxy_id) = record
        .optional_text(pf::PROXY_ID)
        .map_err(|_| "The backup contains an invalid provider proxy binding.")?
    {
        put_index(
            indexes,
            Table::ProxyProviderIndex,
            prox::proxy_provider_index_key(proxy_id, id)
                .map_err(|_| "The backup contains an invalid provider proxy index.")?,
            id.to_owned(),
        )?;
    }
    Ok(())
}

pub fn index_provider_api_key(
    indexes: &mut Vec<SnapshotEntry>,
    record: &Record,
) -> Result<(), &'static str> {
    let id = record
        .text(pkf::ID)
        .map_err(|_| "The backup contains an invalid provider API key.")?;
    let (all_key, created_key, available_key) = prov::provider_api_key_index_keys(record)
        .map_err(|_| "The backup contains an invalid provider API key index.")?;
    put_index(indexes, Table::ProviderApiKeyIndex, all_key, id.to_owned())?;
    put_index(
        indexes,
        Table::ProviderApiKeyCreatedIndex,
        created_key,
        id.to_owned(),
    )?;
    if record
        .boolean(pkf::ENABLED)
        .map_err(|_| "The backup contains an invalid provider API key.")?
        && !record
            .boolean(pkf::INVALID)
            .map_err(|_| "The backup contains an invalid provider API key.")?
    {
        put_index(
            indexes,
            Table::ProviderApiKeyAvailabilityIndex,
            available_key,
            id.to_owned(),
        )?;
    }
    if let Some(identity_key) = prov::provider_api_key_identity_index_key(record)
        .map_err(|_| "The backup contains an invalid provider API key index.")?
    {
        put_index(
            indexes,
            Table::ProviderApiKeyIndex,
            identity_key,
            id.to_owned(),
        )?;
    }
    Ok(())
}

pub fn index_provider_model(
    indexes: &mut Vec<SnapshotEntry>,
    record: &Record,
) -> Result<(), &'static str> {
    let provider_id = record
        .text(pmf::PROVIDER_ID)
        .map_err(|_| "The backup contains an invalid provider model.")?;
    let model = record
        .text(pmf::MODEL)
        .map_err(|_| "The backup contains an invalid provider model.")?;
    put_index(
        indexes,
        Table::ProviderModelIndex,
        crate::infra::db::keys::provider_model_index_key(provider_id, model)
            .map_err(|_| "The backup contains an invalid provider model index.")?,
        model.to_owned(),
    )?;
    Ok(())
}

pub fn index_route(indexes: &mut Vec<SnapshotEntry>, record: &Record) -> Result<(), &'static str> {
    let id = record
        .text(rf::ID)
        .map_err(|_| "The backup contains an invalid route.")?;
    let name = record
        .text(rf::NAME)
        .map_err(|_| "The backup contains an invalid route.")?;
    put_index(
        indexes,
        Table::RouteNameIndex,
        st::route_name_index_key(name, id)
            .map_err(|_| "The backup contains an invalid route index.")?,
        id.to_owned(),
    )?;
    Ok(())
}

pub fn index_route_target(
    indexes: &mut Vec<SnapshotEntry>,
    record: &Record,
    entry_key: &str,
) -> Result<(), &'static str> {
    if let Some(combo_id) = record
        .optional_text(rtf::COMBO_ID)
        .map_err(|_| "The backup contains an invalid route target.")?
    {
        let route_id = record
            .text(rtf::ROUTE_ID)
            .map_err(|_| "The backup contains an invalid route target.")?;
        put_index(
            indexes,
            Table::RouteTargetComboIndex,
            st::route_target_combo_index_key(combo_id, entry_key)
                .map_err(|_| "The backup contains an invalid route target index.")?,
            route_id.to_owned(),
        )?;
    } else {
        let provider_id = record
            .text(rtf::PROVIDER_ID)
            .map_err(|_| "The backup contains an invalid route target.")?;
        put_index(
            indexes,
            Table::RouteTargetProviderIndex,
            st::route_target_provider_index_key(provider_id, entry_key)
                .map_err(|_| "The backup contains an invalid route target index.")?,
            entry_key.to_owned(),
        )?;
    }
    Ok(())
}

pub fn index_proxy(indexes: &mut Vec<SnapshotEntry>, record: &Record) -> Result<(), &'static str> {
    let id = record
        .text(pxf::ID)
        .map_err(|_| "The backup contains an invalid proxy.")?;
    let name = record
        .text(pxf::NAME)
        .map_err(|_| "The backup contains an invalid proxy.")?;
    put_index(
        indexes,
        Table::ProxyNameIndex,
        prox::proxy_name_index_key(name, id)
            .map_err(|_| "The backup contains an invalid proxy index.")?,
        id.to_owned(),
    )?;
    Ok(())
}

pub fn index_proxy_endpoint(
    indexes: &mut Vec<SnapshotEntry>,
    record: &Record,
    entry_key: &str,
) -> Result<(), &'static str> {
    if let Some(reference) = record
        .optional_text(pef::REF_PROXY_ID)
        .map_err(|_| "The backup contains an invalid proxy endpoint.")?
    {
        let proxy_id = record
            .text(pef::PROXY_ID)
            .map_err(|_| "The backup contains an invalid proxy endpoint.")?;
        put_index(
            indexes,
            Table::ProxyEndpointRefIndex,
            prox::proxy_endpoint_ref_index_key(reference, entry_key)
                .map_err(|_| "The backup contains an invalid proxy endpoint index.")?,
            proxy_id.to_owned(),
        )?;
    }
    Ok(())
}

pub fn index_gateway_api_key(
    indexes: &mut Vec<SnapshotEntry>,
    record: &Record,
) -> Result<(), &'static str> {
    let id = record
        .text(akf::ID)
        .map_err(|_| "The backup contains an invalid gateway API key.")?;
    let created_at = record
        .text(akf::CREATED_AT)
        .map_err(|_| "The backup contains an invalid gateway API key.")?;
    let token_hash = record
        .bytes(akf::TOKEN_HASH)
        .map_err(|_| "The backup contains an invalid gateway API key.")?;
    put_index(
        indexes,
        Table::ApiKeyIndex,
        st::api_key_index_key(created_at, id)
            .map_err(|_| "The backup contains an invalid gateway API key index.")?,
        id.to_owned(),
    )?;
    put_index(
        indexes,
        Table::ApiKeyTokenIndex,
        st::api_key_token_index_key(token_hash),
        id.to_owned(),
    )?;
    Ok(())
}

pub fn index_request_log(
    indexes: &mut Vec<SnapshotEntry>,
    record: &Record,
) -> Result<(), &'static str> {
    let id = record
        .text("id")
        .map_err(|_| "The backup contains an invalid request log.")?;
    let created_at = record
        .text("created_at")
        .map_err(|_| "The backup contains an invalid request log.")?;
    put_index(
        indexes,
        Table::RequestLogIndex,
        crate::infra::db::keys::request_log_index_key(created_at, id)
            .map_err(|_| "The backup contains an invalid request log index.")?,
        id.to_owned(),
    )?;
    put_index(
        indexes,
        Table::RequestLogIndex,
        crate::infra::db::keys::request_log_desc_index_key(created_at, id)
            .map_err(|_| "The backup contains an invalid request log index.")?,
        id.to_owned(),
    )?;
    if let Some(api_key_id) = record
        .optional_text("api_key_id")
        .map_err(|_| "The backup contains an invalid request log.")?
    {
        put_index(
            indexes,
            Table::RequestLogIndex,
            crate::infra::db::keys::request_log_api_key_index_key(api_key_id, created_at, id)
                .map_err(|_| "The backup contains an invalid request log index.")?,
            id.to_owned(),
        )?;
    }
    Ok(())
}

pub fn index_provider_usage_meter(record: &Record, entry_key: &str) -> Result<(), &'static str> {
    let (credential_id, minute_text) = entry_key
        .rsplit_once('/')
        .ok_or("The backup contains an invalid provider usage meter key.")?;
    if credential_id.is_empty()
        || credential_id.len() > 256
        || credential_id.contains('/')
        || minute_text.len() != 20
    {
        return Err("The backup contains an invalid provider usage meter key.");
    }
    let minute = minute_text
        .parse::<i64>()
        .map_err(|_| "The backup contains an invalid provider usage meter key.")?;
    if minute < 0
        || record
            .text("credential_id")
            .map_err(|_| "The backup contains an invalid provider usage meter record.")?
            != credential_id
        || record
            .integer("minute")
            .map_err(|_| "The backup contains an invalid provider usage meter record.")?
            != minute
    {
        return Err("The backup contains an invalid provider usage meter record.");
    }
    for field in [
        "request_count",
        "cost_micro_usd",
        "cost_events",
        "missing_cost_events",
        "input_tokens",
        "output_tokens",
    ] {
        if record
            .integer(field)
            .map_err(|_| "The backup contains an invalid provider usage meter record.")?
            < 0
        {
            return Err("The backup contains an invalid provider usage meter record.");
        }
    }
    Ok(())
}

pub fn index_usage_window(
    indexes: &mut Vec<SnapshotEntry>,
    record: &Record,
    entry_key: &str,
) -> Result<(), &'static str> {
    let mut parts = entry_key.splitn(3, '/');
    let window_minutes = parts
        .next()
        .and_then(|v| v.parse::<i64>().ok())
        .ok_or("The backup contains an invalid statistics record.")?;
    let dimension_kind = parts
        .next()
        .and_then(|v| v.parse::<i64>().ok())
        .ok_or("The backup contains an invalid statistics record.")?;
    let dimension_id = parts
        .next()
        .ok_or("The backup contains an invalid statistics record.")?;
    let request_count = record
        .integer("request_count")
        .map_err(|_| "The backup contains an invalid statistics record.")?;
    if request_count < 0 {
        return Err("The backup contains an invalid statistics record.");
    }
    if request_count > 0 {
        put_index(
            indexes,
            Table::StatisticsIndex,
            crate::infra::telemetry::top_index_key(
                window_minutes,
                dimension_kind,
                request_count,
                dimension_id,
            )
            .map_err(|_| "The backup contains an invalid statistics index.")?,
            dimension_id.to_owned(),
        )?;
    }
    Ok(())
}
