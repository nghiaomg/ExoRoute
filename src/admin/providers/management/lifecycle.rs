use crate::infra::storage::{Field, Record};

pub(crate) struct ProviderRecordData<'a> {
    pub(in crate::admin::providers) id: &'a str,
    pub(in crate::admin::providers) name: &'a str,
    pub(in crate::admin::providers) base_url: &'a str,
    pub(in crate::admin::providers) logo_url: Option<&'a str>,
    pub(in crate::admin::providers) model_prefix: &'a str,
    pub(in crate::admin::providers) adapter_id: &'a str,
    pub(in crate::admin::providers) enabled: bool,
    pub(in crate::admin::providers) auth_type: &'a str,
    pub(in crate::admin::providers) auth_header: Option<&'a str>,
    pub(in crate::admin::providers) custom_headers: Option<&'a [u8]>,
    pub(in crate::admin::providers) preferred_protocol: &'a str,
    pub(in crate::admin::providers) supported_protocols: &'a str,
    pub(in crate::admin::providers) thinking_mode: &'a str,
    pub(in crate::admin::providers) thinking_override: Option<&'a str>,
    pub(in crate::admin::providers) key_strategy: &'a str,
    pub(in crate::admin::providers) created_at: &'a str,
    pub(in crate::admin::providers) updated_at: &'a str,
    pub(in crate::admin::providers) api_key_count: i64,
    pub(in crate::admin::providers) invalid_api_key_count: i64,
    pub(in crate::admin::providers) model_count: i64,
    pub(in crate::admin::providers) local_rpm_target: Option<u32>,
    pub(in crate::admin::providers) proxy_id: Option<&'a str>,
}

pub(crate) fn provider_record(data: ProviderRecordData<'_>) -> Record {
    let ProviderRecordData {
        id,
        name,
        base_url,
        logo_url,
        model_prefix,
        adapter_id,
        enabled,
        auth_type,
        auth_header,
        custom_headers,
        preferred_protocol,
        supported_protocols,
        thinking_mode,
        thinking_override,
        key_strategy,
        created_at,
        updated_at,
        api_key_count,
        invalid_api_key_count,
        model_count,
        local_rpm_target,
        proxy_id,
    } = data;
    Record::new()
        .with("id", Field::Text(id.to_owned()))
        .with("name", Field::Text(name.to_owned()))
        .with("base_url", Field::Text(base_url.to_owned()))
        .with(
            "logo_url",
            logo_url
                .map(|value| Field::Text(value.to_owned()))
                .unwrap_or(Field::Null),
        )
        .with("model_prefix", Field::Text(model_prefix.to_owned()))
        .with("adapter_id", Field::Text(adapter_id.to_owned()))
        .with("enabled", Field::Bool(enabled))
        .with("auth_type", Field::Text(auth_type.to_owned()))
        .with(
            "auth_header",
            auth_header
                .map(|value| Field::Text(value.to_owned()))
                .unwrap_or(Field::Null),
        )
        .with(
            "custom_headers",
            custom_headers
                .map(|value| Field::Bytes(value.to_vec()))
                .unwrap_or(Field::Null),
        )
        .with(
            "preferred_protocol",
            Field::Text(preferred_protocol.to_owned()),
        )
        .with(
            "supported_protocols",
            Field::Text(supported_protocols.to_owned()),
        )
        .with("thinking_mode", Field::Text(thinking_mode.to_owned()))
        .with(
            "thinking_override",
            thinking_override
                .map(|value| Field::Text(value.to_owned()))
                .unwrap_or(Field::Null),
        )
        .with("key_strategy", Field::Text(key_strategy.to_owned()))
        .with("created_at", Field::Text(created_at.to_owned()))
        .with("updated_at", Field::Text(updated_at.to_owned()))
        .with("api_key_count", Field::I64(api_key_count))
        .with("invalid_api_key_count", Field::I64(invalid_api_key_count))
        .with("model_count", Field::I64(model_count))
        .with(
            "local_rpm_target",
            local_rpm_target
                .map(|value| Field::I64(i64::from(value)))
                .unwrap_or(Field::Null),
        )
        .with(
            "proxy_id",
            proxy_id
                .map(|value| Field::Text(value.to_owned()))
                .unwrap_or(Field::Null),
        )
}
