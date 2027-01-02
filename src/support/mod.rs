//! Cross-cutting helpers. Production code here must not import state, admin or gateway.

pub(crate) mod calendar;
pub(crate) mod clock;
#[cfg(test)]
pub(crate) mod mock_upstream;
pub(crate) mod output_styles;
#[cfg(test)]
pub(crate) mod test_support;
