//! What an uninstalled program left behind, and what lies around from
//! programs that are long gone.
//!
//! Every find says how sure we are:
//! - "sure": it pointed into the program's own folder, or carries its exact name
//! - "likely": carries the name of its folder or exe
//! - "maybe": could be useful (saved games, projects, portable apps), never pre-selected
//!
//! Folders go to the Recycle Bin, registry keys, services and tasks are
//! exported to `%LOCALAPPDATA%\WhatsInside\backup` first. Nothing that a
//! still installed program could be using is offered.

use crate::actions::Done;
use crate::programs::{generic_dir, Program};
use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Eq, Default)]
#[serde(default)]
pub struct Item {
    /// "folder", "shortcut", "reg", "value", "service", "task", "entry"
    pub kind: String,
    /// Folder, registry key, service name, task path or uninstall entry id.
    pub path: String,
    /// Value name for "value".
    pub value: String,
    pub title: String,
    /// Why we think it's a leftover.
    pub why: String,
    pub size: u64,
    pub sure: String,
    /// The program it belonged to, "" for old finds.
    pub program: String,
    /// Settings and data of the app, which can hold the user's own work.
    pub data: bool,
    /// Confirmed by the user when it doesn't fit into the Recycle Bin.
    pub permanent: bool,
}

/// Folder and key names that belong to many programs or to Windows.
const SHARED: &[&str] = &[
    "microsoft", "windows", "windowsapps", "windowsnt", "windowsdefender", "windowsdefenderadvancedthreatprotection", "windowsmail", "windowsmediaplayer", "windowsphotoviewer", "windowssecurity", "windowssidebar",
    "windowspowershell", "windowsportabledevices", "windowskits", "windowsmultimediaplatform", "windowsplatformdevices", "internetexplorer", "commonfiles", "modifiablewindowsapps", "referenceassemblies", "msbuild", "dotnet", "packagecache",
    "packages", "temp", "programs", "google", "mozilla", "nvidia", "nvidiacorporation", "intel", "amd", "ati", "realtek", "adobe", "apple", "applecomputer", "classes", "clients", "policies", "wow6432node", "registeredapplications", "odbc", "khronos",
    "uninstallinformation", "installshieldinstallationinformation", "connecteddevicesplatform", "comms", "crashdumps", "d3dscache", "elevateddiagnostics", "publishers", "virtualstore", "historie", "history", "temporaryinternetfiles", "startmenu",
    "regid199112commicrosoft", "softwaredistribution", "ssh", "usoprivate", "usoshared", "defaultuser", "applicationdata", "documents", "desktop", "templates", "oracle", "javasoft", "java", "cache", "caches", "logs", "local", "roaming", "wheretheapp", "wherestheapp",
    "whatsinside", "placeholdertilelogofolder", "peerdistrepub", "programdata", "system", "software", "default", "users", "public", "microsoftnet", "microsoftoffice", "microsoftsdks", "microsoftvisualstudio", "microsoftonedrive", "edgeupdate", "nuget", "npm", "npmcache", "pip", "python",
    "hyperv", "packagemanagement", "powershell", "applicationverifier", "htmlhelpworkshop", "onlineservices", "wsl", "docker", "chocolatey", "scoop", "winget",
];

/// Names too common to say whose something is.
const VAGUE: &[&str] = &[
    "app", "apps", "bin", "game", "games", "client", "launcher", "setup", "install", "installer", "uninstall", "update", "updater", "data", "program", "tools", "tool", "helper", "service", "studio", "software", "player", "manager", "main", "win", "win32", "win64",
    "x64", "x86", "release", "resources", "support", "common", "engine", "files", "driver", "drivers", "video", "audio", "music", "editor", "browser", "desktop", "media", "unins000", "uninst", "inc", "the",
];

/// Letters and digits only, lower-case.
pub fn compact(s: &str) -> String {
    s.chars().filter(|c| c.is_alphanumeric()).flat_map(|c| c.to_lowercase()).collect()
}

/// "Mozilla Firefox (x64 sk) 140.0" → "Mozilla Firefox"
pub fn bare_name(name: &str) -> String {
    let mut depth = 0;
    let flat: String = name
        .chars()
        .filter(|&c| {
            match c {
                '(' | '[' => depth += 1,
                ')' | ']' => {
                    depth -= 1;
                    return false;
                }
                _ => {}
            }
            depth <= 0
        })
        .collect();
    let words: Vec<&str> = flat.split_whitespace().collect();
    let version = |w: &str| {
        let w = w.trim_start_matches(['v', 'V']);
        w.contains('.') && w.chars().all(|c| c.is_ascii_digit() || c == '.')
    };
    let end = words.iter().position(|w| version(w) || w.eq_ignore_ascii_case("version") || w.eq_ignore_ascii_case("verzia")).filter(|&i| i > 0).unwrap_or(words.len());
    let mut w = words[..end].to_vec();
    while w.len() > 1 && matches!(w[w.len() - 1].to_lowercase().as_str(), "x64" | "x86" | "64-bit" | "32-bit" | "-" | "–" | "(64-bit)") {
        w.pop();
    }
    w.join(" ")
}

fn bare_publisher(p: &str) -> String {
    const LEGAL: &[&str] = &["inc", "llc", "ltd", "limited", "gmbh", "corp", "corporation", "sro", "as", "ab", "bv", "co", "sa", "srl", "ag", "oy", "company", "team", "contributors", "foundation", "project"];
    let w: Vec<String> = p.split([' ', ',']).map(|x| x.trim().to_string()).filter(|x| !x.is_empty() && !LEGAL.contains(&compact(x).as_str())).collect();
    compact(&w.join(""))
}

/// What a program may be called in folder and key names.
#[derive(Clone, Debug, Default)]
pub struct Names {
    /// Full name, exact.
    full: Vec<String>,
    /// Folder and exe names.
    alias: Vec<String>,
    publisher: String,
}

fn usable(s: &str) -> bool {
    s.chars().count() >= 3 && !VAGUE.contains(&s) && !SHARED.contains(&s)
}

pub fn names_of(p: &Program) -> Names {
    let publisher = bare_publisher(&p.publisher);
    let full = compact(&bare_name(&p.name));
    let mut n = Names { full: vec![full.clone()], alias: Vec::new(), publisher: publisher.clone() };
    // "Mozilla Firefox" keeps its data in Mozilla\Firefox.
    let vendor = compact(p.publisher.split_whitespace().next().unwrap_or(""));
    for v in [&publisher, &vendor] {
        if v.len() >= 3 {
            if let Some(rest) = full.strip_prefix(v.as_str()) {
                n.alias.push(rest.to_string());
            }
        }
    }
    if let Some(d) = &p.dir {
        n.alias.push(compact(d.rsplit('\\').next().unwrap_or("")));
    }
    if let Some(e) = p.icon.as_ref().and_then(|i| i.rsplit('\\').next()) {
        n.alias.push(compact(e.trim_end_matches(".exe")));
    }
    n.full.retain(|s| usable(s));
    n.alias.retain(|s| usable(s));
    n.alias.sort();
    n.alias.dedup();
    n
}

impl Names {
    fn hit(&self, name: &str) -> Option<&'static str> {
        let c = compact(name);
        if !usable(&c) {
            return None;
        }
        if self.full.contains(&c) {
            Some("sure")
        } else if self.alias.contains(&c) {
            Some("likely")
        } else {
            None
        }
    }
    /// Looser than `hit`, for programs that are still installed: another
    /// version ("Studio 13" and "Studio") may share the same folder.
    fn could_use(&self, name: &str) -> bool {
        let c = compact(name);
        self.full.iter().chain(&self.alias).any(|n| *n == c || (n.len() > 3 && c.starts_with(n.as_str())) || (c.len() > 3 && n.starts_with(&c)))
    }
    fn is_publisher(&self, name: &str) -> bool {
        let c = compact(name);
        c.len() >= 3 && !self.publisher.is_empty() && (c == self.publisher || self.publisher.starts_with(&c))
    }
}

/// Names directly under a root (and one level below the publisher) that
/// belong to the program: (relative path, how sure).
pub fn matching(names: &Names, others: &[Names], children: &dyn Fn(&str) -> Vec<String>) -> Vec<(String, &'static str)> {
    let taken = |n: &str| others.iter().any(|o| o.could_use(n));
    let mut out = Vec::new();
    for c in children("") {
        if let Some(s) = names.hit(&c) {
            if !taken(&c) && !others.iter().any(|o| o.is_publisher(&c)) {
                out.push((c, s));
            }
            continue;
        }
        if names.is_publisher(&c) {
            let subs = children(&c);
            let hits: Vec<_> = subs.iter().filter_map(|s| names.hit(s).filter(|_| !taken(s)).map(|h| (s, h))).collect();
            // The publisher's folder itself goes only when nothing else is in it
            // and no other program of theirs is installed.
            let alone = hits.len() == subs.len() && !others.iter().any(|o| o.is_publisher(&c)) && !SHARED.contains(&compact(&c).as_str());
            if alone && !hits.is_empty() {
                out.push((c, "sure"));
            } else {
                // Under its own publisher even a short name is unambiguous.
                out.extend(hits.into_iter().map(|(s, _)| (format!("{c}\\{s}"), "sure")));
            }
        }
    }
    out
}

/// Program folder of an entry that doesn't say where it is (many MSI
/// packages): the one folder in Program Files that carries its exact name.
pub fn guess_dir(p: &Program, children: &dyn Fn(&str) -> Vec<String>) -> Option<String> {
    let n = names_of(p);
    let own = |s: &str| n.full.contains(&compact(s));
    let top = children("");
    if let Some(d) = top.iter().find(|d| own(d)) {
        return Some(d.clone());
    }
    top.iter().filter(|d| n.is_publisher(d) || compact(p.publisher.split_whitespace().next().unwrap_or("")) == compact(d)).find_map(|d| children(d).into_iter().find(|c| own(c) || n.alias.contains(&compact(c))).map(|c| format!("{d}\\{c}")))
}

/// True when `path` is `dir` or inside it.
pub fn inside(path: &str, dir: &str) -> bool {
    let n = |s: &str| s.trim_matches('"').trim_end_matches(['\\', '/']).replace('/', "\\").to_lowercase();
    let (p, d) = (n(path), n(dir));
    !d.is_empty() && (p == d || p.starts_with(&format!("{d}\\")))
}

/// Target of a .lnk file, from its LinkInfo block.
pub fn shortcut_target(b: &[u8]) -> Option<String> {
    let u16_at = |o: usize| b.get(o..o + 2).map(|x| u16::from_le_bytes([x[0], x[1]]) as usize);
    let u32_at = |o: usize| b.get(o..o + 4).map(|x| u32::from_le_bytes([x[0], x[1], x[2], x[3]]) as usize);
    if u32_at(0)? != 0x4C {
        return None;
    }
    let flags = u32_at(0x14)?;
    let mut at = 0x4C;
    if flags & 1 != 0 {
        at += 2 + u16_at(at)?;
    }
    if flags & 2 == 0 {
        return None;
    }
    if u32_at(at + 4)? >= 0x24 {
        let o = u32_at(at + 28)?;
        let w: Vec<u16> = b.get(at + o..)?.chunks_exact(2).map(|c| u16::from_le_bytes([c[0], c[1]])).take_while(|&c| c != 0).collect();
        let s = String::from_utf16_lossy(&w);
        if !s.is_empty() {
            return Some(s);
        }
    }
    let o = u32_at(at + 16)?;
    let raw = b.get(at + o..)?;
    let end = raw.iter().position(|&c| c == 0)?;
    // The old field is in the system code page; only plain ASCII is certain.
    let s = &raw[..end];
    (o > 0 && s.is_ascii() && s.get(1) == Some(&b':')).then(|| String::from_utf8_lossy(s).into_owned())
}

pub fn subfolders(dir: &Path) -> Vec<String> {
    std::fs::read_dir(dir).into_iter().flatten().flatten().filter(|e| e.file_type().is_ok_and(|t| t.is_dir())).map(|e| e.file_name().to_string_lossy().into_owned()).collect()
}

fn env(k: &str) -> Option<PathBuf> {
    std::env::var(k).ok().filter(|v| !v.is_empty()).map(PathBuf::from)
}

/// Where programs keep files: (folder, holds the user's settings and saves).
fn roots() -> Vec<(PathBuf, bool)> {
    let mut r = Vec::new();
    for (v, user) in [("ProgramFiles", false), ("ProgramFiles(x86)", false), ("ProgramData", false), ("LOCALAPPDATA", true), ("APPDATA", true)] {
        r.extend(env(v).map(|p| (p, user)));
    }
    if let Some(l) = env("LOCALAPPDATA") {
        r.push((l.join("Programs"), false));
        r.push((l.with_file_name("LocalLow"), true));
    }
    r
}

/// Folders of a removed program under `roots`.
pub fn find_folders(p: &Program, names: &Names, others: &[Names], installed: &[Program], roots: &[(PathBuf, bool)]) -> Vec<Item> {
    let mut out: Vec<Item> = Vec::new();
    let in_use = |path: &str| installed.iter().filter_map(|i| i.dir.as_deref()).any(|d| inside(d, path) || inside(path, d));
    let mut add = |path: String, sure: &str, user: bool| {
        if in_use(&path) || out.iter().any(|i| inside(&path, &i.path)) {
            return;
        }
        let info = crate::storage::folder_info(Path::new(&path));
        // AppData isn't just settings: DaVinci Resolve keeps its project
        // database there, browsers their passwords, chat apps the messages.
        // Games leave saves and mods in their own folder too.
        let data = info.files > 0 && (user || p.role == "game");
        let (sure, why) = match (data, p.role.as_str()) {
            (true, "game") => ("maybe", "Môžu tu byť uložené pozície a nastavenia hry."),
            (true, _) => ("maybe", "Nastavenia a dáta appky. Môžu tu byť aj tvoje projekty, heslá alebo správy."),
            _ if info.files == 0 => (sure, "Prázdny priečinok."),
            _ => (sure, "Priečinok programu."),
        };
        out.push(Item { kind: "folder".into(), data, size: info.size, title: path.rsplit(['\\', '/']).next().unwrap_or("").into(), path, why: why.into(), sure: sure.into(), program: p.name.clone(), ..Default::default() });
    };
    if let Some(d) = p.dir.as_deref().filter(|d| !generic_dir(d) && Path::new(d).is_dir()) {
        add(d.to_string(), "sure", false);
    }
    for (root, user) in roots {
        for (rel, sure) in matching(names, others, &|sub| subfolders(&if sub.is_empty() { root.clone() } else { root.join(sub) })) {
            let full = rel.split('\\').fold(root.clone(), |a, b| a.join(b));
            add(full.to_string_lossy().into_owned(), sure, *user);
        }
    }
    out
}

fn shortcuts(keep: impl Fn(&str) -> bool) -> Vec<(PathBuf, String)> {
    fn walk(d: &Path, depth: u32, out: &mut Vec<PathBuf>) {
        for e in std::fs::read_dir(d).into_iter().flatten().flatten() {
            let p = e.path();
            if p.is_dir() && depth < 4 {
                walk(&p, depth + 1, out);
            } else if p.extension().is_some_and(|x| x.eq_ignore_ascii_case("lnk")) {
                out.push(p);
            }
        }
    }
    let mut files = Vec::new();
    for (v, rel) in [("APPDATA", r"Microsoft\Windows\Start Menu"), ("ProgramData", r"Microsoft\Windows\Start Menu"), ("USERPROFILE", "Desktop"), ("PUBLIC", "Desktop"), ("APPDATA", r"Microsoft\Internet Explorer\Quick Launch")] {
        if let Some(b) = env(v) {
            walk(&b.join(rel), 0, &mut files);
        }
    }
    files.into_iter().filter_map(|f| Some((f.clone(), shortcut_target(&std::fs::read(&f).ok()?)?))).filter(|(_, t)| keep(t)).collect()
}

fn shortcut_item(f: &Path, target: &str, program: &str) -> Item {
    Item {
        kind: "shortcut".into(),
        path: f.to_string_lossy().into_owned(),
        title: format!("Odkaz {}", f.file_stem().map(|s| s.to_string_lossy().into_owned()).unwrap_or_default()),
        why: format!("Ukazuje na {target}, čo už neexistuje."),
        sure: "sure".into(),
        program: program.into(),
        ..Default::default()
    }
}

/// Exe path of a command line, when it's a full path.
fn command_exe(cmd: &str) -> Option<String> {
    let (exe, _) = crate::programs::split_command(cmd.trim_start_matches(r"\??\"), |p| Path::new(p).is_file())?;
    (exe.as_bytes().get(1) == Some(&b':') && !exe.contains('%')).then_some(exe)
}

/// Autostart entries, tasks and services that start something matching `test`.
fn starters(items: &[crate::autostart::Item], program: &str, test: impl Fn(&str) -> bool) -> Vec<Item> {
    use crate::autostart::Toggle;
    items
        .iter()
        .filter_map(|i| {
            let exe = command_exe(&i.command)?;
            // Microsoft's own updaters repair themselves; not ours to judge.
            if !test(&exe) || crate::catalog::is_windows_path(&exe) || exe.to_lowercase().contains(r"\microsoft\edge") {
                return None;
            }
            let base = Item { why: format!("Spúšťa {exe}, čo už neexistuje."), sure: "sure".into(), program: program.into(), title: i.name.clone(), ..Default::default() };
            Some(match i.toggle.as_ref()? {
                Toggle::Approved { hive, key, name } if i.kind == "run" => Item {
                    kind: "value".into(),
                    path: format!(r"{hive}\SOFTWARE\{}Microsoft\Windows\CurrentVersion\Run", if key.ends_with("Run32") { r"WOW6432Node\" } else { "" }),
                    value: name.clone(),
                    ..base
                },
                Toggle::Task { path } if !path.to_lowercase().starts_with(r"\microsoft\") => Item { kind: "task".into(), path: path.clone(), ..base },
                Toggle::Service { name, .. } => Item { kind: "service".into(), path: name.clone(), sure: "likely".into(), ..base },
                _ => return None,
            })
        })
        .collect()
}

/// Everything the given (now uninstalled) programs left behind.
pub fn find(removed: &[Program]) -> Vec<Item> {
    let installed: Vec<Program> = crate::programs::list().into_iter().filter(|i| !removed.iter().any(|r| r.id == i.id)).collect();
    let others: Vec<Names> = installed.iter().map(names_of).collect();
    let auto = crate::autostart::list(&Default::default());
    let mut out: Vec<Item> = Vec::new();
    for p in removed {
        let names = names_of(p);
        out.extend(find_folders(p, &names, &others, &installed, &roots()));
        out.extend(platform::registry(p, &names, &others));
        if let Some(d) = p.dir.as_deref().filter(|d| !generic_dir(d)) {
            let gone = |t: &str| inside(t, d) && !Path::new(t).exists();
            out.extend(shortcuts(gone).iter().map(|(f, t)| shortcut_item(f, t, &p.name)));
            out.extend(starters(&auto, &p.name, gone));
            out.extend(platform::firewall(&p.name, &gone));
        }
        out.extend(platform::entry_left(p));
    }
    dedupe(out)
}

fn dedupe(mut v: Vec<Item>) -> Vec<Item> {
    let rank = |s: &str| match s {
        "sure" => 0,
        "likely" => 1,
        _ => 2,
    };
    v.sort_by(|a, b| a.program.cmp(&b.program).then(rank(&a.sure).cmp(&rank(&b.sure))).then(b.size.cmp(&a.size)));
    let mut seen = std::collections::HashSet::new();
    v.retain(|i| seen.insert((i.kind.clone(), i.path.to_lowercase(), i.value.to_lowercase())));
    v
}

/// Folders in the usual places that no installed program claims.
pub fn orphan_folders(installed: &[Program], used: &[String], roots: &[(PathBuf, bool)]) -> Vec<Item> {
    let names: Vec<Names> = installed.iter().map(names_of).collect();
    let mut found = Vec::new();
    for (root, user) in roots {
        for name in subfolders(root) {
            let c = compact(&name);
            if SHARED.contains(&c.as_str()) || c.starts_with("windows") || c.starts_with("microsoft") || c.starts_with("regid") || name.starts_with(['.', '{']) || names.iter().any(|n| n.hit(&name).is_some() || n.is_publisher(&name) || (c.len() > 3 && n.full.iter().any(|f| f.contains(&c) || c.contains(f.as_str())))) {
                continue;
            }
            let path = root.join(&name);
            let ps = path.to_string_lossy().into_owned();
            if installed.iter().filter_map(|i| i.dir.as_deref()).any(|d| inside(d, &ps)) || used.iter().any(|u| inside(u, &ps)) {
                continue;
            }
            found.push((path, name, *user || root.file_name().is_some_and(|n| n.eq_ignore_ascii_case("ProgramData"))));
        }
    }
    use rayon::prelude::*;
    found
        .into_par_iter()
        .filter_map(|(path, name, data)| {
            // Data of an unknown app: only when it's big and long untouched.
            let i = if data { crate::storage::unused_info(&path, std::time::SystemTime::now() - std::time::Duration::from_secs(365 * 86_400))? } else { crate::storage::folder_info(&path) };
            let (sure, why) = if i.files == 0 {
                ("sure", "Prázdny priečinok.")
            } else if data {
                if i.size < 50 << 20 {
                    return None;
                }
                ("maybe", "Dáta appky, ktorú medzi nainštalovanými nevidím. Viac ako rok sa v nich nič nezmenilo.")
            } else if !i.programs {
                ("likely", "Nie je v ňom žiadny program, len zvyšné súbory.")
            } else {
                ("maybe", "Medzi nainštalovanými ho nevidím. Môže to byť aj prenosná appka, ktorú používaš.")
            };
            Some(Item { kind: "folder".into(), path: path.to_string_lossy().into_owned(), title: name, why: why.into(), size: i.size, sure: sure.into(), ..Default::default() })
        })
        .collect()
}

/// Leftovers of programs that were removed some time ago.
pub fn old() -> Vec<Item> {
    let installed = crate::programs::list();
    let auto = crate::autostart::list(&Default::default());
    let mut used: Vec<String> = crate::procs::paths().into_iter().filter_map(|p| p.2).collect();
    used.extend(auto.iter().filter_map(|i| command_exe(&i.command)).filter(|e| Path::new(e).exists()));
    used.extend(shortcuts(|t| Path::new(t).exists()).into_iter().map(|x| x.1));
    let mut out = orphan_folders(&installed, &used, &roots());
    // Only on drives that are there: an unplugged disk isn't an uninstalled app.
    let missing = |t: &str| t.get(..3).is_some_and(|r| Path::new(r).is_dir()) && !Path::new(t).exists();
    out.extend(shortcuts(missing).iter().map(|(f, t)| shortcut_item(f, t, "")));
    out.extend(starters(&auto, "", missing));
    out.extend(platform::firewall("", &missing));
    out.extend(installed.iter().filter(|p| p.broken).flat_map(platform::entry_left).map(|i| Item { program: String::new(), ..i }));
    dedupe(out)
}

pub fn needs_admin(i: &Item) -> bool {
    match i.kind.as_str() {
        "folder" | "shortcut" => {
            let p = i.path.to_lowercase();
            p.contains(r":\program files") || p.contains(r":\programdata\") || p.contains(r"\users\public\")
        }
        "reg" | "value" => i.path.to_uppercase().starts_with("HKLM"),
        "entry" => i.path.starts_with("HKLM"),
        _ => true,
    }
}

/// Last check before deleting: refuses anything shared or belonging to Windows,
/// whatever the list said.
pub fn check(i: &Item, installed: &[Program]) -> Result<(), String> {
    let no = |m: &str| Err(m.to_string());
    if i.path.contains("..") || i.path.contains(['"', '\n', '*', '?']) || i.value.contains('\n') {
        return no("Neplatná cesta.");
    }
    match i.kind.as_str() {
        "folder" => {
            let last = compact(i.path.trim_end_matches('\\').rsplit('\\').next().unwrap_or(""));
            if generic_dir(&i.path) || SHARED.contains(&last.as_str()) || crate::catalog::is_windows_path(&i.path) {
                return no("Tento priečinok používajú aj iné programy, nemažem ho.");
            }
            if let Some(p) = installed.iter().find(|p| p.dir.as_deref().is_some_and(|d| inside(d, &i.path) || inside(&i.path, d))) {
                return Err(format!("Je v ňom nainštalovaný {}, nemažem ho.", p.name));
            }
            Ok(())
        }
        "shortcut" if i.path.to_lowercase().ends_with(".lnk") => Ok(()),
        "reg" => {
            let up = i.path.to_uppercase();
            let rest = ["HKCU\\SOFTWARE\\", "HKLM\\SOFTWARE\\WOW6432NODE\\", "HKLM\\SOFTWARE\\"].iter().find_map(|r| up.strip_prefix(r));
            match rest {
                Some(r) if !r.is_empty() && !SHARED.contains(&compact(r.rsplit('\\').next().unwrap_or("")).as_str()) && !r.starts_with("MICROSOFT") && !r.starts_with("CLASSES") && !r.starts_with("POLICIES") && r.split('\\').count() <= 2 => Ok(()),
                _ => no("Tento kľúč registra nemažem."),
            }
        }
        "value" => {
            let p = i.path.to_lowercase();
            if p.ends_with(r"\currentversion\run") || p.ends_with(r"\firewallpolicy\firewallrules") { Ok(()) } else { no("Túto hodnotu registra nemažem.") }
        }
        "service" if !i.path.is_empty() && i.path.chars().all(|c| c.is_alphanumeric() || " ._-{}()+$@&".contains(c)) => Ok(()),
        "task" if i.path.starts_with('\\') && !i.path.to_lowercase().starts_with(r"\microsoft\") => Ok(()),
        "entry" if i.path.contains('|') => Ok(()),
        _ => no("Toto nemažem."),
    }
}

#[cfg(windows)]
mod platform {
    use super::*;
    use std::os::windows::process::CommandExt;
    use winreg::enums::*;
    use winreg::RegKey;

    const NO_WINDOW: u32 = 0x0800_0000;
    const FIREWALL: &str = r"SYSTEM\CurrentControlSet\Services\SharedAccess\Parameters\FirewallPolicy\FirewallRules";

    fn hive(p: &str) -> Option<(RegKey, &str)> {
        let (h, rest) = p.split_once('\\')?;
        Some((RegKey::predef(if h.eq_ignore_ascii_case("HKLM") { HKEY_LOCAL_MACHINE } else { HKEY_CURRENT_USER }), rest))
    }

    pub fn registry(p: &Program, names: &Names, others: &[Names]) -> Vec<Item> {
        let mut out = Vec::new();
        for root in [r"HKCU\SOFTWARE", r"HKLM\SOFTWARE", r"HKLM\SOFTWARE\WOW6432Node"] {
            let kids = |sub: &str| -> Vec<String> {
                let Some((h, rest)) = hive(root) else { return Vec::new() };
                h.open_subkey_with_flags(if sub.is_empty() { rest.to_string() } else { format!(r"{rest}\{sub}") }, KEY_READ | KEY_WOW64_64KEY).map(|k| k.enum_keys().flatten().collect()).unwrap_or_default()
            };
            for (rel, sure) in matching(names, others, &kids) {
                out.push(Item {
                    kind: "reg".into(),
                    title: rel.clone(),
                    path: format!(r"{root}\{rel}"),
                    why: "Nastavenia programu v registri.".into(),
                    sure: if p.role == "game" { "maybe" } else { sure }.into(),
                    program: p.name.clone(),
                    ..Default::default()
                });
            }
        }
        out
    }

    /// Firewall rules for programs that no longer exist.
    pub fn firewall(program: &str, gone: &dyn Fn(&str) -> bool) -> Vec<Item> {
        let Ok(k) = RegKey::predef(HKEY_LOCAL_MACHINE).open_subkey(FIREWALL) else { return Vec::new() };
        k.enum_values()
            .flatten()
            .filter_map(|(name, _)| {
                let v: String = k.get_value(&name).ok()?;
                let part = |p: &str| v.split('|').find_map(|x| x.strip_prefix(p)).map(String::from);
                let app = part("App=")?;
                if app.contains('%') || app.as_bytes().get(1) != Some(&b':') || !gone(&app) {
                    return None;
                }
                Some(Item {
                    kind: "value".into(),
                    path: format!(r"HKLM\{FIREWALL}"),
                    value: name,
                    title: format!("Pravidlo firewallu: {}", part("Name=").filter(|n| !n.starts_with('@')).unwrap_or_else(|| app.rsplit('\\').next().unwrap_or("").to_string())),
                    why: format!("Povoľuje sieť pre {app}, čo už neexistuje."),
                    sure: "sure".into(),
                    program: program.into(),
                    ..Default::default()
                })
            })
            .collect()
    }

    /// The program's line in "Installed apps", when it stayed there.
    pub fn entry_left(p: &Program) -> Vec<Item> {
        let still = crate::programs::list().into_iter().any(|x| x.id == p.id && x.broken);
        still
            .then(|| Item { kind: "entry".into(), path: p.id.clone(), title: format!("Záznam „{}“ medzi nainštalovanými", p.name), why: "Jeho odinštalátor už neexistuje, ostal len riadok v zozname.".into(), sure: "sure".into(), program: p.name.clone(), ..Default::default() })
            .into_iter()
            .collect()
    }

    fn run(exe: &str, args: &[&str]) -> Result<Vec<u8>, String> {
        let root = std::env::var("SystemRoot").unwrap_or_else(|_| r"C:\Windows".into());
        let o = std::process::Command::new(Path::new(&root).join("System32").join(exe)).args(args).creation_flags(NO_WINDOW).output().map_err(|e| e.to_string())?;
        if o.status.success() {
            Ok(o.stdout)
        } else {
            let e = crate::autostart::decode(&o.stderr);
            Err(e.trim().lines().last().unwrap_or("Nepodarilo sa.").to_string())
        }
    }

    pub fn backup_dir() -> Result<PathBuf, String> {
        let d = super::env("LOCALAPPDATA").ok_or("Chýba priečinok používateľa.")?.join("WhatsInside").join("backup");
        std::fs::create_dir_all(&d).map_err(|e| e.to_string())?;
        Ok(d)
    }

    fn backup_file(name: &str, ext: &str) -> Result<PathBuf, String> {
        let t = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_millis()).unwrap_or(0);
        let safe: String = name.chars().map(|c| if c.is_alphanumeric() || c == '-' { c } else { '_' }).take(60).collect();
        Ok(backup_dir()?.join(format!("{t}-{safe}.{ext}")))
    }

    fn export_key(key: &str) -> Result<(), String> {
        let f = backup_file(key.rsplit('\\').next().unwrap_or("key"), "reg")?;
        run("reg.exe", &["export", key, &f.to_string_lossy(), "/y"]).map(|_| ()).map_err(|e| format!("Zálohu sa nepodarilo vytvoriť, nič som nezmazal ({e})."))
    }

    pub fn remove(i: &Item) -> Result<Done, String> {
        check(i, &crate::programs::list().into_iter().filter(|p| !p.broken).collect::<Vec<_>>())?;
        let saved = |s: &str| Done { freed: None, note: Some(s.to_string()) };
        match i.kind.as_str() {
            "folder" | "shortcut" => crate::files::to_bin(&i.path, i.permanent).map(|f| Done { freed: Some(f), note: None }),
            "reg" => {
                export_key(&i.path)?;
                let (h, rest) = hive(&i.path).ok_or("Neplatný kľúč.")?;
                let (parent, name) = rest.rsplit_once('\\').ok_or("Neplatný kľúč.")?;
                h.open_subkey_with_flags(parent, KEY_READ | KEY_WRITE | KEY_WOW64_64KEY).and_then(|k| k.delete_subkey_all(name)).map_err(|e| e.to_string())?;
                Ok(saved("Kľúč registra zmazaný, záloha je uložená"))
            }
            "value" => {
                export_key(&i.path)?;
                let (h, rest) = hive(&i.path).ok_or("Neplatný kľúč.")?;
                h.open_subkey_with_flags(rest, KEY_SET_VALUE | KEY_WOW64_64KEY).and_then(|k| k.delete_value(&i.value)).map_err(|e| e.to_string())?;
                Ok(saved("Záznam zmazaný, záloha je uložená"))
            }
            "service" => {
                export_key(&format!(r"HKLM\SYSTEM\CurrentControlSet\Services\{}", i.path))?;
                let _ = run("sc.exe", &["stop", &i.path]);
                run("sc.exe", &["delete", &i.path])?;
                Ok(saved("Služba odstránená, záloha je uložená"))
            }
            "task" => {
                let xml = run("schtasks.exe", &["/query", "/xml", "/tn", &i.path])?;
                std::fs::write(backup_file(&i.path, "xml")?, xml).map_err(|e| e.to_string())?;
                run("schtasks.exe", &["/delete", "/tn", &i.path, "/f"])?;
                Ok(saved("Naplánovaná úloha odstránená, záloha je uložená"))
            }
            "entry" => {
                let (h, name) = i.path.split_once('|').ok_or("Neplatný záznam.")?;
                let base = match h {
                    "HKLM32" => r"HKLM\SOFTWARE\WOW6432Node",
                    "HKLM64" => r"HKLM\SOFTWARE",
                    _ => r"HKCU\SOFTWARE",
                };
                export_key(&format!(r"{base}\Microsoft\Windows\CurrentVersion\Uninstall\{name}"))?;
                crate::programs::delete_entry(&i.path)?;
                Ok(saved("Záznam odstránený, záloha je uložená"))
            }
            _ => Err("Toto nemažem.".into()),
        }
    }
}

#[cfg(not(windows))]
mod platform {
    use super::*;
    pub fn registry(_: &Program, _: &Names, _: &[Names]) -> Vec<Item> {
        Vec::new()
    }
    pub fn firewall(_: &str, _: &dyn Fn(&str) -> bool) -> Vec<Item> {
        Vec::new()
    }
    pub fn entry_left(_: &Program) -> Vec<Item> {
        Vec::new()
    }
    pub fn backup_dir() -> Result<PathBuf, String> {
        Err("Len na Windows.".into())
    }
    pub fn remove(_: &Item) -> Result<Done, String> {
        Err("Len na Windows.".into())
    }
}

#[cfg_attr(not(windows), allow(unused_imports))]
pub use platform::{backup_dir, remove};

#[cfg(test)]
mod tests {
    use super::*;

    fn prog(name: &str, publisher: &str, dir: Option<&str>) -> Program {
        Program { id: format!("HKLM64|{name}"), name: name.into(), publisher: publisher.into(), dir: dir.map(Into::into), role: "app".into(), ..Default::default() }
    }

    #[test]
    fn understands_names() {
        assert_eq!(bare_name("Mozilla Firefox (x64 sk) 140.0"), "Mozilla Firefox");
        assert_eq!(bare_name("OBS Studio 30.2.1 (64-bit)"), "OBS Studio");
        assert_eq!(bare_name("7-Zip 24.08 (x64)"), "7-Zip");
        assert_eq!(bare_name("Portal 2"), "Portal 2");
        let n = names_of(&prog("Mozilla Firefox (x64 sk)", "Mozilla", Some(r"C:\Program Files\Mozilla Firefox")));
        assert_eq!((n.hit("Mozilla Firefox"), n.hit("Firefox"), n.hit("Mozilla")), (Some("sure"), Some("likely"), None));
        // Nothing claims shared or meaningless names.
        let v = names_of(&prog("Launcher", "Google LLC", Some(r"C:\Program Files\Google")));
        assert!(v.hit("Google").is_none() && v.hit("Launcher").is_none());
    }

    #[test]
    fn matches_only_its_own() {
        let kids = |sub: &str| -> Vec<String> {
            match sub {
                "" => vec!["VideoStudio Pro", "Acme", "Microsoft", "acme video", "Other"],
                "Acme" => vec!["VideoStudio Pro", "Paint"],
                _ => vec![],
            }
            .into_iter()
            .map(String::from)
            .collect()
        };
        let gone = names_of(&prog("Acme VideoStudio Pro 12.1", "Acme, Inc.", None));
        let paint = names_of(&prog("Acme Paint", "Acme, Inc.", None));
        assert_eq!(matching(&gone, &[paint.clone()], &kids), [("VideoStudio Pro".to_string(), "likely"), (r"Acme\VideoStudio Pro".to_string(), "sure")]);
        // Same program still installed in another version: hands off.
        assert!(matching(&gone, &[names_of(&prog("VideoStudio Pro 13", "Acme", None))], &kids).is_empty());
        // The publisher's folder goes only when it held nothing else.
        let only = |s: &str| if s.is_empty() { vec!["Acme".to_string()] } else { vec!["VideoStudio Pro".to_string()] };
        assert_eq!(matching(&gone, &[], &only), [("Acme".to_string(), "sure")]);
        assert_eq!(matching(&gone, &[paint], &only), [(r"Acme\VideoStudio Pro".to_string(), "sure")]);
    }

    #[test]
    fn guesses_folders_of_msi_packages() {
        let kids = |s: &str| -> Vec<String> { match s { "" => vec!["Google", "nodejs", "Mongo"], "Google" => vec!["Chrome", "Update"], _ => vec![] }.into_iter().map(String::from).collect() };
        assert_eq!(guess_dir(&prog("Google Chrome", "Google LLC", None), &kids).as_deref(), Some(r"Google\Chrome"));
        assert_eq!(guess_dir(&prog("Node.js", "Node.js Foundation", None), &kids).as_deref(), Some("nodejs"));
        assert_eq!(guess_dir(&prog("Google Earth", "Google LLC", None), &kids), None);
    }

    #[test]
    fn paths_inside_folders() {
        assert!(inside(r"C:\A\b.exe", r"c:\a\") && inside(r"C:\A", r"C:\A"));
        assert!(!inside(r"C:\AB\b.exe", r"C:\A") && !inside(r"C:\A", "") && !inside(r"C:\", r"C:\A"));
    }

    #[test]
    fn reads_shortcuts() {
        let mut b = vec![0u8; 0x4C];
        b[0] = 0x4C;
        b[0x14] = 3; // id list + link info
        b.extend([4, 0, 9, 9, 9, 9]);
        let at = b.len();
        let mut info = vec![0u8; 0x1C];
        info[4] = 0x1C;
        info[16] = 0x1C;
        info.extend(b"C:\\Apps\\Old\\old.exe\0");
        b.extend(info);
        assert_eq!(shortcut_target(&b).as_deref(), Some(r"C:\Apps\Old\old.exe"));
        // Unicode variant wins when present.
        let mut u = b[..at].to_vec();
        let mut info = vec![0u8; 0x24];
        info[4] = 0x24;
        info[16] = 0x24;
        info[28] = 0x24;
        info.extend("C:\\Hry\\Žltá\\a.exe\0".encode_utf16().flat_map(|c| c.to_le_bytes()));
        u.extend(info);
        assert_eq!(shortcut_target(&u).as_deref(), Some(r"C:\Hry\Žltá\a.exe"));
        assert!(shortcut_target(&b[..60]).is_none() && shortcut_target(b"junk").is_none());
    }

    #[test]
    fn finds_folders_on_disk() {
        let base = std::env::temp_dir().join(format!("wi-left-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&base);
        let (pf, ad) = (base.join("pf"), base.join("ad"));
        for d in [ad.join("OldApp"), ad.join("Keep Me"), pf.join("Empty Thing"), pf.join("Mystery"), pf.join("Rest"), pf.join("Common Files"), pf.join("Used"), pf.join("Keep Me")] {
            std::fs::create_dir_all(d).unwrap();
        }
        std::fs::write(ad.join("OldApp/settings.json"), b"{}").unwrap();
        std::fs::write(pf.join("Mystery/tool.exe"), b"MZ").unwrap();
        std::fs::write(pf.join("Rest/readme.txt"), b"hi").unwrap();
        std::fs::write(pf.join("Used/x.exe"), b"MZ").unwrap();
        let keep = prog("Keep Me", "Someone", None);
        let p = prog("OldApp 3.1", "", None);
        let roots = [(pf.clone(), false), (ad.clone(), true)];
        let f = find_folders(&p, &names_of(&p), &[names_of(&keep)], &[keep.clone()], &roots);
        assert_eq!(f.iter().map(|i| (i.title.as_str(), i.sure.as_str(), i.size)).collect::<Vec<_>>(), [("OldApp", "maybe", 2)]);
        assert!(f[0].data);
        // An empty folder holds nothing to lose.
        let _ = std::fs::remove_file(ad.join("OldApp/settings.json"));
        assert_eq!(find_folders(&p, &names_of(&p), &[], &[], &roots)[0].sure, "sure");
        std::fs::write(ad.join("OldApp/settings.json"), b"{}").unwrap();
        // A game's data may hold saves.
        let g = Program { role: "game".into(), ..p.clone() };
        assert_eq!(find_folders(&g, &names_of(&g), &[], &[], &roots)[0].sure, "maybe");
        let mut o = orphan_folders(&[keep], &[pf.join("Used").join("x.exe").to_string_lossy().replace('/', "\\")], &[(pf, false)]);
        // Paths are joined with '/' here, so the running app needs the same form.
        o.retain(|i| i.title != "Used");
        o.sort_by(|a, b| a.title.cmp(&b.title));
        assert_eq!(o.iter().map(|i| (i.title.as_str(), i.sure.as_str())).collect::<Vec<_>>(), [("Empty Thing", "sure"), ("Mystery", "maybe"), ("Rest", "likely")]);
        let _ = std::fs::remove_dir_all(&base);
    }

    #[test]
    fn last_check_refuses_shared_things() {
        let it = |kind: &str, path: &str| Item { kind: kind.into(), path: path.into(), ..Default::default() };
        for (k, p) in [
            ("folder", r"C:\Program Files"), ("folder", r"C:\Program Files\Common Files"), ("folder", r"C:\ProgramData\Microsoft"), ("folder", r"C:\Windows\System32"), ("folder", r"C:\Users\a\AppData\Local"), ("folder", r"C:\Program Files\X\.."),
            ("reg", r"HKLM\SOFTWARE\Microsoft"), ("reg", r"HKLM\SOFTWARE\Microsoft\Windows"), ("reg", r"HKLM\SOFTWARE"), ("reg", r"HKLM\SYSTEM\CurrentControlSet"), ("reg", r"HKCU\Software\Classes"), ("reg", r"HKLM\SOFTWARE\WOW6432Node"), ("reg", r"HKLM\SOFTWARE\WOW6432Node\Microsoft\X"),
            ("value", r"HKLM\SYSTEM\Setup"), ("task", r"\Microsoft\Windows\X"), ("service", "a\" & calc"), ("shortcut", r"C:\Users\a\x.docx"), ("nonsense", "x"),
        ] {
            assert!(check(&it(k, p), &[]).is_err(), "{k} {p}");
        }
        for (k, p) in [("folder", r"C:\Program Files\OldApp"), ("reg", r"HKCU\Software\OldApp"), ("reg", r"HKLM\SOFTWARE\Acme\OldApp"), ("task", r"\OldApp Update"), ("service", "OldAppSvc"), ("value", r"HKCU\SOFTWARE\Microsoft\Windows\CurrentVersion\Run"), ("entry", "HKLM64|X")] {
            assert!(check(&it(k, p), &[]).is_ok(), "{k} {p}");
        }
        // Somebody else lives in it.
        let inst = prog("Living", "", Some(r"C:\Program Files\Acme\Living"));
        assert!(check(&it("folder", r"C:\Program Files\Acme"), &[inst]).is_err());
        assert!(needs_admin(&it("folder", r"C:\Program Files\X")) && !needs_admin(&it("folder", r"C:\Users\a\AppData\Roaming\X")) && !needs_admin(&it("reg", r"HKCU\Software\X")));
    }
}
