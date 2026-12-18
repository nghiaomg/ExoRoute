//! Command-line surface.
//!
//! Flags map onto the existing environment configuration so there is one
//! resolution path (`Config::from_env_*`): command line values are applied to
//! the process environment before the runtime starts, which makes them win over
//! the environment, the `.env` file and the defaults, in that order.

use std::ffi::OsString;
use std::path::PathBuf;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum Command {
    Serve,
    Check,
    Version,
    Help,
}

#[derive(Debug, Default)]
pub(crate) struct Cli {
    pub(crate) command: Command,
    pub(crate) overrides: Vec<(&'static str, String)>,
    pub(crate) detach: bool,
    pub(crate) pid_file: Option<PathBuf>,
}

impl Default for Command {
    fn default() -> Self {
        Self::Serve
    }
}

pub(crate) const USAGE: &str = "\
ExoRoute - AI protocol gateway

Usage:
  exoroute [serve] [options]
  exoroute check [options]
  exoroute version

Options:
  --host <ADDR>                    Bind address (default 127.0.0.1)
  --port <PORT>                    Listen port (default 8686)
  --data-dir <PATH>                Application data directory
  --database <PATH>                LMDB environment path
  --log-level <FILTER>             Tracing filter, overrides RUST_LOG
  --trust-proxy-headers            Trust X-Forwarded-* from a reverse proxy
  --allow-private-provider-urls    Permit private/loopback provider URLs
  --detach                         Run in the background (Unix)
  --pid-file <PATH>                Write the background PID (requires --detach)
  -h, --help                       Show this help
  -V, --version                    Show the version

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
    let mut args = args.into_iter().map(Into::into).peekable();

    while let Some(raw) = args.next() {
        let arg = raw.to_string_lossy().into_owned();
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
            "check" | "--check" => set_command(&mut command, Command::Check)?,
            "version" | "-V" | "--version" => set_command(&mut command, Command::Version)?,
            "-h" | "--help" => set_command(&mut command, Command::Help)?,
            "--host" => overrides.push(("EXOROUTE_HOST", value("--host")?)),
            "--port" => {
                let port = value("--port")?;
                port.parse::<u16>().map_err(|_| {
                    format!("--port must be a number between 0 and 65535, got '{port}'.")
                })?;
                overrides.push(("EXOROUTE_PORT", port));
            }
            "--data-dir" => overrides.push(("EXOROUTE_DATA_DIR", value("--data-dir")?)),
            "--database" => overrides.push(("EXOROUTE_DATABASE_PATH", value("--database")?)),
            "--log-level" => overrides.push(("RUST_LOG", value("--log-level")?)),
            "--trust-proxy-headers" => {
                overrides.push(("EXOROUTE_TRUST_PROXY_HEADERS", "true".to_owned()))
            }
            "--allow-private-provider-urls" => {
                overrides.push(("EXOROUTE_ALLOW_PRIVATE_PROVIDER_URLS", "true".to_owned()))
            }
            "--detach" => detach = true,
            "--pid-file" => pid_file = Some(PathBuf::from(value("--pid-file")?)),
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
    if detach && cfg!(not(unix)) {
        return Err(
            "--detach is only supported on Unix; use a service manager on Windows.".to_owned(),
        );
    }
    if pid_file.is_some() && !detach {
        return Err("--pid-file requires --detach.".to_owned());
    }
    Ok(Cli {
        command,
        overrides,
        detach,
        pid_file,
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

    if std::env::var_os("EXOROUTE_DETACHED_CHILD").is_some() {
        return Ok(false);
    }
    let mut args: Vec<OsString> = std::env::args_os().skip(1).collect();
    let mut index = 0;
    while index < args.len() {
        let arg = args[index].to_string_lossy();
        if arg == "--detach" {
            args.remove(index);
            continue;
        }
        if arg == "--pid-file" {
            args.drain(index..=index + 1);
            continue;
        }
        if arg.starts_with("--pid-file=") {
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
    if let Some(pid_file) = &cli.pid_file {
        std::fs::write(pid_file, format!("{}\n", child.id()))?;
    }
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
