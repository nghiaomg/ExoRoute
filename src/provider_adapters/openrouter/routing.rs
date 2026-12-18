//! Bounded, validated OpenRouter `provider` routing for one saved model.
//!
//! OpenRouter accepts a `provider` object on Chat Completions, Responses and
//! Anthropic Messages. ExoRoute stores an admin-owned copy per provider model
//! and applies it after protocol encoding, so a client cannot steer routing by
//! sending that field itself. Only the fields we can validate are accepted.

use serde::{Deserialize, Serialize};
use serde_json::{Map, Value, json};

const MAX_SLUGS: usize = 16;
const MAX_SLUG_BYTES: usize = 128;
const MAX_STORED_BYTES: usize = 4096;

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub(crate) struct OpenRouterProviderRouting {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub(crate) only: Option<Vec<String>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub(crate) order: Option<Vec<String>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub(crate) ignore: Option<Vec<String>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub(crate) allow_fallbacks: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub(crate) require_parameters: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub(crate) zdr: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub(crate) data_collection: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub(crate) quantizations: Option<Vec<String>>,
}

impl OpenRouterProviderRouting {
    /// Parse and validate an admin input. Null and an empty object both clear
    /// the saved routing; an unknown field is rejected instead of ignored.
    pub(crate) fn parse_input(value: &Value) -> Result<Option<Self>, String> {
        if value.is_null() {
            return Ok(None);
        }
        let routing: Self = serde_json::from_value(value.clone()).map_err(|_| {
            "OpenRouter provider routing contains an unsupported field or type".to_owned()
        })?;
        routing.validate()?;
        Ok((!routing.is_empty()).then_some(routing))
    }

    /// Parse a stored record. Corrupt data must fail the request rather than
    /// silently bypassing the admin-chosen upstream endpoint.
    pub(crate) fn parse_stored(text: &str) -> Result<Self, String> {
        let routing: Self = serde_json::from_str(text)
            .map_err(|_| "saved OpenRouter provider routing is invalid".to_owned())?;
        routing.validate()?;
        Ok(routing)
    }

    pub(crate) fn to_stored_text(&self) -> Result<String, String> {
        let text = serde_json::to_string(self)
            .map_err(|_| "OpenRouter provider routing could not be serialized".to_owned())?;
        if text.len() > MAX_STORED_BYTES {
            return Err("OpenRouter provider routing is too large".to_owned());
        }
        Ok(text)
    }

    pub(crate) fn to_value(&self) -> Result<Value, String> {
        serde_json::to_value(self)
            .map_err(|_| "OpenRouter provider routing could not be serialized".to_owned())
    }

    /// Insert `provider` into an encoded upstream body. The caller owns the
    /// body; an unexpected shape is an error, never a panic.
    pub(crate) fn apply(&self, body: &mut Value) -> Result<(), String> {
        let object = body
            .as_object_mut()
            .ok_or_else(|| "OpenRouter request body is not an object".to_owned())?;
        let mut provider = Map::new();
        if let Some(only) = &self.only {
            provider.insert("only".to_owned(), json!(only));
        }
        if let Some(order) = &self.order {
            provider.insert("order".to_owned(), json!(order));
        }
        if let Some(ignore) = &self.ignore {
            provider.insert("ignore".to_owned(), json!(ignore));
        }
        if let Some(value) = self.allow_fallbacks {
            provider.insert("allow_fallbacks".to_owned(), json!(value));
        }
        if let Some(value) = self.require_parameters {
            provider.insert("require_parameters".to_owned(), json!(value));
        }
        if let Some(value) = self.zdr {
            provider.insert("zdr".to_owned(), json!(value));
        }
        if let Some(value) = &self.data_collection {
            provider.insert("data_collection".to_owned(), json!(value));
        }
        if let Some(quantizations) = &self.quantizations {
            provider.insert("quantizations".to_owned(), json!(quantizations));
        }
        object.insert("provider".to_owned(), Value::Object(provider));
        Ok(())
    }

    fn is_empty(&self) -> bool {
        self.only.is_none()
            && self.order.is_none()
            && self.ignore.is_none()
            && self.allow_fallbacks.is_none()
            && self.require_parameters.is_none()
            && self.zdr.is_none()
            && self.data_collection.is_none()
            && self.quantizations.is_none()
    }

    fn validate(&self) -> Result<(), String> {
        validate_slugs("only", self.only.as_deref())?;
        validate_slugs("order", self.order.as_deref())?;
        validate_slugs("ignore", self.ignore.as_deref())?;
        validate_slugs("quantizations", self.quantizations.as_deref())?;
        if self
            .data_collection
            .as_deref()
            .is_some_and(|value| value != "allow" && value != "deny")
        {
            return Err("data_collection must be allow or deny".to_owned());
        }
        Ok(())
    }
}

fn validate_slugs(field: &str, values: Option<&[String]>) -> Result<(), String> {
    let Some(values) = values else {
        return Ok(());
    };
    if values.len() > MAX_SLUGS {
        return Err(format!("{field} supports at most {MAX_SLUGS} values"));
    }
    for value in values {
        if value.is_empty()
            || value.len() > MAX_SLUG_BYTES
            || !value.bytes().all(|byte| {
                byte.is_ascii_alphanumeric() || matches!(byte, b'.' | b'_' | b':' | b'/' | b'-')
            })
        {
            return Err(format!("{field} contains an invalid provider slug"));
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_the_endpoint_only_example() {
        let input = json!({
            "only": ["darkbloom/int4"],
            "allow_fallbacks": false
        });
        let routing = OpenRouterProviderRouting::parse_input(&input)
            .expect("valid provider routing")
            .expect("non-empty routing");
        assert_eq!(
            routing
                .only
                .as_deref()
                .and_then(|values| values.first())
                .map(String::as_str),
            Some("darkbloom/int4")
        );
        assert_eq!(routing.allow_fallbacks, Some(false));

        let mut body = json!({"model": "qwen/qwen4-35b-a3b", "stream": true});
        routing.apply(&mut body).expect("apply routing");
        assert_eq!(body["provider"]["only"][0], json!("darkbloom/int4"));
        assert_eq!(body["provider"]["allow_fallbacks"], json!(false));
        assert_eq!(body["model"], json!("qwen/qwen4-35b-a3b"));
    }

    #[test]
    fn rejects_unknown_fields_and_unbounded_lists() {
        assert!(OpenRouterProviderRouting::parse_input(&json!({"unknown": true})).is_err());
        assert!(
            OpenRouterProviderRouting::parse_input(&json!({"only": vec!["x".to_owned(); 17]}))
                .is_err()
        );
        assert!(OpenRouterProviderRouting::parse_input(&json!({"only": ["bad slug"]})).is_err());
        assert!(
            OpenRouterProviderRouting::parse_input(&json!({"data_collection": "maybe"})).is_err()
        );
    }

    #[test]
    fn round_trips_stored_routing_and_clears_empty_input() {
        let input = json!({"order": ["anthropic", "openai"], "zdr": true});
        let routing = OpenRouterProviderRouting::parse_input(&input)
            .expect("valid routing")
            .expect("non-empty routing");
        let text = routing.to_stored_text().expect("serialize routing");
        assert_eq!(
            OpenRouterProviderRouting::parse_stored(&text).expect("stored routing"),
            routing
        );
        assert!(
            OpenRouterProviderRouting::parse_input(&json!({}))
                .expect("empty routing")
                .is_none()
        );
        assert!(
            OpenRouterProviderRouting::parse_input(&Value::Null)
                .expect("null routing")
                .is_none()
        );
        assert!(OpenRouterProviderRouting::parse_stored("{\"only\": 5}").is_err());
    }
}
