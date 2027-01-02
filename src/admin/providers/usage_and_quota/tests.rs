use super::usage_fetch::low_quota_alerts;
use crate::state::AlertEvent;
use serde_json::json;

#[test]
fn only_capped_quotas_under_the_threshold_alert() {
    let snapshot = json!({"quotas": [
        {"id": "5h", "label": "5 hours", "remaining_percent": 4.0, "reset_at": 500},
        {"id": "weekly", "label": "Weekly", "remaining_percent": 10.0},
        {"id": "free", "label": "Free", "remaining_percent": 0.0, "uncapped": true},
        {"id": "unknown", "label": "Unknown"},
    ]});
    assert_eq!(
        low_quota_alerts("key", &snapshot, 2_880),
        vec![AlertEvent::QuotaLow {
            key_id: "key".to_owned(),
            quota_id: "5h".to_owned(),
            window: 500,
            detail: "provider key key has 4% of its 5 hours quota left".to_owned(),
        }]
    );
}
