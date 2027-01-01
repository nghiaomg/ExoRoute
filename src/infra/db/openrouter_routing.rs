//! OpenRouter provider preferences saved per provider model.
//!
//! The saved values become the `provider` object OpenRouter reads from a chat
//! request: `only` limits routing to the listed upstream providers, and
//! `allow_fallbacks` decides whether OpenRouter may route to other providers.

use super::fields::provider_model_fields as pmf;
use crate::infra::storage::{Field, Record, StorageError};
use serde_json::{Value, json};

pub(crate) const MAX_ONLY_PROVIDERS: usize = 32;
pub(crate) const MAX_ONLY_PROVIDER_BYTES: usize = 128;

#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub(crate) struct OpenRouterRouting {
    pub(crate) only: Vec<String>,
    pub(crate) allow_fallbacks: Option<bool>,
}

impl OpenRouterRouting {
    pub(crate) fn is_empty(&self) -> bool {
        self.only.is_empty() && self.allow_fallbacks.is_none()
    }

    /// Trims, validates and de-duplicates operator-supplied upstream provider slugs.
    pub(crate) fn normalize_only(values: &[String]) -> Result<Vec<String>, String> {
        if values.len() > MAX_ONLY_PROVIDERS {
            return Err(format!(
                "only accepts at most {MAX_ONLY_PROVIDERS} upstream providers"
            ));
        }
        let mut normalized: Vec<String> = Vec::with_capacity(values.len());
        for value in values {
            let slug = value.trim();
            if slug.is_empty() {
                return Err("upstream provider slugs must not be empty".to_owned());
            }
            if slug.len() > MAX_ONLY_PROVIDER_BYTES {
                return Err(format!(
                    "upstream provider slugs must be at most {MAX_ONLY_PROVIDER_BYTES} bytes"
                ));
            }
            if !slug.bytes().all(|byte| {
                byte.is_ascii_alphanumeric() || matches!(byte, b'/' | b'-' | b'_' | b'.')
            }) {
                return Err(
                    "upstream provider slugs may contain only letters, digits, '/', '-', '_' and '.'"
                        .to_owned(),
                );
            }
            if !normalized.iter().any(|existing| existing == slug) {
                normalized.push(slug.to_owned());
            }
        }
        Ok(normalized)
    }

    /// Reads the saved preferences; `None` when the model has no OpenRouter override.
    pub(crate) fn from_record(record: &Record) -> Result<Option<Self>, StorageError> {
        const INVALID_ONLY: &str = "saved OpenRouter provider list is invalid";
        let only = match record.field(pmf::OPENROUTER_ONLY) {
            Some(Field::Text(text)) => serde_json::from_str::<Vec<String>>(text)
                .map_err(|_| StorageError::Invalid(INVALID_ONLY.to_owned()))?,
            Some(Field::Null) | None => Vec::new(),
            _ => return Err(StorageError::Invalid(INVALID_ONLY.to_owned())),
        };
        let allow_fallbacks = match record.field(pmf::OPENROUTER_ALLOW_FALLBACKS) {
            Some(Field::Bool(value)) => Some(*value),
            Some(Field::Null) | None => None,
            _ => {
                return Err(StorageError::Invalid(
                    "saved OpenRouter fallback flag is invalid".to_owned(),
                ));
            }
        };
        let routing = Self {
            only,
            allow_fallbacks,
        };
        Ok((!routing.is_empty()).then_some(routing))
    }

    /// Stores the preferences on a provider model record. Empty values are stored as null.
    pub(crate) fn write_to_record(&self, record: &mut Record) -> Result<(), StorageError> {
        let only =
            if self.only.is_empty() {
                Field::Null
            } else {
                Field::Text(serde_json::to_string(&self.only).map_err(|_| {
                    StorageError::Invalid("could not encode provider list".to_owned())
                })?)
            };
        record.insert(pmf::OPENROUTER_ONLY, only);
        record.insert(
            pmf::OPENROUTER_ALLOW_FALLBACKS,
            self.allow_fallbacks.map_or(Field::Null, Field::Bool),
        );
        Ok(())
    }

    /// Sets the saved keys on an upstream request body's `provider` object.
    /// Keys the operator did not configure are left as the client sent them.
    pub(crate) fn apply_to_body(&self, body: &mut Value) {
        let Some(object) = body.as_object_mut() else {
            return;
        };
        let provider = object.entry("provider").or_insert_with(|| json!({}));
        if !provider.is_object() {
            *provider = json!({});
        }
        let Some(provider) = provider.as_object_mut() else {
            return;
        };
        if !self.only.is_empty() {
            provider.insert("only".to_owned(), json!(self.only));
        }
        if let Some(allow_fallbacks) = self.allow_fallbacks {
            provider.insert("allow_fallbacks".to_owned(), json!(allow_fallbacks));
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn normalize_trims_dedupes_and_rejects_bad_slugs() {
        let normalized = OpenRouterRouting::normalize_only(&[
            " deepinfra/fp4 ".to_owned(),
            "deepinfra/fp4".to_owned(),
            "together".to_owned(),
        ])
        .expect("valid slugs");
        assert_eq!(normalized, vec!["deepinfra/fp4", "together"]);
        assert!(OpenRouterRouting::normalize_only(&["  ".to_owned()]).is_err());
        assert!(OpenRouterRouting::normalize_only(&["bad slug".to_owned()]).is_err());
        assert!(OpenRouterRouting::normalize_only(&["a".repeat(129)]).is_err());
        let too_many: Vec<String> = (0..=MAX_ONLY_PROVIDERS).map(|i| format!("p{i}")).collect();
        assert!(OpenRouterRouting::normalize_only(&too_many).is_err());
    }

    #[test]
    fn apply_sets_only_and_fallbacks_and_keeps_other_provider_keys() {
        let routing = OpenRouterRouting {
            only: vec!["deepinfra/fp4".to_owned()],
            allow_fallbacks: Some(false),
        };
        let mut body = json!({"model": "m", "provider": {"sort": "price"}});
        routing.apply_to_body(&mut body);
        assert_eq!(
            body["provider"],
            json!({"sort": "price", "only": ["deepinfra/fp4"], "allow_fallbacks": false})
        );
    }

    #[test]
    fn apply_replaces_a_non_object_provider_value() {
        let routing = OpenRouterRouting {
            only: Vec::new(),
            allow_fallbacks: Some(true),
        };
        let mut body = json!({"provider": "bogus"});
        routing.apply_to_body(&mut body);
        assert_eq!(body["provider"], json!({"allow_fallbacks": true}));
    }

    #[test]
    fn record_round_trip_and_empty_means_no_override() {
        let mut record = Record::default();
        let routing = OpenRouterRouting {
            only: vec!["deepinfra/fp4".to_owned()],
            allow_fallbacks: None,
        };
        routing.write_to_record(&mut record).expect("encode");
        assert_eq!(
            OpenRouterRouting::from_record(&record).expect("decode"),
            Some(routing)
        );

        let mut cleared = Record::default();
        OpenRouterRouting::default()
            .write_to_record(&mut cleared)
            .expect("encode");
        assert_eq!(
            OpenRouterRouting::from_record(&cleared).expect("decode"),
            None
        );
    }
}
