//! Installed programs: what is there, how big it is, when it was last
//! opened, and uninstalling it with its own uninstaller.
//!
//! The list comes from the same registry keys Windows Settings uses. The
//! uninstall command is always read again from the registry right before it
//! runs, so nothing the UI sends can turn into a command.

use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::path::Path;

#[derive(Serialize, Deserialize, Clone, Debug, Default, PartialEq, Eq)]
#[serde(default)]
pub struct Program {
    /// "HKLM64|Key", "HKLM32|Key" or "HKCU|Key"
    pub id: String,
    pub name: String,
    pub publisher: String,
    pub version: String,
    /// Install folder, when known.
    pub dir: Option<String>,
    pub icon: Option<String>,
    /// Bytes; 0 = unknown.
    pub size: u64,
    /// "YYYYMMDD" as Windows stores it.
    pub installed: Option<String>,
    /// "msi", "inno", "nsis", "steam", "other"
    pub kind: String,
    /// Can be removed without clicking through its windows.
    pub quiet: bool,
    /// Unix seconds of the last start we know about.
    pub last_used: Option<i64>,
    /// How often it was started from the desktop or Start.
    pub runs: u32,
    /// "app", "game", "runtime" (other programs need it), "driver"
    pub role: String,
    /// Its uninstaller is gone, only the entry is left.
    pub broken: bool,
}

/// Raw values of one uninstall entry.
#[derive(Default, Clone, Debug)]
pub struct Entry {
    pub id: String,
    pub vals: HashMap<String, String>,
}

impl Entry {
    fn get(&self, k: &str) -> &str {
        self.vals.get(&k.to_lowercase()).map(|s| s.trim()).unwrap_or("")
    }
    fn key(&self) -> &str {
        self.id.split_once('|').map(|x| x.1).unwrap_or("")
    }
}

/// Splits an uninstall command into the program and its arguments. Vendors
/// often forget quotes around paths with spaces, `exists` settles those.
pub fn split_command(cmd: &str, exists: impl Fn(&str) -> bool) -> Option<(String, String)> {
    let cmd = cmd.trim();
    if let Some(rest) = cmd.strip_prefix('"') {
        let (exe, args) = rest.split_once('"')?;
        return (!exe.is_empty()).then(|| (exe.to_string(), args.trim().to_string()));
    }
    let lower = cmd.to_lowercase();
    if lower.starts_with("msiexec") || lower.starts_with("rundll32") {
        let (exe, args) = cmd.split_once(' ').unwrap_or((cmd, ""));
        return Some((exe.to_string(), args.trim().to_string()));
    }
    let ends: Vec<usize> = lower.match_indices(".exe").map(|(i, _)| i + 4).filter(|&i| cmd.is_char_boundary(i) && (i == cmd.len() || cmd[i..].starts_with([' ', '/']))).collect();
    let cut = ends.iter().copied().find(|&i| exists(&cmd[..i])).or(ends.first().copied())?;
    Some((cmd[..cut].to_string(), cmd[cut..].trim().to_string()))
}

fn msi_guid(s: &str) -> Option<&str> {
    let a = s.find('{')?;
    let g = s.get(a..a + 38)?;
    (g.ends_with('}') && g[1..37].chars().all(|c| c.is_ascii_hexdigit() || c == '-')).then_some(g)
}

/// The command that uninstalls an entry: (exe, args, silent).
pub fn uninstall_command(e: &Entry, kind: &str, quiet: bool, exists: impl Fn(&str) -> bool) -> Option<(String, String, bool)> {
    if kind == "msi" {
        let g = msi_guid(e.key()).or_else(|| msi_guid(e.get("UninstallString")))?;
        return Some(("msiexec.exe".into(), format!("/x {g} {}", if quiet { "/qn /norestart" } else { "/norestart" }), quiet));
    }
    if quiet {
        if let Some((exe, args)) = split_command(e.get("QuietUninstallString"), &exists) {
            return Some((exe, args, true));
        }
    }
    let (exe, args) = split_command(e.get("UninstallString"), &exists)?;
    let add = match kind {
        _ if !quiet => "",
        "inno" => " /VERYSILENT /SUPPRESSMSGBOXES /NORESTART",
        "nsis" => " /S",
        _ => "",
    };
    Some((exe, format!("{args}{add}").trim().to_string(), !add.is_empty()))
}

/// What made the uninstaller. `nsis` checks the file itself.
pub fn kind_of(e: &Entry, nsis: impl Fn(&str) -> bool) -> &'static str {
    let cmd = e.get("UninstallString").to_lowercase();
    if cmd.contains("steam://uninstall/") {
        return "steam";
    }
    if e.get("WindowsInstaller") == "1" || (cmd.contains("msiexec") && msi_guid(&cmd).or(msi_guid(e.key())).is_some()) {
        return "msi";
    }
    let exe = cmd.rsplit(['\\', '/']).next().unwrap_or("").trim_start_matches('"').to_string();
    if e.key().ends_with("_is1") || (exe.starts_with("unins0") && exe.contains(".exe")) {
        return "inno";
    }
    if nsis(e.get("UninstallString")) {
        return "nsis";
    }
    "other"
}

/// Things other programs quietly depend on, and drivers. Never suggested
/// for removal, and the UI warns before touching them.
pub fn role_of(name: &str, publisher: &str, kind: &str) -> &'static str {
    let n = name.to_lowercase();
    let p = publisher.to_lowercase();
    if kind == "steam" {
        return "game";
    }
    const RUNTIME: &[&str] = &[
        "visual c++", "redistributable", ".net runtime", ".net framework", ".net desktop", ".net host", "windows desktop runtime", "webview2", "asp.net", "directx", "openal", "vulkan runtime", "xna framework", "physx",
        "windows sdk", "windows software development kit", "java runtime", "edge update", "steamworks", "microsoft update health", "msxml", "windows app runtime", "clr types", "odbc driver", "ole db driver", "maintenance service", "python launcher",
    ];
    if RUNTIME.iter().any(|r| n.contains(r)) {
        return "runtime";
    }
    const DRIVER: &[&str] = &["driver", "ovládač", "chipset", "realtek", "management engine", "serial io", "rapid storage", "hd audio"];
    if DRIVER.iter().any(|d| n.contains(d)) && !n.contains("driver booster") && !n.contains("driver easy") && !n.contains("driver support") {
        return "driver";
    }
    if p.contains("nvidia") && !n.contains("app") && !n.contains("experience") && !n.contains("broadcast") {
        return "driver";
    }
    "app"
}

/// Entries worth showing: the same ones Windows Settings lists.
pub fn visible(e: &Entry) -> bool {
    !e.get("DisplayName").is_empty()
        && e.get("SystemComponent") != "1"
        && e.get("ParentKeyName").is_empty()
        && e.get("NoRemove") != "1"
        && !matches!(e.get("ReleaseType"), "Security Update" | "Update Rollup" | "Hotfix")
        && (!e.get("UninstallString").is_empty() || !e.get("QuietUninstallString").is_empty())
}

fn clean_dir(raw: &str) -> Option<String> {
    let d = raw.trim().trim_matches('"').trim_end_matches(['\\', '/']).replace('/', "\\");
    // A drive root or a shared folder isn't "the program's folder".
    let parts = d.split('\\').filter(|p| !p.is_empty()).count();
    (parts >= 2 && d.as_bytes().get(1) == Some(&b':') && !generic_dir(&d)).then_some(d)
}

/// Folders many programs share; deleting one of them would be a disaster.
pub fn generic_dir(dir: &str) -> bool {
    let p = dir.trim_end_matches(['\\', '/']).to_lowercase().replace('/', "\\");
    let parts: Vec<&str> = p.split('\\').filter(|x| !x.is_empty()).collect();
    let last = parts.last().copied().unwrap_or("");
    parts.len() < 2
        || p.contains(r":\windows\") || p.ends_with(r":\windows")
        || (parts.len() == 2 && matches!(last, "program files" | "program files (x86)" | "programdata" | "users" | "games" | "hry" | "programs"))
        || matches!(last, "common files" | "appdata" | "local" | "roaming" | "locallow" | "programs" | "microsoft" | "common" | "steamapps")
        || (parts.get(1) == Some(&"users") && parts.len() <= 3)
}

pub fn from_entry(e: &Entry, nsis: impl Fn(&str) -> bool, exists: impl Fn(&str) -> bool) -> Program {
    let kind = kind_of(e, nsis);
    let name = e.get("DisplayName").to_string();
    let publisher = e.get("Publisher").to_string();
    let icon = e.get("DisplayIcon").trim_matches('"').split(".exe").next().filter(|s| !s.is_empty()).map(|s| format!("{s}.exe")).filter(|s| exists(s) && !crate::catalog::is_windows_path(s));
    let dir = clean_dir(e.get("InstallLocation")).or_else(|| {
        // No folder given: the uninstaller usually sits in it.
        if matches!(kind, "inno" | "nsis") {
            split_command(e.get("UninstallString"), &exists).and_then(|(x, _)| clean_dir(x.rsplit_once('\\')?.0))
        } else {
            None
        }
    });
    let cmd = uninstall_command(e, kind, false, &exists);
    let quiet = kind != "steam" && uninstall_command(e, kind, true, &exists).is_some_and(|c| c.2);
    let broken = !matches!(kind, "msi" | "steam") && cmd.as_ref().is_some_and(|(x, _, _)| x.contains(':') && !exists(x));
    Program {
        id: e.id.clone(),
        role: role_of(&name, &publisher, kind).into(),
        name,
        publisher,
        version: e.get("DisplayVersion").into(),
        dir,
        icon,
        size: e.get("EstimatedSize").parse::<u64>().unwrap_or(0) * 1024,
        installed: Some(e.get("InstallDate").to_string()).filter(|d| d.len() == 8 && d.chars().all(|c| c.is_ascii_digit())),
        kind: kind.into(),
        quiet,
        last_used: None,
        runs: 0,
        broken,
    }
}

/// The per-user half of the registry can be changed by any program, so
/// commands from there never run as administrator. Steam opens its own window.
pub fn needs_admin(id: &str) -> bool {
    id.starts_with("HKLM") && !id.contains("|Steam App ")
}

// ---------------------------------------------------------------- last use

/// Explorer counts what you start (UserAssist). Names are ROT13.
pub fn rot13(s: &str) -> String {
    s.chars()
        .map(|c| match c {
            'a'..='z' => (((c as u8 - b'a' + 13) % 26) + b'a') as char,
            'A'..='Z' => (((c as u8 - b'A' + 13) % 26) + b'A') as char,
            _ => c,
        })
        .collect()
}

/// (run count, last start in Unix seconds) from a UserAssist record.
pub fn parse_userassist(b: &[u8]) -> Option<(u32, Option<i64>)> {
    if b.len() < 68 {
        return None;
    }
    let n = u32::from_le_bytes(b[4..8].try_into().ok()?);
    let ft = u64::from_le_bytes(b[60..68].try_into().ok()?);
    Some((n, (ft > 0).then(|| (ft / 10_000_000) as i64 - 11_644_473_600)))
}

/// Replaces known-folder ids at the start of UserAssist names with paths.
pub fn known_folder(name: &str, env: impl Fn(&str) -> Option<String>) -> String {
    const IDS: &[(&str, &str, &str)] = &[
        ("{6D809377-6AF0-444B-8957-A3773F02200E}", "ProgramFiles", ""),
        ("{905E63B6-C1BF-494E-B29C-65B732D3D21A}", "ProgramFiles", ""),
        ("{7C5A40EF-A0FB-4BFC-874A-C0F2E0B9FA8E}", "ProgramFiles(x86)", ""),
        ("{F38BF404-1D43-42F2-9305-67DE0B28FC23}", "SystemRoot", ""),
        ("{1AC14E77-02E7-4E5D-B744-2EB1AE5198B7}", "SystemRoot", r"\System32"),
        ("{F1B32785-6FBA-4FCF-9D55-7B8E7F157091}", "LOCALAPPDATA", ""),
        ("{3EB685DB-65F9-4CF6-A03A-E3EF65729F3D}", "APPDATA", ""),
        ("{5CD7AEE2-2219-4A67-B85D-6C9CE15660CB}", "LOCALAPPDATA", r"\Programs"),
    ];
    for (id, var, rest) in IDS {
        if name.get(..id.len()).is_some_and(|s| s.eq_ignore_ascii_case(id)) {
            if let Some(v) = env(var) {
                return format!("{v}{rest}{}", &name[id.len()..]);
            }
        }
    }
    name.to_string()
}

pub struct Use {
    pub path: String,
    pub runs: u32,
    pub last: Option<i64>,
}

/// Puts the last use on each program: starts of any exe inside its folder.
pub fn apply_usage(list: &mut [Program], uses: &[Use], steam: &HashMap<String, i64>, running: &[String]) {
    let now = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_secs() as i64).unwrap_or(0);
    for p in list {
        if let Some(app) = p.id.split("|Steam App ").nth(1) {
            p.last_used = steam.get(app).copied().filter(|t| *t > 0);
        }
        let dir = p.dir.as_ref().map(|d| format!("{}\\", d.to_lowercase()));
        let icon = p.icon.as_ref().map(|i| i.to_lowercase());
        let mine = |path: &str| {
            let l = path.to_lowercase();
            dir.as_ref().is_some_and(|d| l.starts_with(d.as_str())) || icon.as_deref() == Some(l.as_str())
        };
        for u in uses.iter().filter(|u| mine(&u.path)) {
            p.runs += u.runs;
            p.last_used = p.last_used.max(u.last);
        }
        if running.iter().any(|r| mine(r)) {
            p.last_used = Some(now);
        }
    }
}

/// "LastPlayed" of each game from Steam's localconfig.vdf.
pub fn parse_last_played(vdf: &str) -> HashMap<String, i64> {
    let mut stack: Vec<String> = Vec::new();
    let mut pending = String::new();
    let mut out = HashMap::new();
    for l in vdf.lines().map(str::trim) {
        if l == "{" {
            stack.push(std::mem::take(&mut pending));
        } else if l == "}" {
            stack.pop();
        } else {
            let q: Vec<&str> = l.split('"').collect();
            if q.len() >= 5 {
                if q[1].eq_ignore_ascii_case("LastPlayed") && stack.len() >= 2 && stack[stack.len() - 2].eq_ignore_ascii_case("apps") {
                    if let Ok(t) = q[3].parse::<i64>() {
                        let e = out.entry(stack[stack.len() - 1].clone()).or_insert(0);
                        *e = t.max(*e);
                    }
                }
            } else if q.len() >= 3 {
                pending = q[1].to_string();
            }
        }
    }
    out
}

/// Sizes of program folders, for entries that don't say.
pub fn sizes(list: &[(String, String)]) -> HashMap<String, u64> {
    use rayon::prelude::*;
    list.par_iter().filter(|(_, d)| !generic_dir(d)).map(|(id, d)| (id.clone(), crate::storage::folder_size(Path::new(d)))).collect()
}

/// NSIS installers carry their name in the file.
fn is_nsis(cmd: &str) -> bool {
    use std::io::Read;
    let Some((exe, _)) = split_command(cmd, |p| Path::new(p).is_file()) else { return false };
    let Ok(f) = std::fs::File::open(&exe) else { return false };
    let mut b = Vec::new();
    let _ = f.take(512 * 1024).read_to_end(&mut b);
    b.windows(8).any(|w| w == b"Nullsoft" || w == b"NullsoftI")
}

#[cfg(windows)]
mod platform {
    use super::*;
    use winreg::enums::*;
    use winreg::RegKey;

    const UNINSTALL: &str = r"SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall";

    fn hive(id: &str) -> Option<(RegKey, u32)> {
        Some(match id {
            "HKLM64" => (RegKey::predef(HKEY_LOCAL_MACHINE), KEY_WOW64_64KEY),
            "HKLM32" => (RegKey::predef(HKEY_LOCAL_MACHINE), KEY_WOW64_32KEY),
            "HKCU" => (RegKey::predef(HKEY_CURRENT_USER), 0),
            _ => return None,
        })
    }

    fn read(k: &RegKey, id: String) -> Entry {
        let mut e = Entry { id, ..Default::default() };
        for (name, v) in k.enum_values().flatten() {
            let text = match v.vtype {
                REG_DWORD => k.get_value::<u32, _>(&name).map(|n| n.to_string()).ok(),
                REG_SZ | REG_EXPAND_SZ => k.get_value::<String, _>(&name).ok(),
                _ => None,
            };
            if let Some(t) = text {
                e.vals.insert(name.to_lowercase(), expand_env(&t));
            }
        }
        e
    }

    fn expand_env(s: &str) -> String {
        let mut out = s.to_string();
        while let Some(a) = out.find('%') {
            let Some(b) = out[a + 1..].find('%').map(|b| a + 1 + b) else { break };
            let Ok(v) = std::env::var(&out[a + 1..b]) else { break };
            out.replace_range(a..=b, &v);
        }
        out
    }

    pub fn entries() -> Vec<Entry> {
        let mut out: Vec<Entry> = Vec::new();
        for h in ["HKLM64", "HKLM32", "HKCU"] {
            let Some((root, view)) = hive(h) else { continue };
            let Ok(k) = root.open_subkey_with_flags(UNINSTALL, KEY_READ | view) else { continue };
            for name in k.enum_keys().flatten() {
                if let Ok(s) = k.open_subkey_with_flags(&name, KEY_READ | view) {
                    out.push(read(&s, format!("{h}|{name}")));
                }
            }
        }
        out
    }

    pub fn entry(id: &str) -> Option<Entry> {
        let (h, name) = id.split_once('|')?;
        if name.is_empty() || name.contains(['\\', '/']) {
            return None;
        }
        let (root, view) = hive(h)?;
        let k = root.open_subkey_with_flags(format!(r"{UNINSTALL}\{name}"), KEY_READ | view).ok()?;
        Some(read(&k, id.to_string()))
    }

    pub fn delete_entry(id: &str) -> Result<(), String> {
        let (h, name) = id.split_once('|').ok_or("Neplatný záznam.")?;
        if name.is_empty() || name.contains(['\\', '/']) {
            return Err("Neplatný záznam.".into());
        }
        let (root, view) = hive(h).ok_or("Neplatný záznam.")?;
        let k = root.open_subkey_with_flags(UNINSTALL, KEY_READ | KEY_WRITE | view).map_err(|e| e.to_string())?;
        k.delete_subkey_all(name).map_err(|e| e.to_string())
    }

    pub fn uses() -> Vec<Use> {
        let Ok(k) = RegKey::predef(HKEY_CURRENT_USER).open_subkey(r"Software\Microsoft\Windows\CurrentVersion\Explorer\UserAssist") else { return Vec::new() };
        let mut out = Vec::new();
        for g in k.enum_keys().flatten() {
            let Ok(c) = k.open_subkey(format!(r"{g}\Count")) else { continue };
            for (name, v) in c.enum_values().flatten() {
                if let Some((runs, last)) = parse_userassist(&v.bytes) {
                    out.push(Use { path: known_folder(&rot13(&name), |n| std::env::var(n).ok()), runs, last });
                }
            }
        }
        out
    }

    /// Runs the program's own uninstaller and waits until it's really gone.
    pub fn uninstall(id: &str, quiet: bool) -> Result<(), String> {
        use std::os::windows::process::CommandExt;
        use std::time::{Duration, Instant};
        let e = entry(id).ok_or("Tento program už nie je nainštalovaný.")?;
        let exists = |p: &str| Path::new(p).is_file();
        let kind = kind_of(&e, is_nsis);
        if e.get("DisplayName").to_lowercase().contains("webview2") || e.get("DisplayName") == "WhatsInside" {
            return Err("Toto odinštalovať nemôžem, bežím na tom.".into());
        }
        let (exe, args, silent) = uninstall_command(&e, kind, quiet, exists).ok_or("Program neuvádza, ako ho odinštalovať.")?;
        if exe.contains(':') && !exists(&exe) {
            return Err("Jeho odinštalátor chýba. Ostal po ňom len záznam, odstránim ho medzi zvyškami.".into());
        }
        let mut c = std::process::Command::new(&exe);
        c.raw_arg(&args);
        if let Some(d) = Path::new(&exe).parent().filter(|d| d.is_dir()) {
            c.current_dir(d);
        }
        let mut child = c.spawn().map_err(|x| match x.raw_os_error() {
            Some(740) => "Jeho odinštalátor potrebuje práva správcu. Spusti WhatsInside ako správca a skús to znova.".to_string(),
            _ => format!("Odinštalátor sa nespustil: {x}"),
        })?;
        let start = Instant::now();
        let limit = Duration::from_secs(if silent { 10 * 60 } else { 30 * 60 });
        let code = loop {
            if let Ok(Some(s)) = child.try_wait() {
                break s.code().unwrap_or(-1);
            }
            if entry(id).is_none() {
                return Ok(());
            }
            if start.elapsed() > limit {
                return Err("Odinštalátor stále beží, dokonči ho v jeho okne.".into());
            }
            std::thread::sleep(Duration::from_millis(500));
        };
        if kind == "msi" && matches!(code, 0 | 1605 | 1614 | 1641 | 3010) {
            return Ok(());
        }
        // Many uninstallers copy themselves to Temp and the first process ends
        // right away. The entry disappears when the real work is done.
        let grace = Duration::from_secs(if silent { 120 } else { 15 * 60 });
        let since = Instant::now();
        while entry(id).is_some() {
            let busy = crate::procs::paths().iter().any(|(_, n, p)| {
                let n = n.to_lowercase();
                let t = p.as_deref().unwrap_or("").to_lowercase();
                n.starts_with("au_") || n.starts_with("un_") || n.starts_with("_unins") || (t.contains(r"\temp\") && (n.contains("unins") || t.contains(r"\~nsu"))) || t == exe.to_lowercase()
            });
            if since.elapsed() > grace || (!busy && since.elapsed() > Duration::from_secs(8)) {
                return Err(if silent { format!("Tiché odinštalovanie sa nepodarilo (kód {code}). Skús ho odinštalovať bez tichého režimu.") } else { "Odinštalovanie si zrušil alebo sa nedokončilo.".into() });
            }
            std::thread::sleep(Duration::from_millis(500));
        }
        Ok(())
    }
}

#[cfg(not(windows))]
mod platform {
    use super::*;
    pub fn entries() -> Vec<Entry> {
        Vec::new()
    }
    pub fn delete_entry(_: &str) -> Result<(), String> {
        Err("Len na Windows.".into())
    }
    pub fn uses() -> Vec<Use> {
        Vec::new()
    }
    pub fn uninstall(_: &str, _: bool) -> Result<(), String> {
        Err("Len na Windows.".into())
    }
}

#[cfg_attr(not(windows), allow(unused_imports))]
pub use platform::{delete_entry, uninstall};

pub fn list() -> Vec<Program> {
    let exists = |p: &str| Path::new(p).is_file();
    let mut out: Vec<Program> = platform::entries().iter().filter(|e| visible(e)).map(|e| from_entry(e, is_nsis, exists)).collect();
    // The same program registered twice (64 and 32-bit view).
    out.sort_by(|a, b| a.name.to_lowercase().cmp(&b.name.to_lowercase()).then(a.version.cmp(&b.version)).then(a.id.cmp(&b.id)));
    out.dedup_by(|a, b| a.name == b.name && a.version == b.version && a.id.split('|').nth(1) == b.id.split('|').nth(1));
    // Packages that don't say where they are.
    let roots: Vec<_> = ["ProgramFiles", "ProgramFiles(x86)"].iter().filter_map(|v| std::env::var(v).ok()).collect();
    let seen = std::cell::RefCell::new(HashMap::<String, Vec<String>>::new());
    for p in out.iter_mut().filter(|p| p.dir.is_none() && p.role == "app") {
        p.dir = roots.iter().find_map(|r| {
            let kids = |sub: &str| {
                let d = if sub.is_empty() { r.clone() } else { format!(r"{r}\{sub}") };
                seen.borrow_mut().entry(d.clone()).or_insert_with(|| crate::leftovers::subfolders(Path::new(&d))).clone()
            };
            crate::leftovers::guess_dir(p, &kids).map(|d| format!(r"{r}\{d}"))
        });
    }
    let games = crate::games::list();
    let mut steam = HashMap::new();
    if let Some(root) = crate::games::steam_root() {
        for u in std::fs::read_dir(root.join("userdata")).into_iter().flatten().flatten() {
            if let Ok(v) = std::fs::read_to_string(u.path().join("config").join("localconfig.vdf")) {
                for (k, t) in parse_last_played(&v) {
                    let e = steam.entry(k).or_insert(0);
                    *e = t.max(*e);
                }
            }
        }
    }
    for p in &mut out {
        if let Some(app) = p.id.split("|Steam App ").nth(1) {
            if let Some(g) = games.iter().find(|g| g.appid.as_deref() == Some(app)) {
                p.size = g.size;
                p.dir = Some(g.dir.clone());
            }
        } else if games.iter().any(|g| p.dir.as_deref().is_some_and(|d| d.eq_ignore_ascii_case(&g.dir)) || g.name.eq_ignore_ascii_case(&p.name)) {
            p.role = "game".into();
        }
    }
    let running: Vec<String> = crate::procs::paths().into_iter().filter_map(|p| p.2).collect();
    apply_usage(&mut out, &platform::uses(), &steam, &running);
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    fn entry(id: &str, v: &[(&str, &str)]) -> Entry {
        Entry { id: id.into(), vals: v.iter().map(|(a, b)| (a.to_lowercase(), b.to_string())).collect() }
    }

    #[test]
    fn splits_commands_vendors_write() {
        let none = |_: &str| false;
        let s = |c: &str| split_command(c, none).unwrap();
        assert_eq!(s(r#""C:\Program Files\X\unins000.exe" /SILENT"#), (r"C:\Program Files\X\unins000.exe".into(), "/SILENT".into()));
        assert_eq!(s("MsiExec.exe /I{A}"), ("MsiExec.exe".into(), "/I{A}".into()));
        // No quotes: the longest guess that exists wins over the first ".exe".
        let c = r"C:\Program Files\My.exe tools\un.exe /x";
        assert_eq!(split_command(c, |p| p.ends_with("un.exe")).unwrap().0, r"C:\Program Files\My.exe tools\un.exe");
        assert!(split_command("", none).is_none() && split_command("C:\\x\\readme.txt", none).is_none());
    }

    #[test]
    fn knows_installer_kinds() {
        let g = "{11111111-2222-3333-4444-555555555555}";
        let msi = entry(&format!("HKLM64|{g}"), &[("WindowsInstaller", "1"), ("UninstallString", &format!("MsiExec.exe /I{g}"))]);
        assert_eq!(kind_of(&msi, |_| false), "msi");
        let c = uninstall_command(&msi, "msi", true, |_| true).unwrap();
        assert_eq!((c.0.as_str(), c.1.as_str(), c.2), ("msiexec.exe", format!("/x {g} /qn /norestart").as_str(), true));
        let inno = entry("HKCU|App_is1", &[("UninstallString", r#""C:\A\unins000.exe""#)]);
        assert_eq!(kind_of(&inno, |_| false), "inno");
        assert!(uninstall_command(&inno, "inno", true, |_| true).unwrap().1.contains("/VERYSILENT"));
        assert!(!uninstall_command(&inno, "inno", false, |_| true).unwrap().2);
        let nsis = entry("HKLM32|X", &[("UninstallString", r"C:\X\uninstall.exe")]);
        assert_eq!(kind_of(&nsis, |_| true), "nsis");
        assert_eq!(uninstall_command(&nsis, "nsis", true, |_| true).unwrap().1, "/S");
        // Unknown uninstallers are never claimed to be silent.
        assert!(!uninstall_command(&nsis, "other", true, |_| true).unwrap().2);
        let q = entry("HKLM64|Q", &[("UninstallString", r"C:\Q\u.exe"), ("QuietUninstallString", r#""C:\Q\u.exe" --quiet"#)]);
        assert_eq!(uninstall_command(&q, "other", true, |_| true).unwrap(), (r"C:\Q\u.exe".into(), "--quiet".into(), true));
        let steam = entry("HKLM64|Steam App 730", &[("UninstallString", r#""C:\S\steam.exe" steam://uninstall/730"#), ("DisplayName", "CS2")]);
        assert_eq!(kind_of(&steam, |_| false), "steam");
        assert!(!needs_admin(&steam.id) && needs_admin("HKLM64|X") && !needs_admin("HKCU|X"));
        assert!(!from_entry(&steam, |_| false, |_| true).quiet);
    }

    #[test]
    fn lists_what_settings_lists() {
        let ok = entry("HKLM64|A", &[("DisplayName", "A"), ("UninstallString", "x.exe")]);
        assert!(visible(&ok));
        for (k, v) in [("SystemComponent", "1"), ("ParentKeyName", "Office"), ("ReleaseType", "Hotfix"), ("NoRemove", "1")] {
            let mut e = ok.clone();
            e.vals.insert(k.to_lowercase(), v.into());
            assert!(!visible(&e), "{k}");
        }
        assert_eq!(role_of("Microsoft Visual C++ 2015-2022 Redistributable (x64)", "Microsoft", "other"), "runtime");
        assert_eq!(role_of("NVIDIA Ovládač grafiky 591.44", "NVIDIA Corporation", "other"), "driver");
        assert_eq!(role_of("Spotify", "Spotify AB", "other"), "app");
        let p = from_entry(&entry("HKLM64|B", &[("DisplayName", "B"), ("UninstallString", r#""C:\Program Files\B\uninst.exe""#), ("EstimatedSize", "2048"), ("InstallDate", "20240115"), ("InstallLocation", r"C:\Program Files\")]), |_| true, |_| false);
        assert!(p.broken && p.size == 2048 * 1024 && p.installed.as_deref() == Some("20240115"));
        // A shared folder is not taken for the program's own.
        assert_eq!(p.dir.as_deref(), Some(r"C:\Program Files\B"));
    }

    #[test]
    fn shared_folders_are_recognized() {
        for d in [r"C:\", r"C:\Program Files", r"C:\Program Files (x86)\", r"C:\Windows\System32", r"C:\Users\a", r"C:\Users\a\AppData\Local\Programs", r"C:\Program Files\Common Files", r"D:\Games", r"D:\SteamLibrary\steamapps\common", r"C:\ProgramData\Microsoft"] {
            assert!(generic_dir(d), "{d}");
        }
        for d in [r"C:\Program Files\VLC", r"D:\Games\Portal", r"C:\Users\a\AppData\Local\Discord", r"D:\SteamLibrary\steamapps\common\Portal", r"C:\Program Files (x86)\Steam"] {
            assert!(!generic_dir(d), "{d}");
        }
    }

    #[test]
    fn finds_last_use() {
        assert_eq!(rot13("Pbasvthengvba"), "Configuration");
        let mut b = vec![0u8; 72];
        b[4] = 7;
        b[60..68].copy_from_slice(&((1_700_000_000u64 + 11_644_473_600) * 10_000_000).to_le_bytes());
        assert_eq!(parse_userassist(&b), Some((7, Some(1_700_000_000))));
        assert_eq!(known_folder(r"{6D809377-6AF0-444B-8957-A3773F02200E}\VLC\vlc.exe", |k| (k == "ProgramFiles").then(|| r"C:\Program Files".into())), r"C:\Program Files\VLC\vlc.exe");
        let vdf = "\"UserLocalConfigStore\"\n{\n\"Software\"\n{\n\"apps\"\n{\n\"730\"\n{\n\"LastPlayed\"\t\t\"1690000000\"\n\"Playtime\"\t\t\"5\"\n}\n}\n}\n}";
        let steam = parse_last_played(vdf);
        assert_eq!(steam.get("730"), Some(&1_690_000_000));
        let mut l = vec![
            Program { id: "HKLM64|V".into(), dir: Some(r"C:\Program Files\VLC".into()), ..Default::default() },
            Program { id: "HKLM64|Steam App 730".into(), ..Default::default() },
            Program { id: "HKCU|Z".into(), dir: Some(r"C:\Program Files\VL".into()), ..Default::default() },
        ];
        apply_usage(&mut l, &[Use { path: r"c:\program files\vlc\VLC.exe".into(), runs: 7, last: Some(1_700_000_000) }], &steam, &[]);
        assert_eq!((l[0].last_used, l[0].runs), (Some(1_700_000_000), 7));
        assert_eq!(l[1].last_used, Some(1_690_000_000));
        // "VL" is a different folder than "VLC".
        assert_eq!(l[2].last_used, None);
    }
}
