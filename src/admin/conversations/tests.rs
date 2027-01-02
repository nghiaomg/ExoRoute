use super::*;
use crate::{infra::storage::Table, state::AppState, support::test_support::TestDatabase};

fn input(title: &str, text: &str) -> ConversationInput {
    ConversationInput {
        title: title.to_owned(),
        model_label: "provider / model".to_owned(),
        messages: vec![Message {
            role: Role::User,
            text: text.to_owned(),
            reasoning: None,
            error: false,
            stats: None,
        }],
    }
}

fn search(q: &str) -> Query<ListQuery> {
    Query(ListQuery {
        q: Some(q.to_owned()),
    })
}

#[tokio::test]
async fn saved_chats_are_encrypted_searchable_and_removable() {
    let database = TestDatabase::open().await;
    let mut config = database.config();
    config.master_key = Some([7; 32]);
    let state = AppState::new(config, database.db.clone()).admin;

    let Json(created) = create_conversation(
        State(state.clone()),
        Json(input("Deploy notes", "private sentence")),
    )
    .await
    .expect("create");
    let id = created["id"].as_str().expect("id").to_owned();

    let row_id = id.clone();
    let stored = database
        .db
        .read(move |transaction| {
            transaction.get::<crate::infra::storage::Record>(Table::Conversations, &row_id)
        })
        .await
        .expect("read")
        .expect("row");
    let raw = format!("{stored:?}");
    assert!(!raw.contains("private") && !raw.contains("Deploy"));
    assert!(
        !stored
            .bytes("transcript")
            .expect("bytes")
            .windows(7)
            .any(|window| window == b"private")
    );

    for (query, expected) in [("PRIVATE", 1), ("deploy", 1), ("absent", 0)] {
        let Json(list) = list_conversations(State(state.clone()), search(query))
            .await
            .expect("list");
        assert_eq!(
            list["conversations"].as_array().map(Vec::len),
            Some(expected)
        );
    }

    let _ = patch_conversation(
        State(state.clone()),
        Path(id.clone()),
        Json(ConversationPatch {
            title: Some("Renamed".to_owned()),
            pinned: Some(true),
        }),
    )
    .await
    .expect("patch");
    let _ = replace_conversation(
        State(state.clone()),
        Path(id.clone()),
        Json(input("ignored on replace", "second version")),
    )
    .await
    .expect("replace");
    let Json(loaded) = get_conversation(State(state.clone()), Path(id.clone()))
        .await
        .expect("get");
    assert_eq!(loaded["title"], "Renamed");
    assert_eq!(loaded["pinned"], true);
    assert_eq!(loaded["messages"][0]["text"], "second version");

    let _ = delete_conversation(State(state.clone()), Path(id.clone()))
        .await
        .expect("delete");
    let missing = replace_conversation(State(state), Path(id), Json(input("t", "x")))
        .await
        .expect_err("deleted conversations are not recreated");
    assert_eq!(missing.0, StatusCode::NOT_FOUND);
}

#[tokio::test]
async fn saving_needs_a_master_key_and_bounded_input() {
    let database = TestDatabase::open().await;
    let mut config = database.config();
    config.master_key = None;
    let state = AppState::new(config.clone(), database.db.clone()).admin;
    let refused = create_conversation(State(state), Json(input("t", "x")))
        .await
        .expect_err("no key");
    assert_eq!(refused.0, StatusCode::CONFLICT);

    config.master_key = Some([7; 32]);
    let state = AppState::new(config, database.db.clone()).admin;
    let oversized = create_conversation(
        State(state),
        Json(input("t", &"x".repeat(MAX_TRANSCRIPT_BYTES))),
    )
    .await
    .expect_err("too large");
    assert_eq!(oversized.0, StatusCode::PAYLOAD_TOO_LARGE);
}
