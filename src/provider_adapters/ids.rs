//! Stable identifiers for built-in provider presets and adapters.
//!
//! These values are part of the public configuration surface: stored provider
//! records, preset catalog entries, and dashboard requests use them verbatim.
//! Keep them in one place so an id is never defined twice with a drifted value.

#[allow(dead_code)]
pub const GENERIC_ADAPTER_ID: &str = "generic";
#[allow(dead_code)]
pub const DEVIN_CLI_ADAPTER_ID: &str = "devin_cli";
#[allow(dead_code)]
pub const DEVIN_DESKTOP_ADAPTER_ID: &str = "devin_desktop";
#[allow(dead_code)]
pub const CODEX_ADAPTER_ID: &str = "openai_codex";
#[allow(dead_code)]
pub const KILO_GATEWAY_ADAPTER_ID: &str = "kilo_gateway";
#[allow(dead_code)]
pub const KILOCODE_ADAPTER_ID: &str = "kilocode";
#[allow(dead_code)]
pub const COMMAND_CODE_ADAPTER_ID: &str = "command_code";
#[allow(dead_code)]
pub const OPENCODE_GO_ADAPTER_ID: &str = "opencode_go";
#[allow(dead_code)]
pub const OPENCODE_ZEN_ADAPTER_ID: &str = "opencode_zen";
#[allow(dead_code)]
pub const OPENROUTER_ADAPTER_ID: &str = "openrouter";
#[allow(dead_code)]
pub const CLINE_ADAPTER_ID: &str = "cline";
#[allow(dead_code)]
pub const CLINEPASS_ADAPTER_ID: &str = "clinepass";
#[allow(dead_code)]
pub const NVIDIA_NIM_ADAPTER_ID: &str = "nvidia_nim";
#[allow(dead_code)]
pub const ANTIGRAVITY_ADAPTER_ID: &str = "antigravity";
#[allow(dead_code)]
pub const FREEBUFF_ADAPTER_ID: &str = "freebuff";
#[allow(dead_code)]
pub const MUSE_ADAPTER_ID: &str = "muse";
#[allow(dead_code)]
pub const QODER_ADAPTER_ID: &str = "qoder";
#[allow(dead_code)]
pub const QODER_CN_ADAPTER_ID: &str = "qoder-cn";
#[allow(dead_code)]
pub const KIRO_ADAPTER_ID: &str = "kiro";
#[allow(dead_code)]
pub const OPENAI_ADAPTER_ID: &str = "openai";
#[allow(dead_code)]
pub const ANTHROPIC_ADAPTER_ID: &str = "anthropic";
#[allow(dead_code)]
pub const GEMINI_ADAPTER_ID: &str = "gemini";
#[allow(dead_code)]
pub const DEEPSEEK_ADAPTER_ID: &str = "deepseek";
#[allow(dead_code)]
pub const XAI_ADAPTER_ID: &str = "xai";
#[allow(dead_code)]
pub const MISTRAL_ADAPTER_ID: &str = "mistral";
#[allow(dead_code)]
pub const PERPLEXITY_ADAPTER_ID: &str = "perplexity";
#[allow(dead_code)]
pub const GROQ_ADAPTER_ID: &str = "groq";
#[allow(dead_code)]
pub const CEREBRAS_ADAPTER_ID: &str = "cerebras";
#[allow(dead_code)]
pub const DASHSCOPE_ADAPTER_ID: &str = "dashscope";
#[allow(dead_code)]
pub const TOGETHER_ADAPTER_ID: &str = "together";
#[allow(dead_code)]
pub const FIREWORKS_ADAPTER_ID: &str = "fireworks";

// Compatibility adapters and cloud transports also have stable ids; keeping
// them here means the registry is the only place that enumerates providers.
#[allow(dead_code)]
pub const MOONSHOT_ADAPTER_ID: &str = "moonshot";
#[allow(dead_code)]
pub const ZHIPU_ADAPTER_ID: &str = "zhipu";
#[allow(dead_code)]
pub const MINIMAX_ADAPTER_ID: &str = "minimax";
#[allow(dead_code)]
pub const SAMBANOVA_ADAPTER_ID: &str = "sambanova";
#[allow(dead_code)]
pub const HYPERBOLIC_ADAPTER_ID: &str = "hyperbolic";
#[allow(dead_code)]
pub const DEEPINFRA_ADAPTER_ID: &str = "deepinfra";
#[allow(dead_code)]
pub const NOVITA_ADAPTER_ID: &str = "novita";
#[allow(dead_code)]
pub const GITHUB_MODELS_ADAPTER_ID: &str = "github_models";
#[allow(dead_code)]
pub const OLLAMA_ADAPTER_ID: &str = "ollama";
#[allow(dead_code)]
pub const LM_STUDIO_ADAPTER_ID: &str = "lm_studio";
#[allow(dead_code)]
pub const VLLM_ADAPTER_ID: &str = "vllm";
#[allow(dead_code)]
pub const AZURE_ADAPTER_ID: &str = "azure_openai";
#[allow(dead_code)]
pub const VERTEX_ADAPTER_ID: &str = "vertex_ai";
