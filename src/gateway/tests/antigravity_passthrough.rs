//! Antigravity publishes new Gemini/Claude ids continuously. A brand-new id
//! must route through the stored provider even before discovery saves it.

use crate::{
    gateway::request_preparation::{ProviderModelAliasResolution, resolve_provider_model_alias},
    provider_adapters::ANTIGRAVITY_ADAPTER_ID,
    support::test_support::{ProviderSeed, TestDatabase, seed_provider},
};

#[tokio::test]
async fn unknown_antigravity_model_routes_without_a_saved_model() {
    let database = TestDatabase::open().await;
    seed_provider(
        &database.db,
        ProviderSeed {
            id: "antigravity",
            name: "Antigravity",
            base_url: "https://daily-cloudcode-pa.googleapis.com",
            adapter_id: ANTIGRAVITY_ADAPTER_ID,
            auth_type: "antigravity_oauth",
            model_prefix: "ag",
            preferred_protocol: "google_generate_content",
            supported_protocols: &["google_generate_content"],
        },
    )
    .await
    .expect("seed antigravity provider");

    match resolve_provider_model_alias(&database.db, "ag/gemini-4.0-flash")
        .await
        .expect("resolve alias")
    {
        ProviderModelAliasResolution::Found(target) => {
            assert_eq!(target.provider_id, "antigravity");
            assert_eq!(target.model, "gemini-4.0-flash");
            assert!(target.protocol.is_none());
            assert!(target.model_protocol.is_none());
            assert!(target.enabled);
        }
        ProviderModelAliasResolution::NotFound => {
            panic!("new Antigravity model should pass through")
        }
    }
}
