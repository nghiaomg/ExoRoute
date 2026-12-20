//! One owner per listen port.
//!
//! A new instance stops the recorded owner of its port before it opens the
//! database or the listener. Only a process identified as ExoRoute is
//! signalled; a foreign listener is reported and left running.

use std::net::SocketAddr;
use std::path::{Path, PathBuf};

#[derive(Debug)]
pub(crate) struct InstanceGuard {
    pid_file: PathBuf,
}

impl Drop for InstanceGuard {
    fn drop(&mut self) {
        if self.pid_file.as_os_str().is_empty() {
            return;
        }
        let own = std::process::id().to_string();
        if std::fs::read_to_string(&self.pid_file).is_ok_and(|value| value.trim() == own) {
            let _ = std::fs::remove_file(&self.pid_file);
        }
    }
}

#[cfg(unix)]
mod platform {
    use super::*;
    use std::time::Duration;

    const GRACE_PERIOD: Duration = Duration::from_secs(10);
    const KILL_PERIOD: Duration = Duration::from_secs(2);
    const POLL: Duration = Duration::from_millis(100);

    fn pid_file_for(app_dir: &Path, port: u16) -> PathBuf {
        app_dir.join(format!("exoroute-{port}.pid"))
    }

    fn process_alive(pid: u32) -> bool {
        if pid == 0 || pid > i32::MAX as u32 {
            return false;
        }
        // SAFETY: signal 0 only probes whether the pid exists and is reachable;
        // it sends nothing.
        let result = unsafe { libc::kill(pid as libc::pid_t, 0) };
        result == 0 || std::io::Error::last_os_error().raw_os_error() == Some(libc::EPERM)
    }

    #[cfg(target_os = "linux")]
    fn is_zombie(pid: u32) -> bool {
        std::fs::read_to_string(format!("/proc/{pid}/stat"))
            .ok()
            .and_then(|stat| {
                stat.rsplit_once(')')
                    .map(|(_, rest)| rest.trim_start().to_owned())
            })
            .is_some_and(|rest| rest.starts_with('Z'))
    }

    #[cfg(not(target_os = "linux"))]
    fn is_zombie(_pid: u32) -> bool {
        false
    }

    /// Only a process whose command name identifies ExoRoute is signalled.
    fn is_exoroute_process(pid: u32) -> bool {
        #[cfg(target_os = "linux")]
        {
            let cmdline = std::fs::read(format!("/proc/{pid}/cmdline")).unwrap_or_default();
            let executable = cmdline.split(|byte| *byte == 0).next().unwrap_or_default();
            let name = String::from_utf8_lossy(executable);
            name.rsplit('/')
                .next()
                .is_some_and(|file| file.contains("exoroute"))
        }
        #[cfg(not(target_os = "linux"))]
        {
            std::process::Command::new("ps")
                .args(["-o", "comm=", "-p", &pid.to_string()])
                .output()
                .map(|output| String::from_utf8_lossy(&output.stdout).contains("exoroute"))
                .unwrap_or(false)
        }
    }

    fn signal(pid: u32, signal: libc::c_int) -> Result<(), String> {
        // SAFETY: the pid was verified as an ExoRoute process before signalling.
        if unsafe { libc::kill(pid as libc::pid_t, signal) } == 0 {
            Ok(())
        } else {
            Err(format!(
                "could not signal process {pid}: {}",
                std::io::Error::last_os_error()
            ))
        }
    }

    async fn terminate(pid: u32) -> Result<(), String> {
        signal(pid, libc::SIGTERM)?;
        for _ in 0..(GRACE_PERIOD.as_millis() / POLL.as_millis()) {
            if !process_alive(pid) || is_zombie(pid) {
                return Ok(());
            }
            tokio::time::sleep(POLL).await;
        }
        signal(pid, libc::SIGKILL)?;
        for _ in 0..(KILL_PERIOD.as_millis() / POLL.as_millis()) {
            if !process_alive(pid) || is_zombie(pid) {
                return Ok(());
            }
            tokio::time::sleep(POLL).await;
        }
        Err(format!(
            "process {pid} did not stop; refusing to start on this port"
        ))
    }

    pub(crate) async fn claim(
        bind: SocketAddr,
        app_dir: &Path,
    ) -> Result<InstanceGuard, Box<dyn std::error::Error>> {
        crate::config::ensure_private_dir(app_dir)?;
        let pid_file = pid_file_for(app_dir, bind.port());
        if let Ok(metadata) = std::fs::symlink_metadata(&pid_file)
            && metadata.file_type().is_symlink()
        {
            return Err(format!(
                "refusing to use a symbolic link as the port {} pid file",
                bind.port(),
            )
            .into());
        }
        let previous = std::fs::read_to_string(&pid_file)
            .ok()
            .and_then(|value| value.trim().parse::<u32>().ok());
        if let Some(pid) = previous
            && pid != std::process::id()
            && process_alive(pid)
            && !is_zombie(pid)
        {
            if !is_exoroute_process(pid) {
                return Err(format!(
                    "port {} is held by process {pid}, which is not ExoRoute; stop it first",
                    bind.port(),
                )
                .into());
            }
            tracing::info!(
                pid,
                port = bind.port(),
                "stopping previous ExoRoute instance"
            );
            terminate(pid).await?;
        }
        std::fs::write(&pid_file, std::process::id().to_string())?;
        Ok(InstanceGuard { pid_file })
    }
}

#[cfg(not(unix))]
mod platform {
    use super::*;

    pub(crate) async fn claim(
        _bind: SocketAddr,
        _app_dir: &Path,
    ) -> Result<InstanceGuard, Box<dyn std::error::Error>> {
        Ok(InstanceGuard {
            pid_file: PathBuf::new(),
        })
    }
}

pub(crate) use platform::claim;
