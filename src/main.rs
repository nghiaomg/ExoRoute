mod admin;
mod alerts;
mod app;
mod config;
mod gateway;
mod infra;
mod mcp;
mod protocol;
mod provider_adapters;
mod security;
mod state;
mod static_assets;
mod support;

fn main() -> Result<(), Box<dyn std::error::Error>> {
    let cli = app::cli::parse(std::env::args_os().skip(1))?;
    match cli.command {
        app::cli::Command::Help => {
            print!("{}", app::cli::USAGE);
            return Ok(());
        }
        app::cli::Command::Version => {
            println!("ExoRoute {}", env!("CARGO_PKG_VERSION"));
            return Ok(());
        }
        app::cli::Command::Serve | app::cli::Command::Check | app::cli::Command::Db => {}
    }
    app::cli::apply_environment(&cli);
    if cli.command == app::cli::Command::Db {
        return app::db_tools::run(&cli.db_args, cli.yes);
    }
    if cli.detach && app::cli::spawn_detached(&cli)? {
        return Ok(());
    }

    // The default runtime drop waits for blocking workers without a deadline.
    // A bounded shutdown is required because database/file work can outlive the
    // async request that started it.
    let runtime = tokio::runtime::Builder::new_multi_thread()
        .enable_all()
        .build()?;
    let result = runtime.block_on(app::async_main(cli.command));
    runtime.shutdown_timeout(app::RUNTIME_SHUTDOWN_TIMEOUT);
    result
}
