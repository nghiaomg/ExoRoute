#[cfg(test)]
mod api_key_model_metrics_tests {
    use crate::infra::telemetry::api_key_model_metrics;
    use crate::{state::RequestLogRecord, support::test_support::TestDatabase};

    #[allow(clippy::too_many_arguments)]
    fn model_log(
        id: &str,
        key: &str,
        model: &str,
        provider: Option<&str>,
        input: i64,
        output: i64,
        read: i64,
        cache_total: i64,
    ) -> RequestLogRecord {
        RequestLogRecord {
            id: id.to_owned(),
            request_id: id.to_owned(),
            route_alias: "combo".to_owned(),
            route_id: None,
            provider_id: provider.map(str::to_owned),
            provider_credential_id: None,
            api_key_id: Some(key.to_owned()),
            model: model.to_owned(),
            client_protocol: "chat_completions".to_owned(),
            upstream_protocol: Some("chat_completions".to_owned()),
            proxy_id: None,
            status: 200,
            duration_ms: 5,
            input_tokens: Some(input),
            output_tokens: Some(output),
            cached_tokens: Some(read),
            cache_input_tokens: Some(cache_total),
            reasoning_effort: None,
            cost_micro_usd: Some(0),
            error: None,
            first_output_ms: None,
            records_attempt: true,
        }
    }

    #[tokio::test]
    async fn per_model_breakdown_separates_keys_providers_and_cache_tokens() {
        let fixture = TestDatabase::open().await;
        let telemetry = crate::infra::telemetry::Telemetry::new(fixture.db.clone());
        for row in [
            model_log("a1", "key-a", "iceman", Some("opencode-go"), 10, 4, 40, 52),
            model_log("a2", "key-a", "iceman", Some("opencode-go"), 10, 5, 60, 72),
            model_log("a3", "key-a", "same-model", None, 7, 3, 2, 9),
            model_log(
                "b1",
                "key-b",
                "iceman",
                Some("other-provider"),
                999,
                999,
                999,
                999,
            ),
        ] {
            telemetry.enqueue_request_log(row);
        }
        telemetry.flush().await.expect("persist model logs");

        let rows = api_key_model_metrics(&fixture.db, "key-a", 30 * 24 * 60)
            .await
            .expect("model metrics");
        let opencode = rows
            .iter()
            .find(|row| row.model == "iceman" && row.provider.as_deref() == Some("opencode-go"))
            .expect("OpenCode row");
        assert_eq!(opencode.requests, 2);
        assert_eq!(opencode.input_tokens, 20);
        assert_eq!(opencode.output_tokens, 9);
        assert_eq!(opencode.cache_read_tokens, 100);
        assert_eq!(opencode.cache_write_tokens, 4);

        let unassigned = rows
            .iter()
            .find(|row| row.model == "same-model" && row.provider.is_none())
            .expect("unassigned provider row");
        assert_eq!(unassigned.requests, 1);
        assert_eq!(unassigned.cache_read_tokens, 2);
        assert_eq!(unassigned.cache_write_tokens, 0);
        assert!(rows.iter().all(|row| row.input_tokens < 1000));
    }
}

#[cfg(test)]
mod api_key_history_metrics_tests {
    use crate::infra::telemetry::api_key_history_metrics;
    use crate::{state::RequestLogRecord, support::test_support::TestDatabase};

    fn log(id: &str, key_id: &str, status: i64, cost: Option<i64>) -> RequestLogRecord {
        RequestLogRecord {
            id: id.to_owned(),
            request_id: format!("request-{id}"),
            route_alias: "shared".to_owned(),
            route_id: None,
            provider_id: Some("provider".to_owned()),
            provider_credential_id: None,
            api_key_id: Some(key_id.to_owned()),
            model: "model-a".to_owned(),
            client_protocol: "chat_completions".to_owned(),
            upstream_protocol: Some("chat_completions".to_owned()),
            proxy_id: None,
            status,
            duration_ms: 25,
            input_tokens: Some(10),
            output_tokens: Some(5),
            cached_tokens: Some(2),
            cache_input_tokens: Some(10),
            reasoning_effort: None,
            cost_micro_usd: cost,
            error: None,
            first_output_ms: None,
            records_attempt: true,
        }
    }

    #[tokio::test]
    async fn one_page_aggregation_is_accurate_and_does_not_leak_across_keys() {
        let fixture = TestDatabase::open().await;
        let telemetry = crate::infra::telemetry::Telemetry::new(fixture.db.clone());
        for (id, key_id, status, cost) in [
            ("a-1", "key-a", 200, Some(100)),
            ("a-2", "key-a", 503, Some(200)),
            ("b-1", "key-b", 201, Some(900)),
        ] {
            telemetry.enqueue_request_log(log(id, key_id, status, cost));
        }
        telemetry.flush().await.expect("persist request logs");
        let ids = vec![
            "key-a".to_owned(),
            "key-b".to_owned(),
            "key-empty".to_owned(),
        ];
        let metrics = api_key_history_metrics(&fixture.db, &ids, 30 * 24 * 60)
            .await
            .expect("aggregate one page");
        let key_a = metrics.get("key-a").expect("key a metrics");
        assert_eq!(key_a.requests, 2);
        assert_eq!(key_a.successes, 1);
        assert_eq!(key_a.failures, 1);
        assert_eq!(key_a.known_cost_micro_usd, 300);
        assert_eq!(key_a.reported_cost_micro_usd(), 300);
        let key_b = metrics.get("key-b").expect("key b metrics");
        assert_eq!(key_b.requests, 1);
        assert_eq!(key_b.known_cost_micro_usd, 900);
        assert_eq!(key_b.reported_cost_micro_usd(), 900);
        let key_empty = metrics.get("key-empty").expect("empty key metrics");
        assert_eq!(key_empty.requests, 0);
        assert_eq!(key_empty.known_cost_micro_usd, 0);
    }

    #[tokio::test]
    async fn page_aggregation_handles_many_keys_without_per_key_scans() {
        let fixture = TestDatabase::open().await;
        let telemetry = crate::infra::telemetry::Telemetry::new(fixture.db.clone());
        for index in 0..600 {
            let key_id = if index % 3 == 0 {
                "page-a"
            } else if index % 3 == 1 {
                "page-b"
            } else {
                "other"
            };
            telemetry.enqueue_request_log(log(&format!("row-{index:04}"), key_id, 200, Some(1)));
        }
        telemetry.flush().await.expect("persist request logs");
        let mut ids = (0..50)
            .map(|index| format!("page-{index:02}"))
            .collect::<Vec<_>>();
        ids[0] = "page-a".to_owned();
        ids[1] = "page-b".to_owned();
        let started = std::time::Instant::now();
        let metrics = api_key_history_metrics(&fixture.db, &ids, 30 * 24 * 60)
            .await
            .expect("aggregate bounded page");
        assert_eq!(metrics["page-a"].requests, 200);
        assert_eq!(metrics["page-b"].requests, 200);
        assert_eq!(metrics["page-a"].known_cost_micro_usd, 200);
        assert!(started.elapsed() < std::time::Duration::from_secs(2));
    }
}
