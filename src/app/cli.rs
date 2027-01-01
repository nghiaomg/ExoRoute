//! Command-line surface.
//!
//! Flags map onto the existing environment configuration so there is one
//! resolution path (`Config::from_env_*`): command line values are applied to
//! the process environment before the runtime starts, which makes them win over
//! the environment, the `.env` file and the defaults, in that order.

use std::ffi::OsString;
use std::path::PathBuf;

const DEFAULT_PID_FILE_NAME: &str = "exoroute.pid";

/// Resolves the default PID file inside the private application directory.
pub(crate) fn default_pid_file() -> Result<PathBuf, std::io::Error> {
    crate::config::app_dir()
        .map(|dir| dir.join(DEFAULT_PID_FILE_NAME))
        .map_err(std::io::Error::other)
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub(crate) enum Command {
    #[default]
    Serve,
    Check,
    /// `exoroute db <check|backup|list|restore|recover|salvage>`.
    Db,
    Version,
    Help,
}

#[derive(Debug, Default)]
pub(crate) struct Cli {
    pub(crate) command: Command,
    pub(crate) overrides: Vec<(&'static str, String)>,
    pub(crate) detach: bool,
    /// Words after `db`, such as `restore <file>`.
    pub(crate) db_args: Vec<String>,
    /// Confirms a command that replaces database files.
    pub(crate) yes: bool,
    #[cfg_attr(not(unix), allow(dead_code))]
    pub(crate) pid_file: Option<PathBuf>,
    #[cfg_attr(not(unix), allow(dead_code))]
    pub(crate) pid_file_is_default: bool,
}

pub(crate) const USAGE: &str = "\
ExoRoute - AI protocol gateway

Usage:
  exoroute [serve] [options]
  exoroute check [options]
  exoroute db check|backup|list|salvage <src> <dst>
  exoroute db restore <snapshot> --yes     (server must be stopped)
  exoroute db recover [force] --yes        (server must be stopped)
  exoroute version

Options:
  -H, --host <ADDR>                  Bind address (default 127.0.0.1)
  -p, --port <PORT>                  Listen port (default 8686)
  -D, --data-dir <PATH>              Application data directory
  -b, --database <PATH>              SQLite database file path
  -l, --log-level <FILTER>           Tracing filter, overrides RUST_LOG
  -t, --trust-proxy-headers          Trust X-Forwarded-* from a reverse proxy
  -a, --allow-private-provider-urls  Permit private/loopback provider URLs
  -d, --detach                       Run in the background (Unix)
  -P, --pid-file [PATH]              PID file (default ~/.exoroute/exoroute.pid)
  -c, --check                        Validate configuration and exit
  -h, --help                         Show this help
  -V, --version                      Show the version

Examples:
  exoroute -d                        Start in the background
  exoroute -d -P /run/exoroute.pid   Use a custom PID file

Precedence: command line > environment > .env file > defaults.
";

fn set_command(slot: &mut Option<Command>, next: Command) -> Result<(), String> {
    if let Some(existing) = slot
        && *existing != next
    {
        return Err("choose only one of 'serve', 'check', 'version', or '--help'.".to_owned());
    }
    *slot = Some(next);
    Ok(())
}

pub(crate) fn parse<I>(args: I) -> Result<Cli, String>
where
    I: IntoIterator,
    I::Item: Into<OsString>,
{
    let mut command: Option<Command> = None;
    let mut overrides: Vec<(&'static str, String)> = Vec::new();
    let mut detach = false;
    let mut pid_file: Option<PathBuf> = None;
    let mut pid_file_is_default = false;
    let mut db_args: Vec<String> = Vec::new();
    let mut yes = false;
    let mut args = args.into_iter().map(Into::into).peekable();

    while let Some(raw) = args.next() {
        let arg = raw.to_string_lossy().into_owned();
        if command == Some(Command::Db) && !arg.starts_with('-') {
            db_args.push(arg);
            continue;
        }
        if arg == "--yes" {
            yes = true;
            continue;
        }
        let (flag, inline) = match arg.split_once('=') {
            Some((name, value)) => (name.to_owned(), Some(value.to_owned())),
            None => (arg, None),
        };
        let mut value = |name: &str| -> Result<String, String> {
            if let Some(value) = inline.clone() {
                return Ok(value);
            }
            args.next()
                .map(|value| value.to_string_lossy().into_owned())
                .ok_or_else(|| format!("{name} requires a value."))
        };
        match flag.as_str() {
            "serve" => set_command(&mut command, Command::Serve)?,
            "db" => set_command(&mut command, Command::Db)?,
            "check" | "--check" | "-c" => set_command(&mut command, Command::Check)?,
            "version" | "-V" | "--version" => set_command(&mut command, Command::Version)?,
            "-h" | "--help" => set_command(&mut command, Command::Help)?,
            "--host" | "-H" => overrides.push(("EXOROUTE_HOST", value("--host")?)),
            "--port" | "-p" => {
                let port = value("--port")?;
                port.parse::<u16>().map_err(|_| {
                    format!("--port must be a number between 0 and 65535, got '{port}'.")
                })?;
                overrides.push(("EXOROUTE_PORT", port));
            }
            "--data-dir" | "-D" => overrides.push(("EXOROUTE_DATA_DIR", value("--data-dir")?)),
            "--database" | "-b" => overrides.push(("EXOROUTE_DATABASE_PATH", value("--database")?)),
            "--log-level" | "-l" => overrides.push(("RUST_LOG", value("--log-level")?)),
            "--trust-proxy-headers" | "-t" => {
                overrides.push(("EXOROUTE_TRUST_PROXY_HEADERS", "true".to_owned()))
            }
            "--allow-private-provider-urls" | "-a" => {
                overrides.push(("EXOROUTE_ALLOW_PRIVATE_PROVIDER_URLS", "true".to_owned()))
            }
            "--detach" | "-d" => detach = true,
            "--pid-file" | "-P" => {
                let (path, is_default) = if let Some(path) = inline.clone() {
                    (PathBuf::from(path), false)
                } else if args
                    .peek()
                    .is_some_and(|next| !next.to_string_lossy().starts_with('-'))
                {
                    let value = args
                        .next()
                        .ok_or_else(|| "--pid-file requires a value.".to_owned())?;
                    (PathBuf::from(value.to_string_lossy().into_owned()), false)
                } else {
                    (default_pid_file().map_err(|error| error.to_string())?, true)
                };
                pid_file = Some(path);
                pid_file_is_default = is_default;
            }
            other => {
                return Err(format!(
                    "unknown argument '{other}'. Try 'exoroute --help'."
                ));
            }
        }
    }

    let command = command.unwrap_or_default();
    if detach && command != Command::Serve {
        return Err("--detach is only valid for 'serve'.".to_owned());
    }
    if command == Command::Db && db_args.is_empty() {
        return Err(
            "'db' needs a subcommand: check, backup, list, restore, recover or salvage.".to_owned(),
        );
    }
    if detach && cfg!(not(unix)) {
        return Err(
            "--detach is only supported on Unix; use a service manager on Windows.".to_owned(),
        );
    }
    if pid_file.is_some() && !detach {
        return Err("--pid-file requires --detach.".to_owned());
    }
    if detach && pid_file.is_none() {
        pid_file = Some(default_pid_file().map_err(|error| error.to_string())?);
        pid_file_is_default = true;
    }
    Ok(Cli {
        command,
        db_args,
        yes,
        overrides,
        detach,
        pid_file,
        pid_file_is_default,
    })
}

/// Applies the parsed overrides to the process environment.
pub(crate) fn apply_environment(cli: &Cli) {
    for (name, value) in &cli.overrides {
        // SAFETY: main calls this before the Tokio runtime or any other thread
        // exists, so no other thread can read the environment concurrently.
        unsafe { std::env::set_var(name, value) };
    }
}

/// Re-executes this binary in the background. Returns true when the caller is
/// the foreground parent and should exit; false when detached mode was not
/// requested or this process is already the child.
#[cfg(unix)]
pub(crate) fn spawn_detached(cli: &Cli) -> Result<bool, Box<dyn std::error::Error>> {
    use std::os::unix::process::CommandExt;
    use std::process::{Command as ProcessCommand, Stdio};

    if !cli.detach || std::env::var_os("EXOROUTE_DETACHED_CHILD").is_some() {
        return Ok(false);
    }
    let Some(pid_file) = cli.pid_file.as_ref() else {
        return Err("detach requires a PID file path.".into());
    };
    let mut args: Vec<OsString> = std::env::args_os().skip(1).collect();
    let mut index = 0;
    while index < args.len() {
        let arg = args[index].to_string_lossy();
        if arg == "--detach" || arg == "-d" {
            args.remove(index);
            continue;
        }
        if arg == "--pid-file" || arg == "-P" {
            args.remove(index);
            if index < args.len() && !args[index].to_string_lossy().starts_with('-') {
                args.remove(index);
            }
            continue;
        }
        if arg.starts_with("--pid-file=") || arg.starts_with("-P=") {
            args.remove(index);
            continue;
        }
        index += 1;
    }
    let log_path = std::env::current_dir()?.join("exoroute.log");
    let log = std::fs::OpenOptions::new()
        .create(true)
        .append(true)
        .open(&log_path)?;
    let child = ProcessCommand::new(std::env::current_exe()?)
        .args(&args)
        .env("EXOROUTE_DETACHED_CHILD", "1")
        .stdin(Stdio::null())
        .stdout(Stdio::from(log.try_clone()?))
        .stderr(Stdio::from(log))
        .process_group(0)
        .spawn()?;
    if cli.pid_file_is_default
        && let Some(parent) = pid_file.parent()
    {
        crate::config::ensure_private_dir(parent)?;
    }
    std::fs::write(pid_file, format!("{}\n", child.id()))?;
    println!(
        "ExoRoute is running in the background (pid {}). Logs: {}",
        child.id(),
        log_path.display()
    );
    Ok(true)
}

#[cfg(not(unix))]
pub(crate) fn spawn_detached(_cli: &Cli) -> Result<bool, Box<dyn std::error::Error>> {
    Err("--detach is only supported on Unix; use a service manager on Windows.".into())
}
