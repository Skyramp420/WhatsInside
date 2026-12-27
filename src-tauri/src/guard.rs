//! Optional watch over what starts on this PC. Off unless the user turns
//! it on, because otherwise WhatsInside runs nothing in the background.
//!
//! Once a minute it looks at programs that weren't running before and
//! speaks up only when one looks clearly dangerous (`risk::level` "high").
//! Every ten minutes it checks whether something new was added to startup.
//! It never stops or deletes anything by itself.

use serde::{Deserialize, Serialize};
use std::collections::HashSet;
use std::sync::atomic::{AtomicBool, Ordering::Relaxed};

#[derive(Serialize, Deserialize, Clone, Debug, Default, PartialEq, Eq)]
#[serde(default)]
pub struct Settings {
    pub on: bool,
    /// Start with Windows, in the tray, without opening the window.
    pub with_windows: bool,
}

#[derive(Serialize, Clone, Debug, PartialEq, Eq)]
pub struct Alert {
    /// "process" or "startup"
    pub kind: &'static str,
    pub title: String,
    pub text: String,
}

static ON: AtomicBool = AtomicBool::new(false);
static RUNNING: AtomicBool = AtomicBool::new(false);

fn file() -> Option<std::path::PathBuf> {
    Some(std::path::PathBuf::from(std::env::var("LOCALAPPDATA").ok()?).join("WhatsInside").join("guard.json"))
}

pub fn settings() -> Settings {
    file().and_then(|f| std::fs::read(f).ok()).and_then(|b| serde_json::from_slice(&b).ok()).unwrap_or_default()
}

pub fn active() -> bool {
    ON.load(Relaxed)
}

pub fn save(s: &Settings) -> Result<(), String> {
    let f = file().ok_or("Chýba priečinok používateľa.")?;
    if let Some(d) = f.parent() {
        std::fs::create_dir_all(d).map_err(|e| e.to_string())?;
    }
    std::fs::write(f, serde_json::to_vec(s).unwrap_or_default()).map_err(|e| e.to_string())?;
    run_key(s.on && s.with_windows)
}

/// Startup entries that weren't there last time: (id, name).
pub fn new_startup(before: &HashSet<String>, now: &[(String, String)]) -> Vec<String> {
    now.iter().filter(|(id, _)| !before.contains(id)).map(|(_, n)| n.clone()).collect()
}

fn startup_ids() -> (Vec<crate::autostart::Item>, Vec<(String, String)>) {
    let items = crate::autostart::list(&Default::default());
    let ids = items
        .iter()
        .filter(|i| i.enabled && i.verdict != crate::catalog::Verdict::System)
        // RunOnce entries come and go with every installer.
        .filter(|i| i.kind != "runonce" && i.app != Some("WhatsInside"))
        .map(|i| (i.id.clone(), i.app.map(String::from).unwrap_or_else(|| i.name.clone())))
        .collect();
    (items, ids)
}

pub fn stop() {
    ON.store(false, Relaxed);
}

pub fn start(on_alert: impl Fn(Alert) + Send + 'static) {
    ON.store(true, Relaxed);
    if RUNNING.swap(true, Relaxed) {
        return;
    }
    std::thread::spawn(move || {
        let (mut items, ids) = startup_ids();
        let mut known: HashSet<String> = ids.into_iter().map(|x| x.0).collect();
        // What already runs is shown in Procesy, alerts are about what's new.
        let mut seen: HashSet<String> = crate::procs::paths().into_iter().filter_map(|p| p.2).map(|p| p.to_lowercase()).collect();
        let mut minute = 0u32;
        loop {
            for _ in 0..30 {
                std::thread::sleep(std::time::Duration::from_secs(2));
                if !active() {
                    RUNNING.store(false, Relaxed);
                    return;
                }
            }
            minute += 1;
            let fresh: HashSet<String> = crate::procs::paths().into_iter().filter_map(|p| p.2).map(|p| p.to_lowercase()).filter(|p| !seen.contains(p)).collect();
            if !fresh.is_empty() {
                for c in crate::risk::check(&items, Some(&|p: &str| fresh.contains(&p.to_lowercase()))).into_iter().filter(|c| c.level == "high") {
                    on_alert(Alert {
                        kind: "process",
                        title: format!("Podozrivý program: {}", c.exe),
                        text: format!("{} Otvor WhatsInside a preskenuj ho Defenderom.", c.reasons.first().map(|r| r.text.as_str()).unwrap_or("")),
                    });
                }
                seen.extend(fresh);
            }
            if minute % 10 == 0 {
                let (i, ids) = startup_ids();
                items = i;
                let new = new_startup(&known, &ids);
                if !new.is_empty() {
                    on_alert(Alert { kind: "startup", title: "Niečo nové sa spúšťa s Windowsom".into(), text: format!("Pribudlo: {}. V Po spustení to vieš vypnúť.", new.join(", ")) });
                }
                known.extend(ids.into_iter().map(|x| x.0));
            }
        }
    });
}

#[cfg(windows)]
fn run_key(on: bool) -> Result<(), String> {
    use winreg::enums::{HKEY_CURRENT_USER, KEY_SET_VALUE};
    let k = winreg::RegKey::predef(HKEY_CURRENT_USER).open_subkey_with_flags(r"Software\Microsoft\Windows\CurrentVersion\Run", KEY_SET_VALUE).map_err(|e| e.to_string())?;
    if on {
        let exe = std::env::current_exe().map_err(|e| e.to_string())?;
        k.set_value("WhatsInside", &format!("\"{}\" --guard", exe.to_string_lossy())).map_err(|e| e.to_string())
    } else {
        match k.delete_value("WhatsInside") {
            Err(e) if e.kind() != std::io::ErrorKind::NotFound => Err(e.to_string()),
            _ => Ok(()),
        }
    }
}

#[cfg(not(windows))]
fn run_key(_: bool) -> Result<(), String> {
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn notices_only_new_startup_entries() {
        let before: HashSet<String> = ["run:a".to_string()].into();
        let now = [("run:a".to_string(), "A".to_string()), ("task:b".to_string(), "B".to_string())];
        assert_eq!(new_startup(&before, &now), ["B"]);
        assert_eq!(serde_json::from_str::<Settings>("{}").unwrap(), Settings::default());
        assert!(!Settings::default().on);
    }
}
