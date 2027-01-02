//! Provider credential cost meters.

use super::super::*;
use super::support::*;
use crate::infra::storage::Field;
use crate::infra::telemetry::store::provider_usage_key;

#[tokio::test]
async fn provider_usage_meter_persists_cost_and_marks_missing_cost_as_partial() {
    let (database, path) = test_db().await;
    database
        .write(|transaction| {
            transaction.put(Table::ProviderApiKeys, "credential-cost", &Record::new())?;
            transaction.put(Table::ProviderApiKeys, "credential-partial", &Record::new())
        })
        .await
        .expect("seed provider credentials");
    let telemetry = Telemetry::new(database.clone());
    telemetry.record_provider_usage(
        "credential-cost".to_owned(),
        Some(125_000),
        Some(10),
        Some(4),
    );
    telemetry.record_provider_usage("credential-partial".to_owned(), None, Some(7), Some(3));
    telemetry.flush().await.expect("flush provider usage");

    let cost_snapshot = provider_usage_meter_snapshot(&database, "credential-cost")
        .await
        .expect("cost meter snapshot");
    assert_eq!(cost_snapshot["status"], "fresh");
    assert_eq!(cost_snapshot["windows"]["5h"]["cost_micro_usd"], 125_000);
    assert_eq!(cost_snapshot["windows"]["5h"]["input_tokens"], 10);
    assert_eq!(cost_snapshot["windows"]["5h"]["output_tokens"], 4);

    let partial_snapshot = provider_usage_meter_snapshot(&database, "credential-partial")
        .await
        .expect("partial meter snapshot");
    assert_eq!(partial_snapshot["status"], "partial");
    assert!(partial_snapshot["windows"]["5h"]["cost_micro_usd"].is_null());
    assert_eq!(partial_snapshot["windows"]["5h"]["missing_cost_events"], 1);

    drop(telemetry);
    drop(database);
    remove_test_database(&path);
}

#[tokio::test]
async fn provider_usage_meter_excludes_rows_outside_the_rolling_window() {
    let (database, path) = test_db().await;
    let current = unix_minute();
    persist_batch(
        &database,
        &[TelemetryMessage::ProviderUsage(ProviderUsageEvent {
            credential_id: "credential-old".to_owned(),
            minute: current.saturating_sub(5 * 60),
            cost_micro_usd: Some(90_000),
            input_tokens: Some(1),
            output_tokens: Some(1),
        })],
    )
    .await
    .expect("persist old provider usage row");
    let snapshot = provider_usage_meter_snapshot(&database, "credential-old")
        .await
        .expect("old meter snapshot");
    assert_eq!(snapshot["windows"]["5h"]["requests"], 0);
    assert!(snapshot["windows"]["5h"]["cost_micro_usd"].is_null());

    drop(database);
    remove_test_database(&path);
}

#[tokio::test]
async fn provider_usage_meter_does_not_reappear_after_credential_deletion() {
    let (database, path) = test_db().await;
    let credential_id = "credential-deleted".to_owned();
    database
        .write({
            let credential_id = credential_id.clone();
            move |transaction| {
                transaction.put(
                    Table::ProviderApiKeys,
                    &credential_id,
                    &Record::new().with("id", Field::Text(credential_id.clone())),
                )
            }
        })
        .await
        .expect("seed provider credential");

    let minute = unix_minute();
    let event = TelemetryMessage::ProviderUsage(ProviderUsageEvent {
        credential_id: credential_id.clone(),
        minute,
        cost_micro_usd: Some(10_000),
        input_tokens: Some(1),
        output_tokens: Some(1),
    });
    persist_batch(&database, &[event])
        .await
        .expect("persist live credential meter");
    let meter_key = provider_usage_key(&credential_id, minute).expect("meter key");
    assert!(
        database
            .read({
                let meter_key = meter_key.clone();
                move |transaction| transaction.get::<Record>(Table::ProviderUsageMeters, &meter_key)
            })
            .await
            .expect("read live meter")
            .is_some()
    );

    database
        .write({
            let credential_id = credential_id.clone();
            let meter_key = meter_key.clone();
            move |transaction| {
                transaction.delete(Table::ProviderUsageMeters, &meter_key)?;
                transaction.delete(Table::ProviderApiKeys, &credential_id)
            }
        })
        .await
        .expect("delete provider credential and meter");

    persist_batch(
        &database,
        &[TelemetryMessage::ProviderUsage(ProviderUsageEvent {
            credential_id: credential_id.clone(),
            minute,
            cost_micro_usd: Some(20_000),
            input_tokens: Some(2),
            output_tokens: Some(2),
        })],
    )
    .await
    .expect("persist late meter event");
    assert!(
        database
            .read(move |transaction| {
                transaction.get::<Record>(Table::ProviderUsageMeters, &meter_key)
            })
            .await
            .expect("read deleted meter")
            .is_none()
    );

    drop(database);
    remove_test_database(&path);
}

#[test]
fn provider_meter_credential_ids_cannot_escape_the_bounded_key_namespace() {
    assert!(valid_provider_credential_id("credential-123"));
    assert!(!valid_provider_credential_id(""));
    assert!(!valid_provider_credential_id("credential/other"));
    assert!(!valid_provider_credential_id("credential\nother"));
    assert!(!valid_provider_credential_id(&"x".repeat(257)));
}
