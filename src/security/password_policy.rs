//! Password-strength policy shared by the admin login, the bootstrap check and
//! database restore, so no caller has to depend on the admin HTTP module.

pub(crate) fn password_needs_change(password: &str) -> bool {
    let normalized = password.trim().to_ascii_lowercase();
    let chars: Vec<char> = normalized.chars().collect();
    let repeated = chars
        .first()
        .is_some_and(|first| chars.iter().all(|c| c == first));
    chars.len() < 12 || repeated || zxcvbn::zxcvbn(password, &[]).score() < zxcvbn::Score::Three
}
