use crate::protocol::UpstreamProtocol;
use serde_json::Value;

pub(super) fn discovered_model_protocol(
    adapter_id: &str,
    entry: &Value,
) -> Option<UpstreamProtocol> {
    let api = entry.get("api")?.as_object()?;
    let protocol = entry
        .get("recommended_api")
        .and_then(Value::as_str)
        .filter(|name| api.contains_key(*name))
        .and_then(protocol_for_api)
        .or_else(|| api.keys().filter_map(|name| protocol_for_api(name)).next())?;
    crate::provider_adapters::supports_upstream_protocol(adapter_id, protocol).then_some(protocol)
}

fn protocol_for_api(name: &str) -> Option<UpstreamProtocol> {
    match name {
        "chat-completions" => Some(UpstreamProtocol::ChatCompletions),
        "responses" => Some(UpstreamProtocol::Responses),
        "messages" => Some(UpstreamProtocol::Messages),
        "generate-content" => Some(UpstreamProtocol::GoogleGenerateContent),
        _ => None,
    }
}
