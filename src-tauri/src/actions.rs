//! The few things WhatsInside changes. Every change is reversible and logged
//! in `%LOCALAPPDATA%\WhatsInside\changes.json`, so it can be undone later.
//!
//! - Run keys / Startup folder: the same StartupApproved switch Task Manager
//!   flips, nothing gets deleted.
//! - Scheduled tasks: disabled, not deleted.
//! - Services: switched to manual start, not disabled, so anything that
//!   really needs one can still start it.
//! - Tweaks: registry values or the power plan, each with a Windows-default
//!   "off" state (see `tweaks`).
//! - Processes: ended, never for Windows itself. Logged, but can't be undone.
//!
//! Things that need admin rights are collected and run in one elevated copy
//! of ourselves (`--apply in.json out.json`), so the user sees one UAC prompt
//! instead of one per item.

use crate::autostart::Toggle;
use crate::tweaks::{self, Cmd};
use serde::{Deserialize, Serialize};
use std::collections::HashSet;
use std::path::PathBuf;

#[derive(Deserialize, Serialize, Clone, Debug)]
#[serde(tag = "op", rename_all = "snake_case")]
pub enum Action {
    Startup {
        id: String,
        name: String,
        toggle: Toggle,
        enable: bool,
    },
    Kill {
        pid: u32,
        exe: String,
    },
    /// Start an app again after a game (only an existing .exe, no arguments).
    Launch {
        path: String,
    },
    /// Remove a preinstalled Store app from the known list (`appx`).
    Uninstall {
        full: String,
        name: String,
    },
    /// Restart File Explorer so taskbar and menu changes show up.
    RestartExplorer,
    /// Delete what's inside a known cache folder (checked against the rules).
    Clean {
        path: String,
        label: String,
    },
    /// Move files or folders to the Recycle Bin. `permanent` deletes them for
    /// good and is only sent after the user confirmed exactly that.
    Trash {
        path: String,
        label: String,
        #[serde(default)]
        permanent: bool,
    },
    /// Move a file or folder into another folder (Windows shows its progress).
    Move {
        path: String,
        dest: String,
        label: String,
    },
    /// Put a tweak back to what it was before we changed it.
    Revert {
        id: String,
        name: String,
        key: String,
        prev: Vec<tweaks::Prev>,
    },
    /// Tell SSDs which blocks are free (what Windows does weekly).
    Trim,
    /// Remove the previous Windows installation with Windows' own Disk Cleanup.
    RemoveWindowsOld,
    /// Uninstall a program from the installed list (`programs`), by its id.
    Program {
        id: String,
        name: String,
        quiet: bool,
    },
    /// Remove one leftover found by `leftovers`.
    Leftover {
        item: crate::leftovers::Item,
    },
    /// Update one app with winget.
    Upgrade {
        id: String,
        name: String,
    },
    /// Windows' own repair tools: "sfc", "dism", "components", "dns", "network".
    Repair {
        what: String,
    },
    EmptyBin,
    /// System restore point (admin). Added automatically before the first
    /// changes of the day when the user wants it.
    RestorePoint,
    /// Turn on System Protection for the system drive (admin).
    EnableProtection,
    /// Install or remove a package from the first-setup list (`setup`) with winget.
    Winget {
        id: String,
        name: String,
        install: bool,
    },
}

/// How far the current batch is, for long ones (installing apps).
#[derive(Serialize, Deserialize, Clone, Debug, Default)]
pub struct Progress {
    pub done: usize,
    pub total: usize,
    pub current: Option<String>,
}

static PROGRESS: std::sync::Mutex<Progress> = std::sync::Mutex::new(Progress { done: 0, total: 0, current: None });

pub fn progress() -> Progress {
    PROGRESS.lock().map(|p| p.clone()).unwrap_or_default()
}

fn set_progress(done: usize, total: usize, current: Option<String>) {
    if let Ok(mut p) = PROGRESS.lock() {
        *p = Progress { done, total, current };
    }
}

fn label(a: &Action) -> Option<String> {
    match a {
        Action::Winget { name, .. } | Action::Uninstall { name, .. } | Action::Startup { name, .. } => Some(name.clone()),
        Action::RestorePoint => Some("Bod obnovenia systému".into()),
        Action::Revert { name, .. } | Action::Program { name, .. } | Action::Upgrade { name, .. } => Some(name.clone()),
        Action::Leftover { item } => Some(item.title.clone()),
        Action::Clean { label, .. } | Action::Trash { label, .. } | Action::Move { label, .. } => Some(label.clone()),
        Action::Trim => Some("TRIM diskov".into()),
        Action::RemoveWindowsOld => Some("Stará verzia Windowsu".into()),
        Action::Repair { what } => Some(crate::care::repair_name(what).into()),
        _ => None,
    }
}

#[derive(Serialize, Deserialize, Clone, Debug, Default)]
pub struct Outcome {
    pub ok: bool,
    pub error: Option<String>,
    /// Done through the UAC prompt.
    pub elevated: bool,
    /// Bytes freed by cleaning.
    #[serde(default)]
    pub freed: Option<u64>,
    /// What came out of it, when "done" isn't enough (repair tools).
    #[serde(default)]
    pub note: Option<String>,
}

/// What a finished action has to say.
#[derive(Default)]
pub struct Done {
    pub freed: Option<u64>,
    pub note: Option<String>,
}

#[derive(Serialize, Deserialize, Clone, Debug)]
pub struct Change {
    /// Unix seconds.
    pub at: u64,
    pub id: String,
    pub name: String,
    /// `None` for things that can't be undone (an ended process).
    #[serde(default)]
    pub toggle: Option<Toggle>,
    /// State after the change.
    pub enabled: bool,
    #[serde(default)]
    pub undone: bool,
    /// Extra line for the history, e.g. "Uvoľnené 12,3 GB".
    #[serde(default)]
    pub detail: Option<String>,
    /// How a tweak's setting looked before, so undo restores exactly that.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub prev: Option<Vec<tweaks::Prev>>,
    /// Changes made together (one-click optimization) share this.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub run: Option<String>,
}

impl Change {
    fn new(id: String, name: String) -> Change {
        Change { at: now(), id, name, toggle: None, enabled: false, undone: false, detail: None, prev: None, run: None }
    }
}

/// "12,3 GB" for the history.
pub fn human(b: u64) -> String {
    let units = ["B", "KB", "MB", "GB", "TB"];
    let mut v = b as f64;
    let mut u = 0;
    while v >= 1024.0 && u < units.len() - 1 {
        v /= 1024.0;
        u += 1;
    }
    if u == 0 { format!("{b} B") } else { format!("{:.1} {}", v, units[u]).replace('.', ",") }
}

/// The exact commands that perform a change. Kept separate so they can be
/// tested without Windows.
pub fn commands_for(toggle: &Toggle, enable: bool) -> Vec<Cmd> {
    let one = |exe: &'static str, args: Vec<String>| vec![Cmd { exe, args, ignore_err: false }];
    match toggle {
        Toggle::Approved { hive, key, name } => one(
            "reg",
            vec![
                "add".into(),
                format!(r"{hive}\{key}"),
                "/v".into(),
                name.clone(),
                "/t".into(),
                "REG_BINARY".into(),
                "/d".into(),
                format!("{}0000000000000000000000", if enable { "02" } else { "03" }),
                "/f".into(),
            ],
        ),
        Toggle::Task { path } => one(
            "schtasks",
            vec![
                "/Change".into(),
                "/TN".into(),
                path.clone(),
                if enable { "/ENABLE" } else { "/DISABLE" }.into(),
            ],
        ),
        Toggle::Service { name, on } => one(
            "sc",
            vec![
                "config".into(),
                name.clone(),
                "start=".into(),
                if enable { on.clone() } else { "demand".into() },
            ],
        ),
        Toggle::Tweak { key } => tweaks::find(key)
            .map(|t| tweaks::commands(t, enable))
            .unwrap_or_default(),
    }
}

/// Services always need admin; others are tried as the user first.
fn always_admin(a: &Action) -> bool {
    match a {
        // Caches inside C:\Windows (update downloads, crash dumps, Windows\Temp).
        Action::Clean { path, .. } => crate::catalog::is_windows_path(path),
        Action::RestorePoint | Action::EnableProtection | Action::Trim | Action::RemoveWindowsOld => true,
        Action::Revert { key, .. } => tweaks::find(key).is_some_and(|t| t.admin),
        Action::Program { id, .. } => crate::programs::needs_admin(id),
        Action::Leftover { item } => crate::leftovers::needs_admin(item),
        Action::Upgrade { id, .. } => !crate::setup::find(id).is_some_and(|p| p.user),
        Action::Repair { what } => what != "dns",
        Action::Winget { id, .. } => crate::setup::find(id).is_some_and(|p| !p.user),
        Action::Startup { toggle: Toggle::Service { .. }, .. } => true,
        Action::Startup { toggle: Toggle::Tweak { key }, .. } => tweaks::find(key).is_some_and(|t| t.admin),
        _ => false,
    }
}

fn data_dir() -> Option<PathBuf> {
    std::env::var("LOCALAPPDATA")
        .ok()
        .map(|d| PathBuf::from(d).join("WhatsInside"))
}

fn log_path() -> Option<PathBuf> {
    data_dir().map(|d| d.join("changes.json"))
}

pub fn changes() -> Vec<Change> {
    let Some(p) = log_path() else { return Vec::new() };
    let Ok(b) = std::fs::read(&p) else { return Vec::new() };
    serde_json::from_slice(&b).unwrap_or_else(|_| {
        // Unreadable: keep it aside instead of overwriting it with an empty one.
        let _ = std::fs::rename(&p, p.with_extension("json.bad"));
        Vec::new()
    })
}

fn save_changes(c: &[Change]) {
    let Some(p) = log_path() else { return };
    if let Some(d) = p.parent() {
        let _ = std::fs::create_dir_all(d);
    }
    if let Ok(json) = serde_json::to_vec_pretty(c) {
        // Write next to it and swap, so a crash can't leave half a file.
        let tmp = p.with_extension("json.new");
        if std::fs::write(&tmp, json).is_ok() && std::fs::rename(&tmp, &p).is_err() {
            let _ = std::fs::remove_file(&tmp);
        }
    }
}

const LOG_KEEP: usize = 400;

/// Keeps the history a sensible size without ever dropping something that
/// can still be undone: the oldest finished entries go first.
fn trim_log(log: &mut Vec<Change>) {
    let mut extra = log.len().saturating_sub(LOG_KEEP);
    log.retain(|c| {
        let done = c.undone || c.toggle.is_none();
        if extra > 0 && done {
            extra -= 1;
            return false;
        }
        true
    });
}

/// Services the user switched here, so they stay listed after going manual.
pub fn changed_services() -> HashSet<String> {
    changes()
        .into_iter()
        .filter_map(|c| match c.toggle {
            Some(Toggle::Service { name, .. }) => Some(name.to_lowercase()),
            _ => None,
        })
        .collect()
}

fn now() -> u64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0)
}

#[derive(Serialize, Deserialize, Clone, Debug, Default)]
pub struct RestoreState {
    /// Unix seconds of the last restore point WhatsInside made.
    pub last: u64,
    pub error: Option<String>,
}

fn restore_path() -> Option<PathBuf> {
    data_dir().map(|d| d.join("restore.json"))
}

pub fn restore_state() -> RestoreState {
    restore_path()
        .and_then(|p| std::fs::read(p).ok())
        .and_then(|b| serde_json::from_slice(&b).ok())
        .unwrap_or_default()
}

fn save_restore_state(s: &RestoreState) {
    if let Some(p) = restore_path() {
        if let Some(d) = p.parent() {
            let _ = std::fs::create_dir_all(d);
        }
        let _ = std::fs::write(p, serde_json::to_vec(s).unwrap_or_default());
    }
}

/// Like `apply`, but first makes a restore point when `restore` is on, the
/// batch changes settings, and the last one is older than a day.
pub fn apply_with(actions: Vec<Action>, restore: bool, run: Option<String>) -> Vec<Outcome> {
    let changes_settings = actions
        .iter()
        .any(|a| matches!(a, Action::Startup { .. } | Action::Program { .. } | Action::Leftover { .. } | Action::Repair { .. }) && !matches!(a, Action::Repair { what } if what == "dns"));
    let due = now().saturating_sub(restore_state().last) > 86_400;
    if !(restore && changes_settings && due) {
        return apply(actions, run);
    }
    let mut all = vec![Action::RestorePoint];
    all.extend(actions);
    let mut out = apply(all, run);
    let rp = out.remove(0);
    let mut st = restore_state();
    if rp.ok {
        st.last = now();
        st.error = None;
    } else {
        st.error = rp.error;
    }
    save_restore_state(&st);
    out
}

/// Applies actions and writes what worked into the history.
pub fn apply(actions: Vec<Action>, run: Option<String>) -> Vec<Outcome> {
    // Remember how settings look now, before anything changes.
    let before: Vec<Option<Vec<tweaks::Prev>>> = actions
        .iter()
        .map(|a| match a {
            Action::Startup { toggle: Toggle::Tweak { key }, .. } => tweaks::find(key).map(tweaks::capture),
            _ => None,
        })
        .collect();
    let out = execute(&actions);
    let mut log = changes();
    for ((a, o), prev) in actions.iter().zip(&out).zip(before) {
        if !o.ok {
            continue;
        }
        if matches!(a, Action::RestorePoint) {
            let mut st = restore_state();
            st.last = now();
            st.error = None;
            save_restore_state(&st);
        }
        if let Some(c) = log_entry(a, o) {
            log.push(Change { prev, run: run.clone(), ..c });
        }
    }
    trim_log(&mut log);
    save_changes(&log);
    out
}

/// How an action shows up in the history. None = not worth a line.
fn log_entry(a: &Action, o: &Outcome) -> Option<Change> {
    let freed = |text: &str| o.freed.map(|f| format!("{text} {}", human(f)));
    Some(match a {
        Action::Startup { id, name, toggle, enable } => Change { toggle: Some(toggle.clone()), enabled: *enable, ..Change::new(id.clone(), name.clone()) },
        Action::Kill { pid, exe } => Change::new(format!("kill:{pid}"), exe.clone()),
        Action::Uninstall { full, name } => Change::new(format!("appx:{}", full.split('_').next().unwrap_or(full)), name.clone()),
        Action::Clean { path, label } => Change { detail: freed("Uvoľnené"), ..Change::new(format!("clean:{}", path.to_lowercase()), label.clone()) },
        Action::Trash { path, label, permanent } => Change {
            detail: freed(if *permanent { "Zmazané natrvalo ·" } else { "Do Koša ·" }),
            ..Change::new(format!("trash:{}", path.to_lowercase()), label.clone())
        },
        Action::Move { path, dest, label } => Change { detail: Some(format!("Presunuté do {dest}")), ..Change::new(format!("move:{}", path.to_lowercase()), label.clone()) },
        Action::EmptyBin => Change { detail: freed("Vysypaný · uvoľnené"), ..Change::new("bin".into(), "Kôš".into()) },
        Action::RestorePoint => Change { enabled: true, detail: Some("Vytvorený pred zmenami".into()), ..Change::new("restore".into(), "Bod obnovenia systému".into()) },
        Action::Winget { id, name, install } => Change {
            enabled: *install,
            detail: Some(if *install { "Nainštalované cez winget" } else { "Odinštalované" }.into()),
            ..Change::new(format!("winget:{id}"), name.clone())
        },
        Action::Upgrade { id, name } => Change { enabled: true, detail: Some("Aktualizované cez winget".into()), ..Change::new(format!("winget:{id}"), name.clone()) },
        Action::Program { id, name, .. } => Change { detail: Some("Odinštalované".into()), ..Change::new(format!("program:{}", id.to_lowercase()), name.clone()) },
        Action::Leftover { item } => Change { detail: o.note.clone().or_else(|| freed("Zvyšok odstránený ·")), ..Change::new(format!("left:{}", item.path.to_lowercase()), item.title.clone()) },
        Action::Trim => Change { enabled: true, detail: Some("Hotovo".into()), ..Change::new("care:trim".into(), "TRIM diskov".into()) },
        Action::RemoveWindowsOld => Change { detail: freed("Uvoľnené"), ..Change::new("clean:windows.old".into(), "Stará verzia Windowsu".into()) },
        Action::Repair { what } => Change { enabled: true, detail: o.note.clone(), ..Change::new(format!("care:{what}"), crate::care::repair_name(what).into()) },
        Action::Launch { .. } | Action::RestartExplorer | Action::EnableProtection | Action::Revert { .. } => return None,
    })
}

fn outcome(r: Result<Done, String>, elevated: bool) -> Outcome {
    match r {
        Ok(d) => Outcome { ok: true, error: None, elevated, freed: d.freed, note: d.note },
        Err(e) => Outcome { ok: false, error: Some(e), elevated, freed: None, note: None },
    }
}

/// Runs actions: as the user where possible, the rest in one UAC prompt.
fn execute(actions: &[Action]) -> Vec<Outcome> {
    let elevated_now = platform::is_admin();
    let mut out = vec![Outcome::default(); actions.len()];
    let mut later = Vec::new();
    let total = actions.len();
    let mut done = 0;
    set_progress(0, total, None);
    for (i, a) in actions.iter().enumerate() {
        if !elevated_now && always_admin(a) {
            later.push(i);
            continue;
        }
        set_progress(done, total, label(a));
        out[i] = outcome(platform::apply_one(a), false);
        done += 1;
        set_progress(done, total, None);
        // Only setting changes are worth a UAC retry.
        if !out[i].ok && !elevated_now && matches!(a, Action::Startup { .. } | Action::Revert { .. }) {
            later.push(i);
        }
    }
    if !later.is_empty() {
        let batch: Vec<Action> = later.iter().map(|&i| actions[i].clone()).collect();
        match platform::run_elevated(&batch, done, total) {
            Ok(res) => {
                for (k, &i) in later.iter().enumerate() {
                    out[i] = res.get(k).cloned().unwrap_or(Outcome { error: Some("Bez odpovede.".into()), ..Default::default() });
                    out[i].elevated = true;
                }
            }
            Err(e) => {
                for &i in &later {
                    out[i].error = Some(e.clone());
                }
            }
        }
        // Some installers refuse to run as admin: those get a second try as the user.
        for &i in &later {
            if matches!(actions[i], Action::Upgrade { .. }) && out[i].error.as_deref().is_some_and(|e| e.contains(crate::setup::NOT_AS_ADMIN)) {
                out[i] = outcome(platform::apply_one(&actions[i]), false);
            }
        }
    }
    out
}

/// The action that takes a logged change back, if there is one.
fn inverse(c: &Change) -> Option<Action> {
    let toggle = c.toggle.clone()?;
    Some(match (&toggle, &c.prev) {
        (Toggle::Tweak { key }, Some(prev)) => Action::Revert { id: c.id.clone(), name: c.name.clone(), key: key.clone(), prev: prev.clone() },
        _ => Action::Startup { id: c.id.clone(), name: c.name.clone(), toggle, enable: !c.enabled },
    })
}

/// Reverts one logged change.
pub fn undo(index: usize) -> Result<(), String> {
    let log = changes();
    let c = log.get(index).ok_or("Táto zmena už neexistuje.")?;
    if c.undone {
        return Err("Táto zmena už bola vrátená.".into());
    }
    let a = inverse(c).ok_or("Toto sa vrátiť nedá.")?;
    let r = execute(&[a]).into_iter().next().unwrap_or_default();
    if !r.ok {
        return Err(r.error.unwrap_or_else(|| "Nepodarilo sa.".into()));
    }
    mark_undone(&[(c.at, c.id.clone())]);
    Ok(())
}

fn mark_undone(which: &[(u64, String)]) {
    let mut log = changes();
    for c in &mut log {
        if which.iter().any(|(at, id)| *at == c.at && *id == c.id) {
            c.undone = true;
        }
    }
    save_changes(&log);
}

/// Changes of one run that can still be taken back: not undone, and nobody
/// changed the same thing again later.
fn undoable(log: &[Change], run: &str) -> Vec<usize> {
    (0..log.len())
        .rev()
        .filter(|&i| {
            let c = &log[i];
            c.run.as_deref() == Some(run) && !c.undone && c.toggle.is_some() && !log[i + 1..].iter().any(|l| l.id == c.id && !l.undone)
        })
        .collect()
}

/// Reverts everything one optimization changed. Returns (reverted, failed, error).
pub fn undo_run(run: &str) -> (usize, usize, Option<String>) {
    let log = changes();
    let idx = undoable(&log, run);
    let acts: Vec<Action> = idx.iter().filter_map(|&i| inverse(&log[i])).collect();
    let res = execute(&acts);
    let ok: Vec<(u64, String)> = idx.iter().zip(&res).filter(|(_, r)| r.ok).map(|(&i, _)| (log[i].at, log[i].id.clone())).collect();
    let error = res.iter().find_map(|r| r.error.clone());
    mark_undone(&ok);
    (ok.len(), res.len() - ok.len(), error)
}

/// Entry point of the elevated copy: `whatsinside.exe --apply in.json out.json sha256`.
/// The hash came with the UAC prompt; if the file changed in the meantime,
/// somebody else wrote it and nothing runs.
pub fn run_batch(input: &str, output: &str, sha: &str) {
    let bytes = std::fs::read(input).unwrap_or_default();
    let progress = format!("{output}.progress");
    let res: Vec<Outcome> = if crate::update::sha256_hex(&bytes) != sha {
        vec![Outcome { error: Some("Zoznam zmien sa pred potvrdením zmenil, nič som nespustil. Skús to znova.".into()), ..Default::default() }; 1]
    } else {
        let actions: Vec<Action> = serde_json::from_slice(&bytes).unwrap_or_default();
        let total = actions.len();
        actions
            .iter()
            .enumerate()
            .map(|(k, a)| {
                let p = Progress { done: k, total, current: label(a) };
                let _ = std::fs::write(&progress, serde_json::to_vec(&p).unwrap_or_default());
                outcome(platform::apply_one(a), true)
            })
            .collect()
    };
    let _ = std::fs::remove_file(&progress);
    // Must be a new file: never write through something planted at that name.
    if let Ok(mut f) = std::fs::OpenOptions::new().write(true).create_new(true).open(output) {
        let _ = std::io::Write::write_all(&mut f, &serde_json::to_vec(&res).unwrap_or_default());
    }
}

#[cfg(windows)]
mod platform {
    use super::{commands_for, Action, Done, Outcome};
    use crate::tweaks::{self, Cmd, Step};
    use crate::catalog;
    use std::os::windows::process::CommandExt;
    use windows::core::PCWSTR;
    use windows::Win32::Foundation::CloseHandle;
    use windows::Win32::System::Threading::{
        OpenProcess, QueryFullProcessImageNameW, TerminateProcess, WaitForSingleObject,
        INFINITE, PROCESS_NAME_WIN32, PROCESS_QUERY_LIMITED_INFORMATION, PROCESS_TERMINATE,
    };
    use windows::Win32::UI::Shell::{
        IsUserAnAdmin, ShellExecuteExW, SEE_MASK_NOCLOSEPROCESS, SHELLEXECUTEINFOW,
    };

    const CREATE_NO_WINDOW: u32 = 0x0800_0000;

    pub fn is_admin() -> bool {
        unsafe { IsUserAnAdmin().as_bool() }
    }

    fn wide(s: &str) -> Vec<u16> {
        s.encode_utf16().chain(std::iter::once(0)).collect()
    }

    pub fn apply_one(a: &Action) -> Result<Done, String> {
        let freed = |f: u64| Done { freed: Some(f), note: None };
        match a {
            Action::Clean { path, .. } => crate::storage::clean_contents(path).map(freed),
            Action::Trash { path, permanent, .. } => crate::files::trash(path, *permanent).map(freed),
            Action::Move { path, dest, .. } => crate::files::move_to(path, dest).map(|_| Done::default()),
            Action::EmptyBin => empty_bin().map(freed),
            Action::RemoveWindowsOld => crate::care::remove_windows_old().map(freed),
            Action::RestorePoint => crate::deep::create_restore_point().map(|_| Done::default()),
            Action::EnableProtection => crate::deep::enable_protection().map(|_| Done::default()),
            Action::Trim => crate::care::trim().map(|_| Done::default()),
            Action::Repair { what } => crate::care::repair(what).map(|n| Done { freed: None, note: Some(n) }),
            Action::Program { id, quiet, .. } => crate::programs::uninstall(id, *quiet).map(|_| Done::default()),
            Action::Leftover { item } => crate::leftovers::remove(item),
            Action::Upgrade { id, .. } => crate::setup::upgrade(id).map(|_| Done::default()),
            other => apply_plain(other).map(|_| Done::default()),
        }
    }

    /// Empties the Recycle Bin on all drives. Returns how much it held.
    fn empty_bin() -> Result<u64, String> {
        let script = "$s=0; try { $s=((New-Object -ComObject Shell.Application).NameSpace(10).Items() | Measure-Object -Property Size -Sum).Sum } catch {}; Clear-RecycleBin -Force -ErrorAction SilentlyContinue; [int64]$s";
        let o = std::process::Command::new("powershell")
            .args(["-NoProfile", "-NonInteractive", "-Command", script])
            .creation_flags(CREATE_NO_WINDOW)
            .output()
            .map_err(|e| e.to_string())?;
        Ok(String::from_utf8_lossy(&o.stdout).trim().parse().unwrap_or(0))
    }

    fn apply_plain(a: &Action) -> Result<(), String> {
        match a {
            Action::Startup { toggle, enable, .. } => {
                let cmds = commands_for(toggle, *enable);
                if cmds.is_empty() {
                    return Err("Neznáma zmena.".into());
                }
                cmds.iter().try_for_each(run_cmd)
            }
            Action::Revert { key, prev, .. } => {
                let t = tweaks::find(key).ok_or("Neznáma zmena.")?;
                for s in tweaks::revert_steps(t, prev) {
                    match s {
                        Step::Write { key, name, raw } => crate::regw::write_raw(key, name, &raw)?,
                        Step::Run(c) => run_cmd(&c)?,
                    }
                }
                Ok(())
            }
            Action::Kill { pid, exe } => kill(*pid, exe),
            Action::Launch { path } => launch(path),
            Action::Uninstall { full, .. } => crate::appx::uninstall(full),
            Action::Winget { id, install, .. } => {
                if !crate::setup::valid_id(id) {
                    return Err("Tento balík nie je v zozname.".into());
                }
                crate::setup::run(id, *install)
            }
            Action::RestartExplorer => {
                let _ = std::process::Command::new("taskkill")
                    .args(["/F", "/IM", "explorer.exe"])
                    .creation_flags(CREATE_NO_WINDOW)
                    .output();
                std::thread::sleep(std::time::Duration::from_millis(600));
                let windir = std::env::var("SystemRoot").unwrap_or_else(|_| r"C:\Windows".into());
                std::process::Command::new(std::path::Path::new(&windir).join("explorer.exe"))
                    .spawn()
                    .map(|_| ())
                    .map_err(|e| e.to_string())
            }
            _ => Err("Nečakaná akcia.".into()),
        }
    }

    /// One command of a setting change.
    fn run_cmd(c: &Cmd) -> Result<(), String> {
        // Registry changes go through the API (reg.exe is blocked for some keys).
        if c.exe == "regfield" {
            return crate::regw::set_field(&c.args[0], &c.args[1], &c.args[2], &c.args[3]);
        }
        if c.exe == "reg" {
            if let Some(op) = crate::regw::parse(&c.args) {
                return match crate::regw::run(&op) {
                    Err(_) if c.ignore_err => Ok(()),
                    r => r,
                };
            }
        }
        let o = std::process::Command::new(c.exe)
            .args(&c.args)
            .creation_flags(CREATE_NO_WINDOW)
            .output()
            .map_err(|e| e.to_string())?;
        if !o.status.success() && !c.ignore_err {
            let msg = crate::autostart::decode(&o.stderr);
            let msg = if msg.trim().is_empty() { crate::autostart::decode(&o.stdout) } else { msg };
            return Err(msg.trim().lines().last().unwrap_or("Nepodarilo sa.").to_string());
        }
        Ok(())
    }

    fn launch(path: &str) -> Result<(), String> {
        let p = std::path::Path::new(path);
        if !p.is_file() || !path.to_lowercase().ends_with(".exe") || catalog::is_windows_path(path) {
            return Err("Tento program sa nedá spustiť.".into());
        }
        std::process::Command::new(p)
            .current_dir(p.parent().unwrap_or(p))
            .spawn()
            .map(|_| ())
            .map_err(|e| e.to_string())
    }

    fn kill(pid: u32, exe: &str) -> Result<(), String> {
        if pid <= 4 || pid == std::process::id() {
            return Err("Toto je súčasť Windowsu, tú neukončím.".into());
        }
        unsafe {
            // Make sure the PID still belongs to the same exe.
            let q = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid)
                .map_err(|_| "Proces už nebeží alebo k nemu nemám prístup.".to_string())?;
            let mut buf = [0u16; 1024];
            let mut len = buf.len() as u32;
            let same = QueryFullProcessImageNameW(
                q,
                PROCESS_NAME_WIN32,
                windows::core::PWSTR(buf.as_mut_ptr()),
                &mut len,
            )
            .is_ok()
                && String::from_utf16_lossy(&buf[..len as usize])
                    .to_lowercase()
                    .ends_with(&exe.to_lowercase());
            let _ = CloseHandle(q);
            if !same {
                return Err("Proces sa medzitým zmenil, obnov zoznam.".into());
            }
            if catalog::is_windows_process(exe, Some(&String::from_utf16_lossy(&buf[..len as usize]))) {
                return Err("Toto je súčasť Windowsu, tú neukončím.".into());
            }
            let h = OpenProcess(PROCESS_TERMINATE, false, pid)
                .map_err(|_| "Nemám oprávnenie ho ukončiť (beží ako správca).".to_string())?;
            let r = TerminateProcess(h, 1);
            let _ = CloseHandle(h);
            r.map_err(|e| e.message().to_string())
        }
    }

    /// Runs this exe again as admin (one UAC prompt) and waits for it.
    pub fn run_self_elevated(params: &str) -> Result<u32, String> {
        let exe = std::env::current_exe().map_err(|e| e.to_string())?;
        let (verb, file, params) = (wide("runas"), wide(&exe.to_string_lossy()), wide(params));
        unsafe {
            let mut info = SHELLEXECUTEINFOW {
                cbSize: std::mem::size_of::<SHELLEXECUTEINFOW>() as u32,
                fMask: SEE_MASK_NOCLOSEPROCESS,
                lpVerb: PCWSTR(verb.as_ptr()),
                lpFile: PCWSTR(file.as_ptr()),
                lpParameters: PCWSTR(params.as_ptr()),
                nShow: 0,
                ..Default::default()
            };
            if ShellExecuteExW(&mut info).is_err() {
                return Err("Potrebujem povolenie správcu. Okno UAC bolo zrušené.".into());
            }
            let mut code = 0u32;
            if !info.hProcess.is_invalid() {
                WaitForSingleObject(info.hProcess, INFINITE);
                let _ = windows::Win32::System::Threading::GetExitCodeProcess(info.hProcess, &mut code);
                let _ = CloseHandle(info.hProcess);
            }
            Ok(code)
        }
    }

    pub fn run_elevated(batch: &[Action], base: usize, total: usize) -> Result<Vec<Outcome>, String> {
        let dir = std::env::temp_dir();
        let tag = format!("{}-{}", std::process::id(), super::now());
        let input = dir.join(format!("whatsinside-apply-{tag}.json"));
        let output = dir.join(format!("whatsinside-result-{tag}.json"));
        let bytes = serde_json::to_vec(batch).map_err(|e| e.to_string())?;
        let sha = crate::update::sha256_hex(&bytes);
        std::fs::write(&input, bytes).map_err(|e| e.to_string())?;
        // The hash travels on the command line: %TEMP% is writable by any
        // program, the elevated copy must run exactly what we wrote.
        let params = format!(
            "--apply \"{}\" \"{}\" {sha}",
            input.to_string_lossy(),
            output.to_string_lossy()
        );
        // The elevated copy writes how far it got; mirror that into our progress.
        let stop = std::sync::Arc::new(std::sync::atomic::AtomicBool::new(false));
        let watcher = {
            let stop = stop.clone();
            let file = std::path::PathBuf::from(format!("{}.progress", output.to_string_lossy()));
            std::thread::spawn(move || {
                while !stop.load(std::sync::atomic::Ordering::Relaxed) {
                    if let Some(p) = std::fs::read(&file).ok().and_then(|b| serde_json::from_slice::<super::Progress>(&b).ok()) {
                        super::set_progress(base + p.done, total, p.current);
                    }
                    std::thread::sleep(std::time::Duration::from_millis(400));
                }
            })
        };
        let ran = run_self_elevated(&params);
        stop.store(true, std::sync::atomic::Ordering::Relaxed);
        let _ = watcher.join();
        super::set_progress(total, total, None);
        if let Err(e) = ran {
            let _ = std::fs::remove_file(&input);
            return Err(e);
        }
        let res = std::fs::read(&output)
            .ok()
            .and_then(|b| serde_json::from_slice::<Vec<Outcome>>(&b).ok())
            .ok_or_else(|| "Zmena s právami správcu nevrátila výsledok.".to_string())
            .and_then(|r| match r.as_slice() {
                [one] if batch.len() != 1 => Err(one.error.clone().unwrap_or_default()),
                _ => Ok(r),
            });
        let _ = std::fs::remove_file(&input);
        let _ = std::fs::remove_file(&output);
        res
    }
}

#[cfg(not(windows))]
mod platform {
    use super::{Action, Outcome};
    pub fn is_admin() -> bool {
        false
    }
    pub fn apply_one(_: &Action) -> Result<super::Done, String> {
        Err("Len na Windows.".into())
    }
    pub fn run_elevated(_: &[Action], _: usize, _: usize) -> Result<Vec<Outcome>, String> {
        Err("Len na Windows.".into())
    }
    pub fn run_self_elevated(_: &str) -> Result<u32, String> {
        Err("Len na Windows.".into())
    }
}

pub use platform::{is_admin, run_self_elevated};

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn builds_the_same_commands_task_manager_would() {
        let c = commands_for(
            &Toggle::Approved {
                hive: "HKCU".into(),
                key: r"Software\Microsoft\Windows\CurrentVersion\Explorer\StartupApproved\Run".into(),
                name: "Discord".into(),
            },
            false,
        );
        assert_eq!(c[0].exe, "reg");
        assert_eq!(c[0].args[3], "Discord");
        assert_eq!(c[0].args[7], "030000000000000000000000");

        let c = commands_for(&Toggle::Service { name: "edgeupdate".into(), on: "delayed-auto".into() }, false);
        assert_eq!((c[0].exe, c[0].args.join(" ").as_str()), ("sc", "config edgeupdate start= demand"));
        let c = commands_for(&Toggle::Service { name: "edgeupdate".into(), on: "delayed-auto".into() }, true);
        assert_eq!(c[0].args[3], "delayed-auto");

        let c = commands_for(&Toggle::Task { path: r"\MSI\LEDKeeper".into() }, true);
        assert_eq!((c[0].exe, c[0].args.join(" ").as_str()), ("schtasks", r"/Change /TN \MSI\LEDKeeper /ENABLE"));

        let c = commands_for(&Toggle::Tweak { key: "game_dvr".into() }, true);
        assert_eq!(c.len(), 2);
        assert!(commands_for(&Toggle::Tweak { key: "nope".into() }, true).is_empty());
        assert!(always_admin(&Action::Startup { id: String::new(), name: String::new(), toggle: Toggle::Tweak { key: "hags".into() }, enable: true }));
    }

    #[test]
    fn history_never_loses_what_can_be_undone() {
        let tw = |i: usize, undone: bool| Change { toggle: Some(Toggle::Tweak { key: "tips".into() }), undone, ..Change::new(format!("t{i}"), String::new()) };
        let mut log: Vec<Change> = (0..LOG_KEEP).map(|i| tw(i, i % 2 == 0)).collect();
        log.extend((0..50).map(|i| Change::new(format!("kill:{i}"), String::new())));
        trim_log(&mut log);
        assert_eq!(log.len(), LOG_KEEP);
        assert_eq!(log.iter().filter(|c| c.toggle.is_some() && !c.undone).count(), LOG_KEEP / 2);
        // Everything still undoable: nothing is dropped even over the limit.
        let mut log: Vec<Change> = (0..LOG_KEEP + 30).map(|i| tw(i, false)).collect();
        trim_log(&mut log);
        assert_eq!(log.len(), LOG_KEEP + 30);
    }

    #[test]
    fn a_run_is_undone_as_a_whole() {
        let mk = |id: &str, run: Option<&str>| Change {
            toggle: Some(Toggle::Tweak { key: id.into() }),
            enabled: true,
            run: run.map(String::from),
            prev: Some(vec![tweaks::Prev::default()]),
            ..Change::new(id.into(), String::new())
        };
        let mut log = vec![mk("tips", Some("r1")), mk("ad_id", Some("r1")), Change { run: Some("r1".into()), ..Change::new("clean:x".into(), String::new()) }, mk("ad_id", None), mk("file_ext", Some("r2"))];
        // ad_id was changed again by hand afterwards, so the run leaves it alone.
        assert_eq!(undoable(&log, "r1"), [0]);
        assert!(matches!(inverse(&log[0]), Some(Action::Revert { ref key, .. }) if key == "tips"));
        assert!(inverse(&log[2]).is_none());
        log[0].undone = true;
        assert!(undoable(&log, "r1").is_empty());
        // Entries from older versions have no `prev`: undo falls back to the switch.
        let old = Change { prev: None, ..mk("tips", None) };
        assert!(matches!(inverse(&old), Some(Action::Startup { enable: false, .. })));
    }

    #[test]
    fn a_changed_batch_does_not_run() {
        let dir = std::env::temp_dir();
        let (i, o) = (dir.join(format!("wi-b-{}.json", std::process::id())), dir.join(format!("wi-o-{}.json", std::process::id())));
        let _ = std::fs::remove_file(&o);
        std::fs::write(&i, b"[]").unwrap();
        run_batch(&i.to_string_lossy(), &o.to_string_lossy(), "0000");
        let r: Vec<Outcome> = serde_json::from_slice(&std::fs::read(&o).unwrap()).unwrap();
        assert!(r.len() == 1 && !r[0].ok);
        let _ = std::fs::remove_file(&o);
        run_batch(&i.to_string_lossy(), &o.to_string_lossy(), &crate::update::sha256_hex(b"[]"));
        assert_eq!(std::fs::read(&o).unwrap(), b"[]");
        let _ = (std::fs::remove_file(&i), std::fs::remove_file(&o));
    }

    #[test]
    fn formats_freed_space() {
        assert_eq!(human(512), "512 B");
        assert_eq!(human(1536), "1,5 KB");
        assert_eq!(human(12_884_901_888), "12,0 GB");
        assert!(always_admin(&Action::Clean { path: r"C:\Windows\SoftwareDistribution\Download".into(), label: String::new() }));
    }

    #[test]
    fn actions_round_trip_through_json() {
        let json = r#"[{"op":"startup","id":"task:\\msi\\x","name":"X","toggle":{"t":"task","path":"\\MSI\\X"},"enable":false},{"op":"kill","pid":42,"exe":"steam.exe"},{"op":"startup","id":"tweak:tips","name":"Tipy","toggle":{"t":"tweak","key":"tips"},"enable":true}]"#;
        let a: Vec<Action> = serde_json::from_str(json).unwrap();
        assert_eq!(a.len(), 3);
        // Old log entries (before kills were logged) still load.
        let old: Change = serde_json::from_str(r#"{"at":1,"id":"x","name":"X","toggle":{"t":"task","path":"\\X"},"enabled":false}"#).unwrap();
        assert!(old.toggle.is_some() && !old.undone);
        assert!(always_admin(&Action::Startup { id: String::new(), name: String::new(), toggle: Toggle::Service { name: "x".into(), on: "auto".into() }, enable: true }));
        assert!(!always_admin(&a[0]));
    }
}
