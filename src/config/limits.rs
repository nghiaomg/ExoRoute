use super::*;

/// Targets a combo may declare, and provider targets one gateway request may
/// expand to once nested combo references are flattened.
///
/// One definition for the admin save path, the gateway resolve path, and backup
/// validation. They previously used separate constants (32 in the combo editor,
/// 16 in the gateway), so a combo with 17 to 32 targets could be saved and then
/// always fail at request time.
pub const MAX_ROUTE_TARGETS: usize = 32;

/// Maximum depth of nested combo references. Deeper graphs are rejected at save
/// time and at request time.
pub const MAX_COMBO_NESTING_DEPTH: usize = 8;

/// Restarts a `retry_until_success` combo may make for one client request.
///
/// The name promises persistence, not infinity: without a ceiling a single
/// request whose targets always fail would keep re-dispatching (and re-billing)
/// upstream attempts forever. The gateway also applies the ordinary server
/// retry deadline, so this is a second, independent brake.
pub const MAX_RETRY_UNTIL_SUCCESS_RESTARTS: usize = 8;

/// Endpoints a proxy may declare, and proxy endpoints one gateway request may
/// try once nested proxy references are flattened.
///
/// Every flattened endpoint is a candidate client the gateway may build when its
/// predecessors fail to connect, so this bound is also the worst-case connect
/// fan-out for a single upstream attempt.
pub const MAX_PROXY_ENDPOINTS: usize = 64;

/// Maximum depth of nested proxy references. Proxies nest one level shallower
/// than combos because each level multiplies connect attempts.
pub const MAX_PROXY_NESTING_DEPTH: usize = 4;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct GatewayResourceLimits {
    pub gateway_body_limit_bytes: usize,
    pub gateway_body_processing_concurrency: usize,
    pub sse_frame_limit_bytes: usize,
    pub sse_buffer_limit_bytes: usize,
    pub provider_max_concurrency: usize,
    pub stream_continuity_enabled: bool,
    pub stream_continuity_max_concurrency: usize,
}

impl GatewayResourceLimits {
    pub const DEFAULT_GATEWAY_BODY_LIMIT_BYTES: usize = 16 * MIB;
    pub const MIN_GATEWAY_BODY_LIMIT_BYTES: usize = MIB;
    pub const MIN_GATEWAY_BODY_PROCESSING_CONCURRENCY: usize = 1;
    /// Zero disables the body/SSE processing concurrency gate.
    pub const UNLIMITED_GATEWAY_BODY_PROCESSING_CONCURRENCY: usize = 0;
    pub const DEFAULT_GATEWAY_BODY_PROCESSING_CONCURRENCY: usize = 4;
    pub const MAX_GATEWAY_BODY_PROCESSING_CONCURRENCY: usize = 8;
    pub const DEFAULT_SSE_FRAME_LIMIT_BYTES: usize = MIB;
    pub const MIN_SSE_FRAME_LIMIT_BYTES: usize = 64 * KIB;
    pub const DEFAULT_SSE_BUFFER_LIMIT_BYTES: usize = 2 * MIB;
    /// Zero disables the per-event SSE size limit.
    pub const UNLIMITED_SSE_FRAME_LIMIT_BYTES: usize = 0;
    /// Zero disables the buffered SSE data limit.
    pub const UNLIMITED_SSE_BUFFER_LIMIT_BYTES: usize = 0;
    pub const MIN_PROVIDER_MAX_CONCURRENCY: usize = 1;
    /// Zero disables the per-provider concurrency gate.
    pub const UNLIMITED_PROVIDER_MAX_CONCURRENCY: usize = 0;
    pub const DEFAULT_PROVIDER_MAX_CONCURRENCY: usize = 32;
    pub const MIN_STREAM_CONTINUITY_MAX_CONCURRENCY: usize = 1;
    pub const DEFAULT_STREAM_CONTINUITY_MAX_CONCURRENCY: usize = 16;
    pub const MAX_STREAM_CONTINUITY_MAX_CONCURRENCY: usize = 64;
    /// Hard ceilings for finite SSE limits. A frame or buffer larger than
    /// these cannot be produced by a real provider event and only buys RAM
    /// exhaustion when multiplied by concurrent streams.
    pub const MAX_SSE_FRAME_LIMIT_BYTES: usize = 16 * MIB;
    pub const MAX_SSE_BUFFER_LIMIT_BYTES: usize = 64 * MIB;

    pub fn validate(self) -> Result<(), &'static str> {
        if !(Self::MIN_GATEWAY_BODY_LIMIT_BYTES..=Self::DEFAULT_GATEWAY_BODY_LIMIT_BYTES)
            .contains(&self.gateway_body_limit_bytes)
        {
            return Err("gateway body limit must be between 1 and 16 MiB");
        }
        if self.gateway_body_processing_concurrency
            != Self::UNLIMITED_GATEWAY_BODY_PROCESSING_CONCURRENCY
            && !(Self::MIN_GATEWAY_BODY_PROCESSING_CONCURRENCY
                ..=Self::MAX_GATEWAY_BODY_PROCESSING_CONCURRENCY)
                .contains(&self.gateway_body_processing_concurrency)
        {
            return Err("gateway body processing concurrency must be unlimited or between 1 and 8");
        }
        if self.sse_frame_limit_bytes != Self::UNLIMITED_SSE_FRAME_LIMIT_BYTES
            && (self.sse_frame_limit_bytes < Self::MIN_SSE_FRAME_LIMIT_BYTES
                || self.sse_frame_limit_bytes > Self::MAX_SSE_FRAME_LIMIT_BYTES)
        {
            return Err("SSE frame limit must be 0 (unlimited) or between 64 KiB and 16 MiB");
        }
        if self.sse_buffer_limit_bytes != Self::UNLIMITED_SSE_BUFFER_LIMIT_BYTES
            && self.sse_buffer_limit_bytes > Self::MAX_SSE_BUFFER_LIMIT_BYTES
        {
            return Err("SSE buffer limit must be 0 (unlimited) or at most 64 MiB");
        }
        // A finite buffer with an unlimited frame is the safe configuration:
        // individual frames may be large, but total buffered bytes per stream
        // stay bounded. Only the buffer-vs-frame ordering below applies when
        // both are finite.
        if self.sse_buffer_limit_bytes != Self::UNLIMITED_SSE_BUFFER_LIMIT_BYTES
            && self.sse_frame_limit_bytes != Self::UNLIMITED_SSE_FRAME_LIMIT_BYTES
            && self.sse_buffer_limit_bytes < self.sse_frame_limit_bytes
        {
            return Err(
                "SSE buffer limit must be 0 (unlimited) or at least the finite frame limit",
            );
        }
        if self.provider_max_concurrency != Self::UNLIMITED_PROVIDER_MAX_CONCURRENCY
            && !(Self::MIN_PROVIDER_MAX_CONCURRENCY..=Self::DEFAULT_PROVIDER_MAX_CONCURRENCY)
                .contains(&self.provider_max_concurrency)
        {
            return Err("provider concurrency must be unlimited or between 1 and 32");
        }
        if !(Self::MIN_STREAM_CONTINUITY_MAX_CONCURRENCY
            ..=Self::MAX_STREAM_CONTINUITY_MAX_CONCURRENCY)
            .contains(&self.stream_continuity_max_concurrency)
        {
            return Err("stream continuity concurrency must be between 1 and 64");
        }
        Ok(())
    }
}

impl Default for GatewayResourceLimits {
    fn default() -> Self {
        Self {
            gateway_body_limit_bytes: Self::DEFAULT_GATEWAY_BODY_LIMIT_BYTES,
            gateway_body_processing_concurrency: Self::DEFAULT_GATEWAY_BODY_PROCESSING_CONCURRENCY,
            sse_frame_limit_bytes: Self::DEFAULT_SSE_FRAME_LIMIT_BYTES,
            sse_buffer_limit_bytes: Self::DEFAULT_SSE_BUFFER_LIMIT_BYTES,
            provider_max_concurrency: Self::DEFAULT_PROVIDER_MAX_CONCURRENCY,
            stream_continuity_enabled: false,
            stream_continuity_max_concurrency: Self::DEFAULT_STREAM_CONTINUITY_MAX_CONCURRENCY,
        }
    }
}

#[cfg(test)]
mod gateway_resource_limits_tests {
    use super::GatewayResourceLimits;

    #[test]
    fn defaults_match_existing_gateway_resource_bounds() {
        let limits = GatewayResourceLimits::default();
        assert_eq!(limits.gateway_body_limit_bytes, 16 * 1024 * 1024);
        assert_eq!(limits.gateway_body_processing_concurrency, 4);
        assert_eq!(limits.sse_frame_limit_bytes, 1024 * 1024);
        assert_eq!(limits.sse_buffer_limit_bytes, 2 * 1024 * 1024);
        assert_eq!(limits.provider_max_concurrency, 32);
        assert_eq!(limits.stream_continuity_max_concurrency, 16);
        assert!(limits.validate().is_ok());
    }

    #[test]
    fn rejects_sse_buffer_smaller_than_frame() {
        let limits = GatewayResourceLimits {
            sse_frame_limit_bytes: 512 * 1024,
            sse_buffer_limit_bytes: 256 * 1024,
            ..GatewayResourceLimits::default()
        };
        assert!(limits.validate().is_err());
    }

    #[test]
    fn allows_unlimited_sse_limits_and_large_finite_values() {
        let unlimited = GatewayResourceLimits {
            sse_frame_limit_bytes: GatewayResourceLimits::UNLIMITED_SSE_FRAME_LIMIT_BYTES,
            sse_buffer_limit_bytes: GatewayResourceLimits::UNLIMITED_SSE_BUFFER_LIMIT_BYTES,
            ..GatewayResourceLimits::default()
        };
        assert!(unlimited.validate().is_ok());

        let large = GatewayResourceLimits {
            sse_frame_limit_bytes: 8 * 1024 * 1024,
            sse_buffer_limit_bytes: 16 * 1024 * 1024,
            ..GatewayResourceLimits::default()
        };
        assert!(large.validate().is_ok());
    }

    #[test]
    fn allows_finite_buffer_with_unlimited_frame_and_rejects_oversized_finite_limits() {
        let safe = GatewayResourceLimits {
            sse_frame_limit_bytes: GatewayResourceLimits::UNLIMITED_SSE_FRAME_LIMIT_BYTES,
            sse_buffer_limit_bytes: 2 * 1024 * 1024,
            ..GatewayResourceLimits::default()
        };
        assert!(safe.validate().is_ok());

        let oversized_frame = GatewayResourceLimits {
            sse_frame_limit_bytes: GatewayResourceLimits::MAX_SSE_FRAME_LIMIT_BYTES + 1024,
            sse_buffer_limit_bytes: GatewayResourceLimits::MAX_SSE_BUFFER_LIMIT_BYTES,
            ..GatewayResourceLimits::default()
        };
        assert!(oversized_frame.validate().is_err());

        let oversized_buffer = GatewayResourceLimits {
            sse_frame_limit_bytes: GatewayResourceLimits::UNLIMITED_SSE_FRAME_LIMIT_BYTES,
            sse_buffer_limit_bytes: GatewayResourceLimits::MAX_SSE_BUFFER_LIMIT_BYTES + 1024,
            ..GatewayResourceLimits::default()
        };
        assert!(oversized_buffer.validate().is_err());
    }

    #[test]
    fn rejects_limits_above_current_hard_ceilings() {
        let limits = GatewayResourceLimits {
            gateway_body_limit_bytes: 17 * 1024 * 1024,
            ..GatewayResourceLimits::default()
        };
        assert!(limits.validate().is_err());
    }

    #[test]
    fn allows_unlimited_body_processing_concurrency() {
        let limits = GatewayResourceLimits {
            gateway_body_processing_concurrency:
                GatewayResourceLimits::UNLIMITED_GATEWAY_BODY_PROCESSING_CONCURRENCY,
            ..GatewayResourceLimits::default()
        };
        assert!(limits.validate().is_ok());

        let above_finite_limit = GatewayResourceLimits {
            gateway_body_processing_concurrency: 9,
            ..GatewayResourceLimits::default()
        };
        assert!(above_finite_limit.validate().is_err());
    }

    #[test]
    fn allows_unlimited_provider_concurrency_but_rejects_values_above_the_finite_limit() {
        let unlimited = GatewayResourceLimits {
            provider_max_concurrency: GatewayResourceLimits::UNLIMITED_PROVIDER_MAX_CONCURRENCY,
            ..GatewayResourceLimits::default()
        };
        assert!(unlimited.validate().is_ok());

        let above_finite_limit = GatewayResourceLimits {
            provider_max_concurrency: GatewayResourceLimits::DEFAULT_PROVIDER_MAX_CONCURRENCY + 1,
            ..GatewayResourceLimits::default()
        };
        assert!(above_finite_limit.validate().is_err());
    }

    #[test]
    fn requires_a_bounded_stream_continuity_concurrency() {
        let zero = GatewayResourceLimits {
            stream_continuity_max_concurrency: 0,
            ..GatewayResourceLimits::default()
        };
        assert!(zero.validate().is_err());

        let maximum = GatewayResourceLimits {
            stream_continuity_max_concurrency:
                GatewayResourceLimits::MAX_STREAM_CONTINUITY_MAX_CONCURRENCY,
            ..GatewayResourceLimits::default()
        };
        assert!(maximum.validate().is_ok());

        let above_maximum = GatewayResourceLimits {
            stream_continuity_max_concurrency:
                GatewayResourceLimits::MAX_STREAM_CONTINUITY_MAX_CONCURRENCY + 1,
            ..GatewayResourceLimits::default()
        };
        assert!(above_maximum.validate().is_err());
    }
}
