use crate::protocol::{
    CanonicalRequest, ContentBlock, DocumentSource, Message, Protocol, Role, Tool, Usage,
};
use serde_json::{Value, json};

pub(crate) fn parse_content(value: Option<&Value>) -> Result<Vec<ContentBlock>, String> {
    let Some(value) = value else {
        return Ok(Vec::new());
    };
    match value {
        Value::String(text) => Ok(vec![ContentBlock::Text { text: text.clone() }]),
        Value::Array(parts) => parts.iter().map(parse_content_part).collect(),
        Value::Object(object) => {
            if object.contains_key("type") {
                Ok(vec![parse_content_part(value)?])
            } else if let Some(text) = object.get("text").and_then(Value::as_str) {
                Ok(vec![ContentBlock::Text {
                    text: text.to_owned(),
                }])
            } else {
                Ok(Vec::new())
            }
        }
        _ => Ok(Vec::new()),
    }
}

/// Copies every field of `part` except the listed keys; used to preserve
/// provider-specific extras on thinking blocks.
fn extra_fields(part: &Value, excluded: &[&str]) -> std::collections::BTreeMap<String, Value> {
    part.as_object()
        .into_iter()
        .flat_map(|object| object.iter())
        .filter(|(key, _)| !excluded.contains(&key.as_str()))
        .map(|(key, value)| (key.clone(), value.clone()))
        .collect()
}

fn parse_thinking_part(part: &Value) -> Result<ContentBlock, String> {
    let thinking = part
        .get("thinking")
        .and_then(Value::as_str)
        .ok_or("thinking block is missing its thinking text")?
        .to_owned();
    let signature = match part.get("signature") {
        None | Some(Value::Null) => None,
        Some(Value::String(signature)) => Some(signature.clone()),
        Some(_) => return Err("thinking block signature must be a string".to_owned()),
    };
    Ok(ContentBlock::Thinking {
        thinking,
        signature,
        extra: extra_fields(part, &["type", "thinking", "signature"]),
    })
}

fn parse_redacted_thinking_part(part: &Value) -> Result<ContentBlock, String> {
    let data = part
        .get("data")
        .and_then(Value::as_str)
        .ok_or("redacted thinking block is missing its data")?
        .to_owned();
    Ok(ContentBlock::RedactedThinking {
        data,
        extra: extra_fields(part, &["type", "data"]),
    })
}

fn reject_image_file_id(image: &Value) -> Result<(), String> {
    if image.get("file_id").is_some() {
        return Err(
            "provider-scoped image file_id references are unsupported; use a URL or data URI"
                .to_owned(),
        );
    }
    Ok(())
}

fn parse_image_url_part(part: &Value) -> Result<ContentBlock, String> {
    let image = part
        .get("image_url")
        .ok_or("image_url block is missing image_url")?;
    if part.get("file_id").is_some() {
        return Err(
            "provider-scoped image file_id references are unsupported; use a URL or data URI"
                .to_owned(),
        );
    }
    reject_image_file_id(image)?;
    let url = image
        .get("url")
        .or_else(|| image.as_str().map(|_| image))
        .and_then(Value::as_str)
        .ok_or("image_url must contain a URL or data URI")?;
    Ok(ContentBlock::Image {
        url: validate_image_url(url)?,
        detail: image
            .get("detail")
            .or_else(|| part.get("detail"))
            .and_then(Value::as_str)
            .map(str::to_owned),
    })
}

fn parse_input_image_part(part: &Value) -> Result<ContentBlock, String> {
    if part.get("file_id").is_some() {
        return Err(
            "provider-scoped image file_id references are unsupported; use a URL or data URI"
                .to_owned(),
        );
    }
    let image = part
        .get("image_url")
        .ok_or("input_image is missing image_url")?;
    reject_image_file_id(image)?;
    let url = image
        .as_str()
        .or_else(|| image.get("url").and_then(Value::as_str))
        .ok_or("input_image image_url must be a URL or data URI")?;
    Ok(ContentBlock::Image {
        url: validate_image_url(url)?,
        detail: part
            .get("detail")
            .and_then(Value::as_str)
            .map(str::to_owned),
    })
}

fn parse_anthropic_image_part(part: &Value) -> Result<ContentBlock, String> {
    let source = part.get("source").ok_or("image block is missing source")?;
    match source.get("type").and_then(Value::as_str).unwrap_or("") {
        "url" => Ok(ContentBlock::Image {
            url: validate_image_url(source.get("url").and_then(Value::as_str).ok_or("image URL source is missing url")?)?,
            detail: None,
        }),
        "base64" => {
            let media_type = source.get("media_type").and_then(Value::as_str).ok_or("base64 image source is missing media_type")?;
            let data = source.get("data").and_then(Value::as_str).ok_or("base64 image source is missing data")?;
            Ok(ContentBlock::Image { url: validate_image_url(&format!("data:{media_type};base64,{data}"))?, detail: None })
        }
        "file" => Err("Anthropic provider-scoped image source.type=file is unsupported; use a URL or base64 source".to_owned()),
        other => Err(format!("unsupported image source type: {other}")),
    }
}

fn parse_tool_call_part(part: &Value) -> Result<ContentBlock, String> {
    let args = part
        .get("input")
        .or_else(|| part.get("arguments"))
        .cloned()
        .unwrap_or_else(|| json!({}));
    let arguments = match args {
        Value::String(value) => serde_json::from_str(&value).unwrap_or(Value::String(value)),
        other => other,
    };
    let name = part
        .get("name")
        .and_then(Value::as_str)
        .unwrap_or("")
        .to_owned();
    super::tools::validate_openai_function_name(&name, "tool call")?;
    Ok(ContentBlock::ToolCall {
        id: part
            .get("id")
            .or_else(|| part.get("call_id"))
            .and_then(Value::as_str)
            .unwrap_or("call")
            .to_owned(),
        name,
        arguments,
    })
}

fn parse_tool_result_part(part: &Value) -> Result<ContentBlock, String> {
    Ok(ContentBlock::ToolResult {
        tool_call_id: part
            .get("tool_use_id")
            .or_else(|| part.get("call_id"))
            .and_then(Value::as_str)
            .unwrap_or("")
            .to_owned(),
        content: parse_content(part.get("content").or_else(|| part.get("output")))?,
    })
}

pub(crate) fn parse_content_part(part: &Value) -> Result<ContentBlock, String> {
    let kind = part.get("type").and_then(Value::as_str).unwrap_or("");
    match kind {
        "text" | "input_text" | "output_text" => Ok(ContentBlock::Text {
            text: part
                .get("text")
                .and_then(Value::as_str)
                .unwrap_or_default()
                .to_owned(),
        }),
        "thinking" => parse_thinking_part(part),
        "redacted_thinking" => parse_redacted_thinking_part(part),
        "image_url" => parse_image_url_part(part),
        "input_image" => parse_input_image_part(part),
        "image" => parse_anthropic_image_part(part),
        "input_file" => parse_responses_file(part),
        "document" => parse_anthropic_document(part),
        "tool_use" | "function_call" => parse_tool_call_part(part),
        "tool_result" | "function_call_output" => parse_tool_result_part(part),
        _ => Err(format!("unsupported content block type: {kind}")),
    }
}

pub(crate) fn parse_responses_file(part: &Value) -> Result<ContentBlock, String> {
    if part.get("file_id").is_some() {
        return Err("provider-scoped document file_id references are unsupported; use file_url or file_data".to_owned());
    }
    let filename = part
        .get("filename")
        .and_then(Value::as_str)
        .map(str::to_owned);
    if part.get("file_url").is_some() && part.get("file_data").is_some() {
        return Err("input_file must provide exactly one of file_url or file_data".to_owned());
    }
    if let Some(url) = part.get("file_url").and_then(Value::as_str) {
        if url.trim().is_empty() {
            return Err("input_file file_url cannot be empty".to_owned());
        }
        return Ok(ContentBlock::Document {
            source: DocumentSource::Url {
                url: url.to_owned(),
            },
            filename,
        });
    }
    if let Some(data) = part.get("file_data").and_then(Value::as_str) {
        if data.is_empty() {
            return Err("input_file file_data cannot be empty".to_owned());
        }
        let (media_type, encoded_data) = if data.starts_with("data:") {
            let (media_type, encoded) =
                parse_data_uri(data).ok_or("input_file file_data must be a base64 data URI")?;
            (media_type, encoded.to_owned())
        } else {
            let media_type = filename
                .as_deref()
                .and_then(|name| mime_guess::from_path(name).first())
                .map(|mime| mime.to_string())
                .unwrap_or_else(|| "application/pdf".to_owned());
            (media_type, data.to_owned())
        };
        let decoded = decode_base64(&encoded_data)
            .map_err(|_| "input_file file_data is not valid base64".to_owned())?;
        if media_type.starts_with("text/")
            && let Ok(text) = String::from_utf8(decoded)
        {
            return Ok(ContentBlock::Document {
                source: DocumentSource::Text { text },
                filename,
            });
        }
        return Ok(ContentBlock::Document {
            source: DocumentSource::Base64 {
                media_type,
                data: encoded_data,
            },
            filename,
        });
    }
    Err("input_file requires file_url or file_data; file_id references are unsupported".to_owned())
}

pub(crate) fn parse_anthropic_document(part: &Value) -> Result<ContentBlock, String> {
    let source = part
        .get("source")
        .ok_or("document block is missing source")?;
    let filename = part.get("title").and_then(Value::as_str).map(str::to_owned);
    match source.get("type").and_then(Value::as_str).unwrap_or("") {
        "url" => {
            let url = source.get("url").and_then(Value::as_str).filter(|url| !url.trim().is_empty())
                .ok_or("document URL source is missing url")?;
            Ok(ContentBlock::Document { source: DocumentSource::Url { url: url.to_owned() }, filename })
        }
        "base64" => {
            let media_type = source.get("media_type").and_then(Value::as_str)
                .ok_or("base64 document source is missing media_type")?;
            let data = source.get("data").and_then(Value::as_str)
                .ok_or("base64 document source is missing data")?;
            if data.is_empty() || decode_base64(data).is_err() {
                return Err("base64 document source contains invalid base64 data".to_owned());
            }
            Ok(ContentBlock::Document { source: DocumentSource::Base64 { media_type: media_type.to_owned(), data: data.to_owned() }, filename })
        }
        "text" => {
            let media_type = source.get("media_type").and_then(Value::as_str)
                .ok_or("text document source is missing media_type")?;
            if media_type != "text/plain" {
                return Err("inline text document source must use media_type text/plain".to_owned());
            }
            let text = source.get("data").and_then(Value::as_str)
                .ok_or("text document source is missing data")?;
            Ok(ContentBlock::Document { source: DocumentSource::Text { text: text.to_owned() }, filename })
        }
        "file" => Err("Anthropic provider-scoped document source.type=file references are unsupported; use URL, base64, or text".to_owned()),
        other => Err(format!("unsupported document source type: {other}")),
    }
}

pub(crate) fn parse_data_uri(value: &str) -> Option<(String, &str)> {
    let (header, data) = value.strip_prefix("data:")?.split_once(',')?;
    let media_type = header.strip_suffix(";base64")?;
    if media_type.is_empty() {
        return None;
    }
    Some((media_type.to_owned(), data))
}

pub(crate) fn validate_image_url(value: &str) -> Result<String, String> {
    if value.trim().is_empty() {
        return Err("image URL cannot be empty".to_owned());
    }
    if value.starts_with("data:") {
        let (_, data) = parse_data_uri(value).ok_or("image data URI must use base64 encoding")?;
        if data.is_empty() || decode_base64(data).is_err() {
            return Err("image data URI contains invalid base64 data".to_owned());
        }
    }
    Ok(value.to_owned())
}

pub(crate) fn decode_base64(value: &str) -> Result<Vec<u8>, base64::DecodeError> {
    use base64::Engine;
    base64::engine::general_purpose::STANDARD
        .decode(value)
        .or_else(|_| base64::engine::general_purpose::STANDARD_NO_PAD.decode(value))
}

pub(crate) fn parse_role(value: &str) -> Result<Role, String> {
    match value {
        "system" => Ok(Role::System),
        "developer" => Ok(Role::Developer),
        "user" => Ok(Role::User),
        "assistant" => Ok(Role::Assistant),
        "tool" => Ok(Role::Tool),
        _ => Err(format!("unsupported message role: {value}")),
    }
}
pub(crate) fn string_field(value: &Value, key: &str) -> Result<String, String> {
    let result = value
        .get(key)
        .and_then(Value::as_str)
        .filter(|s| !s.trim().is_empty())
        .map(str::to_owned)
        .ok_or_else(|| format!("{key} is required"))?;
    if result.len() > 256 {
        return Err(format!("{key} exceeds the 256-byte limit"));
    }
    Ok(result)
}

pub(crate) fn optional_f32(
    value: Option<&Value>,
    name: &str,
    minimum: f32,
    maximum: f32,
) -> Result<Option<f32>, String> {
    let Some(value) = value.filter(|value| !value.is_null()) else {
        return Ok(None);
    };
    let number = value
        .as_f64()
        .ok_or_else(|| format!("{name} must be a number"))? as f32;
    if !number.is_finite() || number < minimum || number > maximum {
        return Err(format!("{name} must be between {minimum} and {maximum}"));
    }
    Ok(Some(number))
}

pub(crate) fn optional_u32(value: Option<&Value>, name: &str) -> Result<Option<u32>, String> {
    let Some(value) = value.filter(|value| !value.is_null()) else {
        return Ok(None);
    };
    let number = value
        .as_u64()
        .ok_or_else(|| format!("{name} must be a non-negative integer"))?;
    u32::try_from(number)
        .map(Some)
        .map_err(|_| format!("{name} exceeds the supported maximum"))
}

pub(crate) fn optional_bool(value: Option<&Value>, name: &str) -> Result<Option<bool>, String> {
    let Some(value) = value.filter(|value| !value.is_null()) else {
        return Ok(None);
    };
    value
        .as_bool()
        .map(Some)
        .ok_or_else(|| format!("{name} must be a boolean"))
}
