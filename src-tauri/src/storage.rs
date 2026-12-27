//! Disk usage: a parallel scan that builds a compact tree, plus the things
//! people actually want to find in it: biggest files, what belongs to which
//! game or program, old files, and caches that are safe to clear.
//!
//! The only thing deleted from here is the content of known cache folders
//! (`clean_contents`). User files go through `files`.

use rayon::prelude::*;
use serde::{Deserialize, Serialize};
use std::cmp::Reverse;
use std::collections::{BinaryHeap, HashMap};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering::Relaxed};
use std::sync::{Arc, Mutex};
use std::time::{Instant, SystemTime, UNIX_EPOCH};

/// Files smaller than this are folded into one "small files" entry per
/// folder. Keeps memory low on disks with millions of tiny files.
const BIG_FILE: u64 = 1 << 20;
const TOP_FILES: usize = 100;
const NONE: u32 = u32::MAX;

/// Days since 1970 – enough precision for "how old is this", half the memory of a timestamp.
fn days(t: SystemTime) -> u32 {
    t.duration_since(UNIX_EPOCH)
        .map(|d| (d.as_secs() / 86_400) as u32)
        .unwrap_or(0)
}
pub fn today() -> u32 {
    days(SystemTime::now())
}

// ---------------------------------------------------------------- scan phase

struct ScanFile {
    name: String,
    size: u64,
    mtime: u32,
}

struct ScanDir {
    name: String,
    size: u64,
    files: u64,
    mtime: u32,
    small_size: u64,
    small_count: u64,
    dirs: Vec<ScanDir>,
    big: Vec<ScanFile>,
}

#[derive(Default)]
pub struct Progress {
    pub files: AtomicU64,
    pub dirs: AtomicU64,
    pub bytes: AtomicU64,
    pub errors: AtomicU64,
    pub cloud_bytes: AtomicU64,
}

struct Ctx {
    progress: Arc<Progress>,
    cancel: Arc<AtomicBool>,
    top: Mutex<BinaryHeap<Reverse<(u64, String)>>>,
    top_min: AtomicU64,
}

impl Ctx {
    fn new(progress: Arc<Progress>, cancel: Arc<AtomicBool>) -> Ctx {
        Ctx {
            progress,
            cancel,
            top: Mutex::new(BinaryHeap::new()),
            top_min: AtomicU64::new(0),
        }
    }

    fn offer_top(&self, size: u64, path: &Path) {
        if size <= self.top_min.load(Relaxed) {
            return;
        }
        let mut heap = self.top.lock().unwrap();
        heap.push(Reverse((size, path.to_string_lossy().into_owned())));
        if heap.len() > TOP_FILES {
            heap.pop();
        }
        if heap.len() == TOP_FILES {
            if let Some(Reverse((min, _))) = heap.peek() {
                self.top_min.store(*min, Relaxed);
            }
        }
    }
}

/// Size the file actually takes. Cloud placeholders (OneDrive "online
/// only") report their full size but occupy almost nothing on disk.
#[cfg(windows)]
fn disk_len(meta: &std::fs::Metadata, ctx: &Ctx) -> u64 {
    use std::os::windows::fs::MetadataExt;
    const OFFLINE: u32 = 0x1000;
    const RECALL_ON_OPEN: u32 = 0x40000;
    const RECALL_ON_DATA_ACCESS: u32 = 0x40_0000;
    if meta.file_attributes() & (OFFLINE | RECALL_ON_OPEN | RECALL_ON_DATA_ACCESS) != 0 {
        ctx.progress.cloud_bytes.fetch_add(meta.len(), Relaxed);
        0
    } else {
        meta.len()
    }
}

#[cfg(not(windows))]
fn disk_len(meta: &std::fs::Metadata, _ctx: &Ctx) -> u64 {
    meta.len()
}

fn scan_dir(path: &Path, name: String, ctx: &Ctx) -> ScanDir {
    let mut d = ScanDir {
        name,
        size: 0,
        files: 0,
        mtime: 0,
        small_size: 0,
        small_count: 0,
        dirs: Vec::new(),
        big: Vec::new(),
    };
    if ctx.cancel.load(Relaxed) {
        return d;
    }
    let entries = match std::fs::read_dir(path) {
        Ok(e) => e,
        Err(_) => {
            ctx.progress.errors.fetch_add(1, Relaxed);
            return d;
        }
    };
    let mut subdirs: Vec<(PathBuf, String)> = Vec::new();
    for entry in entries.flatten() {
        let Ok(ft) = entry.file_type() else { continue };
        // Junctions and symlinks point elsewhere: counting them would
        // double-count or loop forever.
        if ft.is_symlink() {
            continue;
        }
        let name = entry.file_name().to_string_lossy().into_owned();
        if ft.is_dir() {
            subdirs.push((entry.path(), name));
        } else if let Ok(meta) = entry.metadata() {
            let len = disk_len(&meta, ctx);
            let mtime = meta.modified().map(days).unwrap_or(0);
            d.size += len;
            d.files += 1;
            d.mtime = d.mtime.max(mtime);
            if len >= BIG_FILE {
                ctx.offer_top(len, &entry.path());
                d.big.push(ScanFile {
                    name,
                    size: len,
                    mtime,
                });
            } else {
                d.small_size += len;
                d.small_count += 1;
            }
        }
    }
    ctx.progress.files.fetch_add(d.files, Relaxed);
    ctx.progress.bytes.fetch_add(d.size, Relaxed);
    ctx.progress.dirs.fetch_add(1, Relaxed);

    d.dirs = subdirs
        .into_par_iter()
        .map(|(p, n)| scan_dir(&p, n, ctx))
        .collect();
    for sub in &d.dirs {
        d.size += sub.size;
        d.files += sub.files;
        d.mtime = d.mtime.max(sub.mtime);
    }
    d
}

/// Same result as `scan_dir`, built from MFT entries instead of walking
/// folders. `root` is the record of the scanned folder (5 = drive root).
fn scan_from_volume(v: &crate::mft::Volume, root: u32, root_path: &str, ctx: &Ctx) -> ScanDir {
    let n = v.entries.len();
    let mut kids: Vec<Vec<u32>> = vec![Vec::new(); n];
    for (i, e) in v.entries.iter().enumerate() {
        if let Some(e) = e {
            let p = e.parent as usize;
            if p < n && p != i && v.entries[p].as_ref().is_some_and(|d| d.dir) {
                kids[p].push(i as u32);
            }
        }
    }
    let mut seen = vec![false; n];
    fn build(v: &crate::mft::Volume, kids: &[Vec<u32>], seen: &mut [bool], id: u32, name: String, path: &str, ctx: &Ctx) -> ScanDir {
        let mut d = ScanDir { name, size: 0, files: 0, mtime: 0, small_size: 0, small_count: 0, dirs: Vec::new(), big: Vec::new() };
        seen[id as usize] = true;
        for &c in &kids[id as usize] {
            if seen[c as usize] {
                continue;
            }
            let Some(e) = v.entries[c as usize].as_ref() else { continue };
            if e.dir {
                let child_path = format!("{path}\\{}", e.name);
                let sub = build(v, kids, seen, c, e.name.clone(), &child_path, ctx);
                d.size += sub.size;
                d.files += sub.files;
                d.mtime = d.mtime.max(sub.mtime);
                d.dirs.push(sub);
            } else {
                seen[c as usize] = true;
                if e.cloud {
                    continue;
                }
                d.size += e.size;
                d.files += 1;
                d.mtime = d.mtime.max(e.mtime);
                if e.size >= BIG_FILE {
                    ctx.offer_top(e.size, Path::new(&format!("{path}\\{}", e.name)));
                    d.big.push(ScanFile { name: e.name.clone(), size: e.size, mtime: e.mtime });
                } else {
                    d.small_size += e.size;
                    d.small_count += 1;
                }
                ctx.progress.files.fetch_add(1, Relaxed);
                ctx.progress.bytes.fetch_add(e.size, Relaxed);
            }
        }
        ctx.progress.dirs.fetch_add(1, Relaxed);
        d
    }
    let root_path = root_path.trim_end_matches(['\\', '/']);
    build(v, &kids, &mut seen, root, root_path.to_string(), root_path, ctx)
}

// ---------------------------------------------------------------- labels

#[derive(Serialize, Clone, Copy, PartialEq, Eq, Debug)]
#[serde(rename_all = "snake_case")]
pub enum TagKind {
    Game,
    App,
    AppData,
    System,
    Cache,
}

#[derive(Serialize, Clone, Debug)]
pub struct Tag {
    pub kind: TagKind,
    pub label: String,
    /// Launcher or store, e.g. "Steam".
    pub source: Option<&'static str>,
}

/// Game libraries: (lower-case parent path suffix, store name).
const GAME_LIBS: &[(&str, &str)] = &[
    (r"\steamapps\common", "Steam"),
    (r"\epic games", "Epic Games"),
    (r"\xboxgames", "Xbox"),
    (r"\gog galaxy\games", "GOG"),
    (r"\gog games", "GOG"),
    (r"\riot games", "Riot"),
    (r"\ubisoft game launcher\games", "Ubisoft"),
    (r"\ubisoft\ubisoft game launcher\games", "Ubisoft"),
    (r"\ea games", "EA"),
    (r"\battle.net\games", "Battle.net"),
];

/// Folders inside game libraries that are launchers, not games.
const NOT_GAMES: &[&str] = &[
    "launcher",
    "riot client",
    "directxredist",
    "steamworks shared",
    "epic online services",
];

fn tag_for(parent_lower: &str, name: &str, lower_path: &str, root_lower: &str) -> Option<Tag> {
    let lname = name.to_lowercase();
    for (suffix, store) in GAME_LIBS {
        if parent_lower.ends_with(suffix) {
            if NOT_GAMES.contains(&lname.as_str()) {
                return Some(Tag {
                    kind: TagKind::App,
                    label: name.to_string(),
                    source: Some(store),
                });
            }
            return Some(Tag {
                kind: TagKind::Game,
                label: name.to_string(),
                source: Some(store),
            });
        }
    }
    if parent_lower.ends_with(r"\program files") || parent_lower.ends_with(r"\program files (x86)")
    {
        let kind =
            if lname == "windowsapps" || lname == "common files" || lname.starts_with("windows ") {
                TagKind::System
            } else {
                TagKind::App
            };
        return Some(Tag {
            kind,
            label: name.to_string(),
            source: None,
        });
    }
    if (parent_lower.ends_with(r"\appdata\local")
        || parent_lower.ends_with(r"\appdata\roaming")
        || parent_lower.ends_with(r"\appdata\locallow"))
        && lname != "temp"
    {
        return Some(Tag {
            kind: TagKind::AppData,
            label: name.to_string(),
            source: None,
        });
    }
    let rel = lower_path.strip_prefix(root_lower).unwrap_or(lower_path);
    match rel {
        r"\windows" => Some(Tag {
            kind: TagKind::System,
            label: "Windows".into(),
            source: None,
        }),
        r"\programdata" => Some(Tag {
            kind: TagKind::AppData,
            label: "Dáta programov".into(),
            source: None,
        }),
        _ => None,
    }
}

// ---------------------------------------------------------------- tree

#[derive(Serialize, Clone, Copy, PartialEq, Eq, Debug)]
#[serde(rename_all = "snake_case")]
pub enum Kind {
    Dir,
    File,
    /// All files under 1 MB in one folder, folded together.
    Small,
    /// "Everything else" when a list is cut short (only in views).
    Other,
}

struct Node {
    name: Box<str>,
    size: u64,
    files: u64,
    mtime: u32,
    parent: u32,
    kind: Kind,
    children: Vec<u32>,
}

#[derive(Serialize, Clone, Debug)]
pub struct CacheHit {
    pub label: &'static str,
    pub hint: &'static str,
    pub how: &'static str,
    pub path: String,
    pub size: u64,
    pub files: u64,
    pub id: u32,
}

#[derive(Serialize, Clone, Debug)]
pub struct TopFile {
    pub path: String,
    pub size: u64,
}

#[derive(Serialize, Clone, Debug)]
pub struct Owned {
    pub id: u32,
    pub label: String,
    pub source: Option<&'static str>,
    pub path: String,
    pub size: u64,
    /// Days since anything inside changed.
    pub age_days: u32,
}

#[derive(Serialize, Clone, Debug, Default)]
pub struct Owners {
    pub games: Vec<Owned>,
    pub apps: Vec<Owned>,
    pub games_total: u64,
}

#[derive(Serialize, Clone, Debug)]
pub struct OldFile {
    pub id: u32,
    pub path: String,
    pub size: u64,
    pub age_days: u32,
    /// "installer" for setup files and archives in Downloads, "old" otherwise.
    pub reason: &'static str,
}

#[derive(Serialize, Clone, Debug)]
pub struct Hit {
    pub id: u32,
    pub parent: u32,
    pub name: String,
    pub path: String,
    pub size: u64,
    pub kind: Kind,
    pub age_days: u32,
    pub owner: Option<String>,
}

pub struct Tree {
    /// Folder sizes from the previous scan of the same place.
    pub prev: Option<Snapshot>,
    nodes: Vec<Node>,
    root_path: String,
    tags: HashMap<u32, Tag>,
    today: u32,
    pub top_files: Vec<TopFile>,
    pub caches: Vec<CacheHit>,
    pub old_files: Vec<OldFile>,
}

pub struct CacheRule {
    /// Lower-case end of the path, `*` stands for one folder of any name;
    /// a leading `=` means "folder named exactly".
    matches: &'static [&'static str],
    pub label: &'static str,
    pub hint: &'static str,
    /// How WhatsInside may clean it: "contents" (delete what's inside),
    /// "careful" (same, but say what you lose), "bin" (empty the Recycle
    /// Bin) or "windows" (removed by Windows' own Disk Cleanup).
    pub how: &'static str,
    /// Programs that must not be running while their cache is deleted.
    pub apps: &'static [&'static str],
    /// Leave what changed in the last day: installers and renders in
    /// progress keep their files here without holding them open.
    pub skip_fresh: bool,
}

pub const CACHE_RULES: &[CacheRule] = &[
    CacheRule {
        matches: &["=cacheclip"],
        label: "DaVinci Resolve – render cache",
        hint: "Resolve si ju vytvorí znova, pri rozrobených projektoch to chvíľu trvá. Najprv ho zavri.",
        how: "careful",
        apps: &["resolve.exe"],
        skip_fresh: false,
    },
    CacheRule {
        matches: &["=optimizedmedia"],
        label: "DaVinci Resolve – optimalizované médiá",
        hint: "Nie sú to originály, ale ich znovuvytvorenie trvá dlho. Maž len pri projektoch, na ktorých už nerobíš.",
        how: "careful",
        apps: &["resolve.exe"],
        skip_fresh: false,
    },
    CacheRule {
        matches: &["=proxymedia"],
        label: "DaVinci Resolve – proxy",
        hint: "Nie sú to originály. Maž len pri projektoch, na ktorých už nerobíš.",
        how: "careful",
        apps: &["resolve.exe"],
        skip_fresh: false,
    },
    CacheRule {
        matches: &[r"\adobe\common\media cache files", r"\adobe\common\media cache", r"\adobe\common\peak files"],
        label: "Adobe – media cache (Premiere, After Effects)",
        hint: "Bezpečné zmazať, keď Adobe appky nebežia. Vytvorí sa znova pri otvorení projektu.",
        how: "contents",
        apps: &["afterfx.exe", "adobe premiere pro.exe", "adobe media encoder.exe", "adobe audition.exe"],
        skip_fresh: false,
    },
    CacheRule {
        matches: &[r"\after effects disk cache", r"\adobe\after effects\disk cache", r"\aedisk cache"],
        label: "After Effects – disk cache",
        hint: "Bezpečné zmazať (Edit → Purge → All Memory & Disk Cache).",
        how: "contents",
        apps: &["afterfx.exe"],
        skip_fresh: false,
    },
    CacheRule {
        matches: &[r"\nvidia\dxcache", r"\nvidia\glcache", r"\nvidia corporation\nv_cache", r"\local\d3dscache", r"\amd\dxcache"],
        label: "Shader cache grafiky",
        hint: "Hry si ju vytvoria znova. Prvé spustenie hry potom môže chvíľu sekať.",
        how: "contents",
        apps: &[],
        skip_fresh: false,
    },
    CacheRule {
        matches: &[r"\steamapps\shadercache"],
        label: "Steam – shader cache",
        hint: "Steam si ju stiahne alebo vytvorí znova.",
        how: "contents",
        apps: &[],
        skip_fresh: false,
    },
    CacheRule {
        matches: &[r"\steamapps\downloading"],
        label: "Steam – nedokončené sťahovanie",
        hint: "Zvyšky prerušených aktualizácií. Ak nič nesťahuješ, dá sa zmazať (Steam → Nastavenia → Sťahovanie → Vymazať cache).",
        how: "careful",
        apps: &["steam.exe"],
        skip_fresh: false,
    },
    CacheRule {
        matches: &[r"\windows\softwaredistribution\download"],
        label: "Stiahnuté aktualizácie Windowsu",
        hint: "Už nainštalované aktualizácie. Windows si ich stiahne znova, ak bude treba.",
        how: "contents",
        apps: &[],
        skip_fresh: false,
    },
    CacheRule {
        matches: &[r"\windows.old", r"\$windows.~bt", r"\$windows.~ws"],
        label: "Stará verzia Windowsu",
        hint: "Zostala po veľkej aktualizácii. Odstráni ju Čistenie disku od Windowsu. Potom sa už nedá vrátiť k predchádzajúcej verzii.",
        how: "windows",
        apps: &[],
        skip_fresh: false,
    },
    CacheRule {
        matches: &[r"\windows\minidump", r"\windows\livekernelreports", r"\appdata\local\crashdumps"],
        label: "Výpisy po pádoch",
        hint: "Záznamy po pádoch appiek a systému. Treba ich len pri hľadaní príčiny pádu, inak sa dajú zmazať.",
        how: "careful",
        apps: &[],
        skip_fresh: false,
    },
    CacheRule {
        matches: &[r"\appdata\local\temp", r"\windows\temp"],
        label: "Dočasné súbory",
        hint: "Bezpečné zmazať. Čo sa práve používa alebo sa zmenilo za posledný deň, preskočím.",
        how: "contents",
        apps: &[],
        skip_fresh: true,
    },
    CacheRule {
        matches: &[
            r"\google\chrome\user data\*\cache", r"\google\chrome\user data\*\code cache", r"\google\chrome\user data\*\gpucache",
            r"\microsoft\edge\user data\*\cache", r"\microsoft\edge\user data\*\code cache", r"\microsoft\edge\user data\*\gpucache",
            r"\brave-browser\user data\*\cache", r"\brave-browser\user data\*\code cache",
            r"\vivaldi\user data\*\cache", r"\vivaldi\user data\*\code cache",
            r"\opera software\*\cache", r"\opera software\*\code cache", r"\opera software\*\default\cache",
            r"\mozilla\firefox\profiles\*\cache2",
        ],
        label: "Cache prehliadača",
        hint: "Stránky sa načítajú znova. Heslá, záložky ani prihlásenia sa nestratia. Súbory otvoreného prehliadača preskočím.",
        how: "contents",
        apps: &[],
        skip_fresh: false,
    },
    CacheRule {
        matches: &[r"\appdata\local\spotify\data", r"\appdata\local\spotify\browser\cache"],
        label: "Spotify – cache",
        hint: "Skladby, ktoré si počúval online. Spotify si ich stiahne znova.",
        how: "contents",
        apps: &["spotify.exe"],
        skip_fresh: false,
    },
    CacheRule {
        matches: &[r"\epicgameslauncher\saved\webcache", r"\epicgameslauncher\saved\webcache_4430", r"\epicgameslauncher\saved\webcache_4147", r"\steam\appcache\httpcache", r"\appdata\local\steam\htmlcache"],
        label: "Spúšťače hier – cache",
        hint: "Obrázky a stránky obchodov. Hry ani uložené pozície sa toho netýkajú.",
        how: "contents",
        apps: &["epicgameslauncher.exe", "steam.exe"],
        skip_fresh: false,
    },
    CacheRule {
        matches: &[r"\msteams_8wekyb3d8bbwe\localcache\microsoft\msteams\ebwebview\*\cache", r"\appdata\roaming\microsoft\teams\cache", r"\appdata\roaming\slack\cache", r"\appdata\roaming\code\cache", r"\appdata\roaming\code\cacheddata"],
        label: "Teams, Slack, VS Code – cache",
        hint: "Appky si ju vytvoria znova.",
        how: "contents",
        apps: &["ms-teams.exe", "teams.exe", "slack.exe", "code.exe"],
        skip_fresh: false,
    },
    CacheRule {
        matches: &[r"\appdata\local\npm-cache", r"\appdata\local\pip\cache", r"\appdata\local\yarn\cache", r"\appdata\local\pnpm-cache", r"\.gradle\caches", r"\.cargo\registry\cache", r"\.nuget\packages"],
        label: "Vývojárske nástroje – cache (npm, pip, Gradle…)",
        hint: "Stiahnuté balíky. Pri ďalšom zostavení projektu sa stiahnu znova, potrebuješ na to internet.",
        how: "careful",
        apps: &[],
        skip_fresh: false,
    },
    CacheRule {
        matches: &[r"c:\nvidia\displaydriver", r"c:\amd", r"\programdata\nvidia corporation\downloader", r"\programdata\nvidia corporation\nvidia app\updateframework\ota-artifacts"],
        label: "Staré inštalačky ovládačov grafiky",
        hint: "Rozbalené inštalátory ovládačov, ktoré už máš nainštalované.",
        how: "contents",
        apps: &[],
        skip_fresh: true,
    },
    CacheRule {
        matches: &[r"\microsoft\windows\deliveryoptimization\cache", r"\windows\softwaredistribution\deliveryoptimization"],
        label: "Optimalizácia doručovania",
        hint: "Kúsky aktualizácií, ktoré Windows drží, aby ich mohol poslať iným PC.",
        how: "contents",
        apps: &[],
        skip_fresh: false,
    },
    CacheRule {
        matches: &[r"\microsoft\windows\wer\reportarchive", r"\microsoft\windows\wer\reportqueue"],
        label: "Hlásenia o chybách",
        hint: "Hlásenia o pádoch pripravené pre Microsoft. Záložka Stabilita ich nepotrebuje.",
        how: "contents",
        apps: &[],
        skip_fresh: false,
    },
    CacheRule {
        matches: &[r"\discord\cache", r"\discord\code cache"],
        label: "Discord – cache",
        hint: "Bezpečné zmazať, keď Discord nebeží.",
        how: "contents",
        apps: &["discord.exe"],
        skip_fresh: false,
    },
    CacheRule {
        matches: &[r"\$recycle.bin"],
        label: "Kôš",
        hint: "Súbory, ktoré si už zmazal. Vysypaj Kôš.",
        how: "bin",
        apps: &[],
        skip_fresh: false,
    },
];

/// `path` ends with the folders of `pattern`; `*` matches one of any name.
fn ends_like(path: &str, pattern: &str) -> bool {
    if !pattern.contains('*') {
        // A pattern with a drive letter is a whole path, others start at a folder.
        return if pattern.as_bytes().get(1) == Some(&b':') { path == pattern } else { path.ends_with(pattern) };
    }
    let (mut p, mut q) = (path.rsplit('\\'), pattern.trim_start_matches('\\').rsplit('\\'));
    q.all(|want| p.next().is_some_and(|have| !have.is_empty() && (want == "*" || want == have)))
}

fn match_cache(lower_path: &str, lower_name: &str) -> Option<&'static CacheRule> {
    CACHE_RULES.iter().find(|r| {
        r.matches.iter().any(|m| match m.strip_prefix('=') {
            Some(exact) => lower_name == exact,
            None => ends_like(lower_path, m),
        })
    })
}

/// Resolve can keep optimized media inside CacheClip. That takes hours to
/// make again, so it counts as a cache of its own, not as render cache.
fn separate(rule: &CacheRule, child_lower: &str) -> bool {
    rule.matches == ["=cacheclip"] && matches!(child_lower, "optimizedmedia" | "proxymedia")
}

/// The cache rule a folder falls under, if any. Used to check every path
/// before anything inside it gets deleted.
pub fn clean_rule(path: &str) -> Option<&'static CacheRule> {
    let p = Path::new(path);
    if !p.is_absolute() || p.parent().is_none() || path.contains("..") {
        return None;
    }
    let lower = path.trim_end_matches(['\\', '/']).to_lowercase().replace('/', "\\");
    let name = p.file_name()?.to_string_lossy().to_lowercase();
    match_cache(&lower, &name).or_else(|| {
        // Some people move the user's Temp to another drive.
        let moved = matches!(name.as_str(), "temp" | "tmp") && std::env::var("TEMP").is_ok_and(|t| t.trim_end_matches('\\').to_lowercase() == lower);
        moved.then(|| CACHE_RULES.iter().find(|r| r.label == "Dočasné súbory")).flatten()
    })
}

/// What a folder holds, from one walk over it.
#[derive(Clone, Copy, Default, Debug)]
pub struct FolderInfo {
    pub size: u64,
    pub files: u64,
    pub newest: Option<SystemTime>,
    /// Holds an .exe or .dll.
    pub programs: bool,
}

/// Follows no links; subfolders are read in parallel.
pub fn folder_info(p: &Path) -> FolderInfo {
    walk_info(p, None, &AtomicBool::new(false))
}

/// Same, but gives up (None) at the first file newer than `cutoff`. Folders
/// in use have one near the top, so big ones don't get read to the end.
pub fn unused_info(p: &Path, cutoff: SystemTime) -> Option<FolderInfo> {
    let stop = AtomicBool::new(false);
    let i = walk_info(p, Some(cutoff), &stop);
    (!stop.load(Relaxed)).then_some(i)
}

fn walk_info(p: &Path, cutoff: Option<SystemTime>, stop: &AtomicBool) -> FolderInfo {
    let mut i = FolderInfo::default();
    if stop.load(Relaxed) {
        return i;
    }
    let Ok(rd) = std::fs::read_dir(p) else { return i };
    let mut dirs = Vec::new();
    for e in rd.flatten() {
        match e.file_type() {
            Ok(t) if t.is_symlink() => {}
            Ok(t) if t.is_dir() => dirs.push(e.path()),
            _ => {
                i.files += 1;
                if let Ok(m) = e.metadata() {
                    i.size += m.len();
                    i.newest = i.newest.max(m.modified().ok());
                    if cutoff.is_some() && i.newest > cutoff {
                        stop.store(true, Relaxed);
                        return i;
                    }
                }
                let n = e.file_name().to_string_lossy().to_lowercase();
                i.programs |= n.ends_with(".exe") || n.ends_with(".dll");
            }
        }
    }
    dirs.into_par_iter().map(|d| walk_info(&d, cutoff, stop)).collect::<Vec<_>>().into_iter().fold(i, |a, b| FolderInfo {
        size: a.size + b.size,
        files: a.files + b.files,
        newest: a.newest.max(b.newest),
        programs: a.programs || b.programs,
    })
}

pub fn folder_size(p: &Path) -> u64 {
    folder_info(p).size
}

/// Anything inside changed within the last day.
fn is_fresh(p: &Path, now: SystemTime, depth: u32) -> bool {
    let recent = |m: &std::fs::Metadata| m.modified().ok().is_some_and(|t| now.duration_since(t).map_or(true, |d| d.as_secs() < 86_400));
    let Ok(m) = std::fs::symlink_metadata(p) else { return false };
    if m.is_dir() {
        return depth < 8 && std::fs::read_dir(p).is_ok_and(|rd| rd.flatten().any(|e| is_fresh(&e.path(), now, depth + 1)));
    }
    recent(&m)
}

/// Deletes what's inside a known cache folder (the folder itself stays).
/// Files in use are skipped. Returns the bytes freed.
pub fn clean_contents(path: &str) -> Result<u64, String> {
    let rule = clean_rule(path).ok_or("Tento priečinok nepoznám ako cache, nezmažem ho.")?;
    if rule.how != "contents" && rule.how != "careful" {
        return Err("Toto vie bezpečne vyčistiť len Windows.".into());
    }
    if let Some(app) = crate::procs::running(rule.apps) {
        return Err(format!("Najprv zavri {app}, práve túto cache používa."));
    }
    let now = SystemTime::now();
    let p = Path::new(path);
    let before = folder_size(p);
    let rd = std::fs::read_dir(p).map_err(|e| e.to_string())?;
    for e in rd.flatten() {
        let ep = e.path();
        if (rule.skip_fresh && is_fresh(&ep, now, 0)) || separate(rule, &e.file_name().to_string_lossy().to_lowercase()) {
            continue;
        }
        let _ = match e.file_type() {
            Ok(t) if t.is_dir() && !t.is_symlink() => std::fs::remove_dir_all(&ep),
            _ => std::fs::remove_file(&ep),
        };
    }
    Ok(before.saturating_sub(folder_size(p)))
}

const INSTALLER_EXT: &[&str] = &["exe", "msi", "msix", "iso", "zip", "rar", "7z"];
/// Where old files are expected and not worth flagging.
const OLD_SKIP: &[&str] = &[
    r"\windows\",
    r"\program files",
    r"\programdata\",
    r"\appdata\",
    r"\steamapps\",
    r"\xboxgames\",
    r"\epic games\",
    r"\$recycle.bin",
    r"\windowsapps\",
    r"\riot games\",
];

fn is_installer(lower_name: &str) -> bool {
    lower_name
        .rsplit_once('.')
        .is_some_and(|(_, ext)| INSTALLER_EXT.contains(&ext))
}

struct Build<'a> {
    t: &'a mut Tree,
    root_lower: String,
    old: Vec<OldFile>,
}

impl Tree {
    fn build(root: ScanDir, root_path: &str, top: Vec<TopFile>, today: u32) -> Tree {
        let mut t = Tree {
            prev: None,
            nodes: Vec::new(),
            root_path: root_path.to_string(),
            tags: HashMap::new(),
            today,
            top_files: top,
            caches: Vec::new(),
            old_files: Vec::new(),
        };
        let root_display = root_path.trim_end_matches(['\\', '/']).to_string();
        let mut b = Build {
            root_lower: root_display.to_lowercase(),
            t: &mut t,
            old: Vec::new(),
        };
        b.add_dir(root, NONE, &root_display, "", false);
        let mut old = std::mem::take(&mut b.old);
        old.sort_by_key(|o| Reverse(o.size));
        old.truncate(150);
        t.old_files = old;
        t.caches.sort_by_key(|c| Reverse(c.size));
        t
    }

    fn push_leaf(
        &mut self,
        name: Box<str>,
        size: u64,
        files: u64,
        mtime: u32,
        parent: u32,
        kind: Kind,
    ) -> u32 {
        let id = self.nodes.len() as u32;
        self.nodes.push(Node {
            name,
            size,
            files,
            mtime,
            parent,
            kind,
            children: Vec::new(),
        });
        id
    }

    fn age(&self, mtime: u32) -> u32 {
        if mtime == 0 {
            0
        } else {
            self.today.saturating_sub(mtime)
        }
    }

    pub fn path_of(&self, id: u32) -> String {
        let mut names = Vec::new();
        let mut cur = id;
        while cur != NONE {
            let n = &self.nodes[cur as usize];
            if n.parent == NONE {
                break;
            }
            names.push(n.name.as_ref());
            cur = n.parent;
        }
        if names.is_empty() {
            return self.root_path.clone();
        }
        let mut p = self.root_path.trim_end_matches(['\\', '/']).to_string();
        for n in names.iter().rev() {
            p.push('\\');
            p.push_str(n);
        }
        p
    }

    /// Node of a path inside the scanned folder.
    pub fn find(&self, path: &str) -> Option<u32> {
        let norm = |p: &str| p.trim_end_matches(['\\', '/']).to_lowercase().replace('/', "\\");
        let root = norm(&self.root_path);
        let lower = norm(path);
        let rest = lower.strip_prefix(&root)?;
        let mut cur = 0u32;
        for part in rest.split('\\').filter(|x| !x.is_empty()) {
            cur = *self.nodes[cur as usize]
                .children
                .iter()
                .find(|&&c| self.nodes[c as usize].name.to_lowercase() == part)?;
        }
        Some(cur)
    }

    /// Size of a file or folder in the scan.
    pub fn size_of(&self, path: &str) -> u64 {
        self.find(path).map(|id| self.nodes[id as usize].size).unwrap_or(0)
    }

    /// After cleaning: `freed` bytes are gone from `path` (and all folders
    /// above it). `gone` = the whole item went to the Recycle Bin.
    pub fn shrink(&mut self, path: &str, freed: u64, gone: bool) {
        let Some(id) = self.find(path) else { return };
        let files = if gone { self.nodes[id as usize].files } else { 0 };
        let mut cur = id;
        while cur != NONE {
            let n = &mut self.nodes[cur as usize];
            n.size = n.size.saturating_sub(freed);
            n.files = n.files.saturating_sub(files);
            cur = n.parent;
        }
        let norm = |p: &str| p.to_lowercase().replace('/', "\\");
        let lower = norm(path);
        for c in &mut self.caches {
            if norm(&c.path) == lower {
                c.size = c.size.saturating_sub(freed);
            }
        }
        self.caches.retain(|c| c.size > 0);
        if gone {
            let below = format!("{lower}\\");
            let gone = |p: &str| norm(p) == lower || norm(p).starts_with(&below);
            self.top_files.retain(|f| !gone(&f.path));
            self.old_files.retain(|f| !gone(&f.path));
            self.caches.retain(|c| !gone(&c.path));
        }
    }

    /// Files over 1 MB that could have an identical copy somewhere.
    pub fn duplicate_candidates(&self) -> Vec<crate::files::Candidate> {
        let mut sizes: HashMap<u64, u32> = HashMap::new();
        for n in &self.nodes {
            if n.kind == Kind::File {
                *sizes.entry(n.size).or_default() += 1;
            }
        }
        (0..self.nodes.len() as u32)
            .filter(|&i| {
                let n = &self.nodes[i as usize];
                n.kind == Kind::File && sizes[&n.size] > 1
            })
            .map(|i| crate::files::Candidate { path: self.path_of(i), size: self.nodes[i as usize].size, age_days: self.age(self.nodes[i as usize].mtime) })
            .filter(|c| crate::files::worth_comparing(&c.path.to_lowercase()))
            .collect()
    }

    pub fn contains_path(&self, path: &str) -> bool {
        path.to_lowercase()
            .starts_with(&self.root_path.trim_end_matches(['\\', '/']).to_lowercase())
    }

    /// Nearest labelled ancestor (or the node itself).
    fn owner(&self, id: u32) -> Option<&Tag> {
        let mut cur = id;
        while cur != NONE {
            if let Some(t) = self.tags.get(&cur) {
                return Some(t);
            }
            cur = self.nodes[cur as usize].parent;
        }
        None
    }

    fn view(&self, id: u32, depth: u8, limit: usize) -> NodeView {
        self.view_inner(id, depth, limit, false)
    }

    /// `skip_chains`: for tiles inside the listing, follow single dominant
    /// sub-folders so the preview shows what's really inside.
    fn view_inner(&self, id: u32, depth: u8, limit: usize, skip_chains: bool) -> NodeView {
        let n = &self.nodes[id as usize];
        let mut src = id;
        let mut via = Vec::new();
        if skip_chains && depth > 0 {
            while via.len() < 4 {
                let cn = &self.nodes[src as usize];
                let Some(&big) = cn.children.first() else { break };
                let b = &self.nodes[big as usize];
                if cn.kind != Kind::Dir || b.kind != Kind::Dir || cn.size == 0 || b.size * 5 < cn.size * 4 {
                    break;
                }
                via.push(b.name.to_string());
                src = big;
            }
        }
        let sn = &self.nodes[src as usize];
        let children = if depth == 0 || sn.kind != Kind::Dir {
            None
        } else {
            let mut v: Vec<NodeView> = sn
                .children
                .iter()
                .take(limit)
                .map(|&c| self.view_inner(c, depth - 1, if depth > 1 { 16 } else { limit }, true))
                .collect();
            if sn.children.len() > limit {
                let rest = &sn.children[limit..];
                v.push(NodeView {
                    id: None,
                    name: format!("{} ďalších položiek", rest.len()),
                    size: rest.iter().map(|&c| self.nodes[c as usize].size).sum(),
                    files: rest.iter().map(|&c| self.nodes[c as usize].files).sum(),
                    kind: Kind::Other,
                    age_days: 0,
                    tag: None,
                    children: None,
                    via: Vec::new(),
                });
            }
            Some(v)
        };
        NodeView {
            id: Some(id),
            name: n.name.to_string(),
            size: n.size,
            files: n.files,
            kind: n.kind,
            age_days: self.age(n.mtime),
            tag: self.tags.get(&id).cloned(),
            children,
            via,
        }
    }

    pub fn describe(&self, id: u32) -> Option<Listing> {
        if id as usize >= self.nodes.len() {
            return None;
        }
        let mut crumbs = Vec::new();
        let mut cur = id;
        while cur != NONE {
            let n = &self.nodes[cur as usize];
            let name = if n.parent == NONE {
                self.root_path.trim_end_matches(['\\', '/']).to_string()
            } else {
                n.name.to_string()
            };
            crumbs.push(Crumb { id: cur, name });
            cur = n.parent;
        }
        crumbs.reverse();
        Some(Listing {
            node: self.view(id, 2, 150),
            path: self.path_of(id),
            crumbs,
            owner: self.owner(id).cloned(),
        })
    }

    pub fn owners(&self) -> Owners {
        let mut o = Owners::default();
        for (&id, tag) in &self.tags {
            let n = &self.nodes[id as usize];
            if n.size == 0 {
                continue;
            }
            let item = Owned {
                id,
                label: tag.label.clone(),
                source: tag.source,
                path: self.path_of(id),
                size: n.size,
                age_days: self.age(n.mtime),
            };
            match tag.kind {
                TagKind::Game => o.games.push(item),
                TagKind::App => o.apps.push(item),
                _ => {}
            }
        }
        o.games.sort_by_key(|g| Reverse(g.size));
        o.apps.sort_by_key(|a| Reverse(a.size));
        o.apps.truncate(60);
        o.games_total = o.games.iter().map(|g| g.size).sum();
        o
    }

    /// Case-insensitive search in folder and file names. Every word of the
    /// query has to appear. Files under 1 MB are not kept, so not found.
    pub fn search(&self, query: &str, limit: usize) -> Vec<Hit> {
        let words: Vec<String> = query
            .to_lowercase()
            .split_whitespace()
            .map(str::to_string)
            .collect();
        if words.is_empty() {
            return Vec::new();
        }
        let mut hits: Vec<u32> = self
            .nodes
            .par_iter()
            .enumerate()
            .filter(|(_, n)| matches!(n.kind, Kind::Dir | Kind::File) && n.parent != NONE)
            .filter(|(_, n)| {
                let name = n.name.to_lowercase();
                words.iter().all(|w| name.contains(w.as_str()))
            })
            .map(|(i, _)| i as u32)
            .collect();
        hits.sort_by_key(|&i| Reverse(self.nodes[i as usize].size));
        hits.truncate(limit);
        hits.into_iter()
            .map(|id| {
                let n = &self.nodes[id as usize];
                Hit {
                    id,
                    parent: n.parent,
                    name: n.name.to_string(),
                    path: self.path_of(id),
                    size: n.size,
                    kind: n.kind,
                    age_days: self.age(n.mtime),
                    owner: self.owner(id).map(|t| t.label.clone()),
                }
            })
            .collect()
    }
}

impl Build<'_> {
    fn add_dir(
        &mut self,
        d: ScanDir,
        parent: u32,
        path: &str,
        parent_lower: &str,
        inside_cache: bool,
    ) -> u32 {
        let t = &mut *self.t;
        let id = t.nodes.len() as u32;
        let name: Box<str> = if parent == NONE {
            t.root_path.clone().into()
        } else {
            d.name.clone().into()
        };
        t.nodes.push(Node {
            name,
            size: d.size,
            files: d.files,
            mtime: d.mtime,
            parent,
            kind: Kind::Dir,
            children: Vec::new(),
        });

        let lower = path.to_lowercase();
        let mut in_cache = inside_cache;
        if parent != NONE {
            let own = inside_cache
                && t.caches.last_mut().is_some_and(|c| {
                    let own = c.id == parent && match_cache("", "cacheclip").is_some_and(|r| r.label == c.label && separate(r, &d.name.to_lowercase()));
                    if own {
                        c.size = c.size.saturating_sub(d.size);
                        c.files = c.files.saturating_sub(d.files);
                    }
                    own
                });
            if !inside_cache || own {
                if let Some(rule) = match_cache(&lower, &d.name.to_lowercase()) {
                    if d.size > 0 {
                        t.caches.push(CacheHit {
                            label: rule.label,
                            hint: rule.hint,
                            how: rule.how,
                            path: path.to_string(),
                            size: d.size,
                            files: d.files,
                            id,
                        });
                        t.tags.insert(
                            id,
                            Tag {
                                kind: TagKind::Cache,
                                label: rule.label.to_string(),
                                source: None,
                            },
                        );
                    }
                    in_cache = true;
                }
            }
            if !t.tags.contains_key(&id) {
                if let Some(tag) = tag_for(parent_lower, &d.name, &lower, &self.root_lower) {
                    t.tags.insert(id, tag);
                }
            }
        }

        let today = t.today;
        let in_downloads = lower.contains(r"\downloads");
        let with_sep = format!("{lower}\\");
        let skip_old = OLD_SKIP.iter().any(|s| with_sep.contains(s));
        let mut kids = Vec::with_capacity(d.dirs.len() + d.big.len() + 1);
        for sub in d.dirs {
            let child_path = format!("{}\\{}", path, sub.name);
            kids.push(self.add_dir(sub, id, &child_path, &lower, in_cache));
        }
        let t = &mut *self.t;
        for f in d.big {
            let age = if f.mtime == 0 {
                0
            } else {
                today.saturating_sub(f.mtime)
            };
            let lname = f.name.to_lowercase();
            let reason = if in_downloads && age >= 30 && is_installer(&lname) {
                Some("installer")
            } else if !skip_old && !in_cache && age >= 365 && f.size >= 50 << 20 {
                Some("old")
            } else {
                None
            };
            let fid = t.push_leaf(f.name.clone().into(), f.size, 1, f.mtime, id, Kind::File);
            if let Some(reason) = reason {
                self.old.push(OldFile {
                    id: fid,
                    path: format!("{}\\{}", path, f.name),
                    size: f.size,
                    age_days: age,
                    reason,
                });
            }
            kids.push(fid);
        }
        let t = &mut *self.t;
        if d.small_count > 0 {
            let label = format!("{} menších súborov", d.small_count);
            kids.push(t.push_leaf(
                label.into(),
                d.small_size,
                d.small_count,
                0,
                id,
                Kind::Small,
            ));
        }
        kids.sort_by_key(|k| Reverse(t.nodes[*k as usize].size));
        t.nodes[id as usize].children = kids;
        id
    }
}

#[derive(Serialize, Clone, Debug)]
pub struct NodeView {
    pub id: Option<u32>,
    pub name: String,
    pub size: u64,
    pub files: u64,
    pub kind: Kind,
    pub age_days: u32,
    pub tag: Option<Tag>,
    pub children: Option<Vec<NodeView>>,
    /// Folders skipped because each held almost everything (Steam › steamapps
    /// › common): `children` then belong to the last one.
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub via: Vec<String>,
}

#[derive(Serialize, Clone, Debug)]
pub struct Crumb {
    pub id: u32,
    pub name: String,
}

#[derive(Serialize, Clone, Debug)]
pub struct Listing {
    pub node: NodeView,
    pub path: String,
    pub crumbs: Vec<Crumb>,
    /// Game/program this folder belongs to, if any.
    pub owner: Option<Tag>,
}

// ---------------------------------------------------------------- scanner

#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "snake_case")]
pub enum Phase {
    Idle,
    Scanning,
    Done,
    Cancelled,
}

#[derive(Serialize, Clone, Debug)]
pub struct Status {
    pub phase: Phase,
    pub root: Option<String>,
    /// "mft" (fast, read the file table) or "walk" (folder by folder).
    pub method: String,
    /// Why the fast scan wasn't used, if it was asked for.
    pub note: Option<String>,
    pub files: u64,
    pub dirs: u64,
    pub bytes: u64,
    pub errors: u64,
    pub cloud_bytes: u64,
    pub elapsed_ms: u64,
}

struct Job {
    root: String,
    method: Arc<Mutex<(String, Option<String>)>>,
    started: Instant,
    finished: Option<Instant>,
    progress: Arc<Progress>,
    cancel: Arc<AtomicBool>,
}

/// Returns the drive's MFT entries, or why it couldn't.
pub type FastSource = Box<dyn FnOnce() -> Result<crate::mft::Volume, String> + Send>;

#[derive(Default)]
pub struct Scanner {
    job: Mutex<Option<Job>>,
    tree: Arc<Mutex<Option<Tree>>>,
}

impl Scanner {
    pub fn with_tree_mut<R>(&self, f: impl FnOnce(&mut Tree) -> R) -> Option<R> {
        self.tree.lock().unwrap().as_mut().map(f)
    }
}

impl Scanner {
    pub fn start(&self, root: String) {
        self.start_with(root, None);
    }

    /// `fast` reads the drive's file table instead of walking folders. When
    /// it fails (UAC declined, not NTFS…) the normal scan runs instead.
    pub fn start_with(&self, root: String, fast: Option<FastSource>) {
        self.cancel();
        *self.tree.lock().unwrap() = None;
        let progress = Arc::new(Progress::default());
        let cancel = Arc::new(AtomicBool::new(false));
        let method = Arc::new(Mutex::new((if fast.is_some() { "mft" } else { "walk" }.to_string(), None)));
        *self.job.lock().unwrap() = Some(Job {
            root: root.clone(),
            method: method.clone(),
            started: Instant::now(),
            finished: None,
            progress: progress.clone(),
            cancel: cancel.clone(),
        });
        let tree_slot = self.tree.clone();
        std::thread::spawn(move || {
            let ctx = Ctx::new(progress, cancel.clone());
            let scanned = match fast.map(|f| f()) {
                Some(Ok(vol)) => scan_from_volume(&vol, crate::mft::ROOT, &root, &ctx),
                Some(Err(e)) => {
                    *method.lock().unwrap() = ("walk".into(), Some(e));
                    scan_dir(Path::new(&root), root.clone(), &ctx)
                }
                None => scan_dir(Path::new(&root), root.clone(), &ctx),
            };
            if cancel.load(Relaxed) {
                return;
            }
            let mut top: Vec<TopFile> = ctx
                .top
                .into_inner()
                .unwrap()
                .into_iter()
                .map(|Reverse((size, path))| TopFile { path, size })
                .collect();
            top.sort_by_key(|f| Reverse(f.size));
            let mut tree = Tree::build(scanned, &root, top, today());
            // Compare with last time, then remember this scan for next time.
            tree.prev = load_snapshot(&root);
            let now = SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_secs()).unwrap_or(0);
            save_snapshot(&tree.snapshot(now));
            *tree_slot.lock().unwrap() = Some(tree);
        });
    }

    pub fn cancel(&self) {
        if let Some(job) = self.job.lock().unwrap().as_ref() {
            job.cancel.store(true, Relaxed);
        }
    }

    pub fn status(&self) -> Status {
        let done = self.tree.lock().unwrap().is_some();
        let mut guard = self.job.lock().unwrap();
        let Some(job) = guard.as_mut() else {
            return Status {
                phase: Phase::Idle,
                root: None,
                method: "walk".into(),
                note: None,
                files: 0,
                dirs: 0,
                bytes: 0,
                errors: 0,
                cloud_bytes: 0,
                elapsed_ms: 0,
            };
        };
        if done && job.finished.is_none() {
            job.finished = Some(Instant::now());
        }
        let cancelled = job.cancel.load(Relaxed);
        let end = job.finished.unwrap_or_else(Instant::now);
        let p = &job.progress;
        let (method, note) = job.method.lock().unwrap().clone();
        Status {
            method,
            note,
            phase: if done {
                Phase::Done
            } else if cancelled {
                Phase::Cancelled
            } else {
                Phase::Scanning
            },
            root: Some(job.root.clone()),
            files: p.files.load(Relaxed),
            dirs: p.dirs.load(Relaxed),
            bytes: p.bytes.load(Relaxed),
            errors: p.errors.load(Relaxed),
            cloud_bytes: p.cloud_bytes.load(Relaxed),
            elapsed_ms: end.duration_since(job.started).as_millis() as u64,
        }
    }

    pub fn with_tree<R>(&self, f: impl FnOnce(&Tree) -> R) -> Option<R> {
        self.tree.lock().unwrap().as_ref().map(f)
    }
}

// ---------------------------------------------------------------- growth

#[derive(Serialize, Deserialize, Clone, Debug, Default)]
pub struct Snapshot {
    /// Unix seconds.
    pub at: u64,
    pub root: String,
    /// Folder path (as shown) and size.
    pub items: Vec<(String, u64)>,
}

#[derive(Serialize, Clone, Debug, PartialEq)]
pub struct GrowthItem {
    pub path: String,
    pub before: u64,
    pub after: u64,
    pub delta: i64,
}

#[derive(Serialize, Clone, Debug, Default)]
pub struct Growth {
    /// Unix seconds of the previous scan; 0 = no previous scan yet.
    pub since: u64,
    pub total_before: u64,
    pub total_after: u64,
    pub items: Vec<GrowthItem>,
}

impl Tree {
    /// Folders down to 4 levels that hold at least 50 MB.
    pub fn snapshot(&self, at: u64) -> Snapshot {
        let mut items = Vec::new();
        let mut stack = vec![(0u32, 0u8)];
        while let Some((id, depth)) = stack.pop() {
            let n = &self.nodes[id as usize];
            if n.kind != Kind::Dir || n.size < 50 << 20 {
                continue;
            }
            items.push((self.path_of(id), n.size));
            if depth < 4 {
                stack.extend(n.children.iter().map(|&c| (c, depth + 1)));
            }
        }
        Snapshot { at, root: self.root_path.clone(), items }
    }

    pub fn growth(&self) -> Growth {
        let Some(prev) = &self.prev else { return Growth::default() };
        let now = self.snapshot(0);
        let mut g = growth_between(prev, &now);
        g.since = prev.at;
        g
    }
}

/// What changed between two snapshots: the deepest folders that explain
/// each change, so "Users +30 GB" doesn't hide "CacheClip +28 GB".
pub fn growth_between(before: &Snapshot, after: &Snapshot) -> Growth {
    let key = |p: &str| p.to_lowercase();
    let b: HashMap<String, (String, u64)> = before.items.iter().map(|(p, s)| (key(p), (p.clone(), *s))).collect();
    let a: HashMap<String, (String, u64)> = after.items.iter().map(|(p, s)| (key(p), (p.clone(), *s))).collect();
    let mut all: Vec<(String, String, u64, u64)> = Vec::new();
    for (k, (p, s)) in &a {
        all.push((k.clone(), p.clone(), b.get(k).map(|x| x.1).unwrap_or(0), *s));
    }
    for (k, (p, s)) in &b {
        if !a.contains_key(k) {
            all.push((k.clone(), p.clone(), *s, 0));
        }
    }
    let total_before = before.items.first().map(|x| x.1).unwrap_or(0);
    let total_after = after.items.first().map(|x| x.1).unwrap_or(0);
    const MIN: i64 = 256 << 20;
    let mut cand: Vec<(String, GrowthItem)> = all
        .into_iter()
        .map(|(k, p, bs, as_)| (k, GrowthItem { path: p, before: bs, after: as_, delta: as_ as i64 - bs as i64 }))
        .filter(|(_, g)| g.delta.abs() >= MIN)
        .collect();
    cand.sort_by_key(|(k, _)| std::cmp::Reverse(k.matches('\\').count()));
    let mut chosen: Vec<(String, GrowthItem)> = Vec::new();
    for (k, g) in cand {
        let prefix = format!("{k}\\");
        let explained: i64 = chosen
            .iter()
            .filter(|(ck, cg)| ck.starts_with(&prefix) && cg.delta.signum() == g.delta.signum())
            .map(|(_, cg)| cg.delta)
            .sum();
        if (explained.abs() as f64) < 0.7 * g.delta.abs() as f64 {
            chosen.push((k, g));
        }
    }
    let mut items: Vec<GrowthItem> = chosen.into_iter().map(|(_, g)| g).collect();
    items.sort_by_key(|g| std::cmp::Reverse(g.delta.abs()));
    items.truncate(25);
    Growth { since: before.at, total_before, total_after, items }
}

fn snapshot_file(root: &str) -> Option<PathBuf> {
    let key: String = root.to_lowercase().chars().map(|c| if c.is_ascii_alphanumeric() { c } else { '_' }).collect();
    std::env::var("LOCALAPPDATA").ok().map(|d| PathBuf::from(d).join("WhatsInside").join("snapshots").join(format!("{key}.json")))
}

fn load_snapshot(root: &str) -> Option<Snapshot> {
    serde_json::from_slice(&std::fs::read(snapshot_file(root)?).ok()?).ok()
}

fn save_snapshot(s: &Snapshot) {
    let Some(p) = snapshot_file(&s.root) else { return };
    if let Some(d) = p.parent() {
        let _ = std::fs::create_dir_all(d);
    }
    if let Ok(j) = serde_json::to_vec(s) {
        let _ = std::fs::write(p, j);
    }
}

// ---------------------------------------------------------------- quick check

/// One known cleanup spot, sized without a full scan.
#[derive(Serialize, Clone, Debug)]
pub struct QuickHit {
    pub label: &'static str,
    pub hint: &'static str,
    pub how: &'static str,
    /// The first folder, for display.
    pub path: String,
    /// All folders behind this entry (user and system Temp, every browser
    /// profile…). Cleaning has to go through each of them.
    pub paths: Vec<Spot>,
    pub size: u64,
    pub files: u64,
}

#[derive(Serialize, Clone, Debug)]
pub struct Spot {
    pub path: String,
    pub size: u64,
}

/// Folders matching a path where `*` stands for one folder of any name.
pub fn expand(pattern: &str) -> Vec<String> {
    match pattern.split_once(r"\*\") {
        None => vec![pattern.to_string()],
        // "D:" alone would mean the current folder on D:.
        Some((base, rest)) => std::fs::read_dir(format!(r"{base}{}", std::path::MAIN_SEPARATOR))
            .into_iter()
            .flatten()
            .flatten()
            .filter(|e| e.file_type().is_ok_and(|t| t.is_dir()))
            .flat_map(|e| expand(&format!(r"{base}\{}\{rest}", e.file_name().to_string_lossy())))
            .collect(),
    }
}

/// Sizes a short list of known cache folders (and old installers in
/// Downloads) in a second or two, so the helper has numbers even before a
/// full disk scan.
pub fn quick_check(
    paths: &[(String, &'static CacheRule)],
    downloads: Option<PathBuf>,
) -> (Vec<QuickHit>, Vec<OldFile>) {
    let mut hits: Vec<QuickHit> = paths
        .par_iter()
        .filter(|(p, r)| Path::new(p).is_dir() && (r.how == "windows" || clean_rule(p).is_some()))
        .map(|(p, rule)| {
            let ctx = Ctx::new(
                Arc::new(Progress::default()),
                Arc::new(AtomicBool::new(false)),
            );
            let d = scan_dir(Path::new(p), String::new(), &ctx);
            let own = |d: &ScanDir| {
                let other = d.dirs.iter().filter(|x| separate(rule, &x.name.to_lowercase())).fold((0, 0), |a, x| (a.0 + x.size, a.1 + x.files));
                (d.size - other.0, d.files - other.1)
            };
            QuickHit {
                label: rule.label,
                hint: rule.hint,
                how: rule.how,
                path: p.clone(),
                paths: vec![Spot { path: p.clone(), size: own(&d).0 }],
                size: own(&d).0,
                files: own(&d).1,
            }
        })
        .filter(|h| h.size > 0)
        .collect();
    // Merge entries that share a label (e.g. two Temp folders).
    hits.sort_by(|a, b| a.label.cmp(b.label));
    let mut merged: Vec<QuickHit> = Vec::new();
    for h in hits {
        match merged.last_mut() {
            Some(m) if m.label == h.label => {
                m.size += h.size;
                m.files += h.files;
                m.paths.extend(h.paths);
            }
            _ => merged.push(h),
        }
    }
    merged.sort_by_key(|h| Reverse(h.size));

    let mut installers = Vec::new();
    if let Some(dl) = downloads {
        let now = today();
        if let Ok(entries) = std::fs::read_dir(&dl) {
            for e in entries.flatten() {
                let Ok(meta) = e.metadata() else { continue };
                if !meta.is_file() {
                    continue;
                }
                let name = e.file_name().to_string_lossy().to_lowercase();
                let age = meta
                    .modified()
                    .map(|m| now.saturating_sub(days(m)))
                    .unwrap_or(0);
                if age >= 30 && is_installer(&name) {
                    installers.push(OldFile {
                        id: NONE,
                        path: e.path().to_string_lossy().into_owned(),
                        size: meta.len(),
                        age_days: age,
                        reason: "installer",
                    });
                }
            }
        }
        installers.sort_by_key(|o| Reverse(o.size));
    }
    (merged, installers)
}

/// The well-known spots for this machine.
pub fn quick_check_paths() -> Vec<(String, &'static CacheRule)> {
    let env = |k: &str| std::env::var(k).ok();
    let win = env("SystemRoot").unwrap_or_else(|| r"C:\Windows".into());
    let sysdrive = env("SystemDrive").unwrap_or_else(|| "C:".into());
    let rule = |label: &str| {
        CACHE_RULES
            .iter()
            .find(|r| r.label == label)
            .expect("cache rule")
    };
    let mut out = Vec::new();
    let mut add = |p: Option<String>, label: &str| {
        if let Some(p) = p {
            out.push((p, rule(label)));
        }
    };
    add(env("TEMP"), "Dočasné súbory");
    add(Some(format!(r"{win}\Temp")), "Dočasné súbory");
    add(
        Some(format!(r"{win}\SoftwareDistribution\Download")),
        "Stiahnuté aktualizácie Windowsu",
    );
    add(
        env("LOCALAPPDATA").map(|l| format!(r"{l}\NVIDIA\DXCache")),
        "Shader cache grafiky",
    );
    add(
        env("LOCALAPPDATA").map(|l| format!(r"{l}\NVIDIA\GLCache")),
        "Shader cache grafiky",
    );
    add(
        env("LOCALAPPDATA").map(|l| format!(r"{l}\D3DSCache")),
        "Shader cache grafiky",
    );
    add(
        env("LOCALAPPDATA").map(|l| format!(r"{l}\AMD\DxCache")),
        "Shader cache grafiky",
    );
    add(
        env("APPDATA").map(|a| format!(r"{a}\Adobe\Common\Media Cache Files")),
        "Adobe – media cache (Premiere, After Effects)",
    );
    add(
        env("APPDATA").map(|a| format!(r"{a}\Adobe\Common\Media Cache")),
        "Adobe – media cache (Premiere, After Effects)",
    );
    add(
        env("LOCALAPPDATA").map(|l| format!(r"{l}\CrashDumps")),
        "Výpisy po pádoch",
    );
    add(Some(format!(r"{win}\Minidump")), "Výpisy po pádoch");
    add(Some(format!(r"{win}\LiveKernelReports")), "Výpisy po pádoch");
    add(Some(format!(r"{sysdrive}\Windows.old")), "Stará verzia Windowsu");
    add(Some(format!(r"{sysdrive}\NVIDIA\DisplayDriver")), "Staré inštalačky ovládačov grafiky");
    add(Some(format!(r"{sysdrive}\AMD")), "Staré inštalačky ovládačov grafiky");
    add(Some(format!(r"{win}\ServiceProfiles\NetworkService\AppData\Local\Microsoft\Windows\DeliveryOptimization\Cache")), "Optimalizácia doručovania");
    let mut each = |base: Option<String>, rels: &[&str], label: &str| {
        for rel in rels {
            for p in base.iter().flat_map(|b| expand(&format!(r"{b}\{rel}"))) {
                add(Some(p), label);
            }
        }
    };
    each(env("ProgramData"), &[r"NVIDIA Corporation\Downloader"], "Staré inštalačky ovládačov grafiky");
    each(env("ProgramData"), &[r"Microsoft\Windows\WER\ReportArchive", r"Microsoft\Windows\WER\ReportQueue"], "Hlásenia o chybách");
    each(env("APPDATA"), &[r"discord\Cache", r"discord\Code Cache"], "Discord – cache");
    each(env("APPDATA"), &[r"Slack\Cache", r"Code\Cache", r"Code\CachedData"], "Teams, Slack, VS Code – cache");
    each(
        env("LOCALAPPDATA"),
        &[
            r"Google\Chrome\User Data\*\Cache",
            r"Google\Chrome\User Data\*\Code Cache",
            r"Microsoft\Edge\User Data\*\Cache",
            r"Microsoft\Edge\User Data\*\Code Cache",
            r"BraveSoftware\Brave-Browser\User Data\*\Cache",
            r"BraveSoftware\Brave-Browser\User Data\*\Code Cache",
            r"Vivaldi\User Data\*\Cache",
            r"Opera Software\*\Cache",
            r"Opera Software\*\Default\Cache",
            r"Mozilla\Firefox\Profiles\*\cache2",
        ],
        "Cache prehliadača",
    );
    each(env("LOCALAPPDATA"), &[r"Spotify\Data", r"Spotify\Browser\Cache"], "Spotify – cache");
    each(env("LOCALAPPDATA"), &[r"EpicGamesLauncher\Saved\webcache_4430", r"EpicGamesLauncher\Saved\webcache", r"Steam\htmlcache"], "Spúšťače hier – cache");
    each(env("LOCALAPPDATA"), &["npm-cache", r"pip\Cache", r"Yarn\Cache"], "Vývojárske nástroje – cache (npm, pip, Gradle…)");
    each(env("USERPROFILE"), &[r".gradle\caches", r".cargo\registry\cache", r".nuget\packages"], "Vývojárske nástroje – cache (npm, pip, Gradle…)");
    // DaVinci Resolve keeps its media next to the first media storage: in
    // Videos, or on a drive the user picked (its root or one folder deep).
    let resolve = [
        ("CacheClip", "DaVinci Resolve – render cache"),
        ("OptimizedMedia", "DaVinci Resolve – optimalizované médiá"),
        (r"CacheClip\OptimizedMedia", "DaVinci Resolve – optimalizované médiá"),
        ("ProxyMedia", "DaVinci Resolve – proxy"),
    ];
    let mut bases: Vec<String> = env("USERPROFILE").map(|u| format!(r"{u}\Videos")).into_iter().collect();
    bases.extend(drives().into_iter().filter(|d| !d.removable).map(|d| d.root.trim_end_matches('\\').to_string()));
    for b in bases {
        for (dir, label) in resolve {
            each(Some(b.clone()), &[dir, &format!(r"*\{dir}")], label);
        }
    }
    // The same folder can match twice (Videos\*\OptimizedMedia).
    let mut seen = std::collections::HashSet::new();
    out.retain(|(p, _)| seen.insert(p.to_lowercase()));
    out
}

// ---------------------------------------------------------------- drives

#[derive(Serialize, Clone, Debug)]
pub struct Drive {
    pub root: String,
    pub label: String,
    pub fs: String,
    pub total: u64,
    pub free: u64,
    pub removable: bool,
}

#[cfg(windows)]
pub fn drives() -> Vec<Drive> {
    use windows::core::PCWSTR;
    use windows::Win32::Storage::FileSystem::{
        GetDiskFreeSpaceExW, GetDriveTypeW, GetLogicalDriveStringsW, GetVolumeInformationW,
    };
    const DRIVE_REMOVABLE: u32 = 2;
    const DRIVE_FIXED: u32 = 3;
    let mut out = Vec::new();
    unsafe {
        let mut buf = [0u16; 512];
        let n = GetLogicalDriveStringsW(Some(&mut buf)) as usize;
        for root in buf[..n.min(buf.len())]
            .split(|&c| c == 0)
            .filter(|s| !s.is_empty())
        {
            let mut wroot: Vec<u16> = root.to_vec();
            wroot.push(0);
            let p = PCWSTR(wroot.as_ptr());
            let kind = GetDriveTypeW(p);
            if kind != DRIVE_FIXED && kind != DRIVE_REMOVABLE {
                continue;
            }
            let (mut free, mut total) = (0u64, 0u64);
            if GetDiskFreeSpaceExW(p, None, Some(&mut total), Some(&mut free)).is_err() {
                continue;
            }
            let mut label = [0u16; 261];
            let mut fsname = [0u16; 64];
            let _ = GetVolumeInformationW(p, Some(&mut label), None, None, None, Some(&mut fsname));
            let s = |b: &[u16]| {
                String::from_utf16_lossy(&b[..b.iter().position(|&c| c == 0).unwrap_or(b.len())])
            };
            out.push(Drive {
                root: String::from_utf16_lossy(root),
                label: s(&label),
                fs: s(&fsname),
                total,
                free,
                removable: kind == DRIVE_REMOVABLE,
            });
        }
    }
    out
}

#[cfg(not(windows))]
pub fn drives() -> Vec<Drive> {
    vec![Drive {
        root: "/".into(),
        label: "root".into(),
        fs: String::new(),
        total: 0,
        free: 0,
        removable: false,
    }]
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;

    fn wait(s: &Scanner) {
        let t0 = Instant::now();
        while !matches!(s.status().phase, Phase::Done) {
            assert!(t0.elapsed().as_secs() < 10, "scan did not finish");
            std::thread::sleep(std::time::Duration::from_millis(10));
        }
    }

    #[test]
    fn scans_labels_and_searches() {
        let base = std::env::temp_dir().join(format!("wi-test-{}", std::process::id()));
        let _ = fs::remove_dir_all(&base);
        fs::create_dir_all(base.join("Projekt/CacheClip/sub")).unwrap();
        fs::create_dir_all(base.join("Videá")).unwrap();
        fs::create_dir_all(base.join("SteamLibrary/steamapps/common/Hollow Knight")).unwrap();
        fs::create_dir_all(base.join("Program Files/DaVinci Resolve")).unwrap();
        fs::write(
            base.join("Projekt/CacheClip/sub/a.dvcc"),
            vec![0u8; 3 << 20],
        )
        .unwrap();
        fs::create_dir_all(base.join("Projekt/CacheClip/OptimizedMedia")).unwrap();
        fs::write(base.join("Projekt/CacheClip/OptimizedMedia/b.dvcc"), vec![0u8; 1 << 20]).unwrap();
        fs::write(base.join("Videá/film.mp4"), vec![0u8; 5 << 20]).unwrap();
        fs::write(base.join("Videá/note.txt"), b"hi").unwrap();
        fs::write(
            base.join("SteamLibrary/steamapps/common/Hollow Knight/data.bin"),
            vec![0u8; 2 << 20],
        )
        .unwrap();
        fs::write(
            base.join("Program Files/DaVinci Resolve/Resolve.exe"),
            vec![0u8; 1 << 20],
        )
        .unwrap();

        let s = Scanner::default();
        s.start(base.to_string_lossy().into_owned());
        wait(&s);
        assert_eq!(s.status().files, 6);

        s.with_tree(|t| {
            assert!(t.top_files[0].path.ends_with("film.mp4"));
            // Optimized media inside CacheClip are listed on their own.
            assert_eq!(t.caches.len(), 2);
            assert_eq!((t.caches[0].label, t.caches[0].size), ("DaVinci Resolve – render cache", 3 << 20));
            assert_eq!((t.caches[1].label, t.caches[1].size), ("DaVinci Resolve – optimalizované médiá", 1 << 20));

            let o = t.owners();
            assert_eq!(o.games.len(), 1);
            assert_eq!(o.games[0].label, "Hollow Knight");
            assert_eq!(o.games[0].source, Some("Steam"));
            assert_eq!(o.games[0].size, 2 << 20);
            assert_eq!(o.apps[0].label, "DaVinci Resolve");

            let l = t.describe(0).unwrap();
            let kids = l.node.children.unwrap();
            assert_eq!(kids[0].name, "Videá");
            // SteamLibrary › steamapps › common › Hollow Knight: the tile
            // skips the chain and previews what's really inside.
            let steam = kids.iter().find(|k| k.name == "SteamLibrary").unwrap();
            assert_eq!(steam.via, vec!["steamapps", "common", "Hollow Knight"]);
            assert_eq!(steam.children.as_ref().unwrap()[0].name, "data.bin");
            let videa = t.describe(kids[0].id.unwrap()).unwrap();
            let names: Vec<_> = videa
                .node
                .children
                .unwrap()
                .into_iter()
                .map(|c| (c.name, c.kind))
                .collect();
            assert_eq!(
                names,
                vec![
                    ("film.mp4".to_string(), Kind::File),
                    ("1 menších súborov".to_string(), Kind::Small)
                ]
            );

            let hits = t.search("hollow", 10);
            assert_eq!(hits.len(), 1);
            assert_eq!(hits[0].kind, Kind::Dir);
            let hits = t.search("data", 10);
            assert_eq!(hits[0].name, "data.bin");
            assert_eq!(hits[0].owner.as_deref(), Some("Hollow Knight"));
            assert!(t.search("  ", 10).is_empty());
        })
        .unwrap();
        let _ = fs::remove_dir_all(&base);
    }

    #[test]
    fn finds_what_grew() {
        let gb = 1u64 << 30;
        let snap = |items: &[(&str, u64)]| Snapshot { at: 1, root: "C:".into(), items: items.iter().map(|(p, s)| (p.to_string(), *s)).collect() };
        let before = snap(&[("C:", 400 * gb), ("C:\\Users", 200 * gb), ("C:\\Users\\Alex", 190 * gb), ("C:\\Users\\Alex\\Videos", 50 * gb), ("C:\\Games", 100 * gb), ("C:\\Old", 5 * gb)]);
        let after = snap(&[("C:", 425 * gb), ("C:\\Users", 230 * gb), ("C:\\Users\\Alex", 220 * gb), ("C:\\Users\\Alex\\Videos", 79 * gb), ("C:\\Games", 100 * gb)]);
        let g = growth_between(&before, &after);
        assert_eq!(g.total_before, 400 * gb);
        assert_eq!(g.total_after, 425 * gb);
        // Videos explains Users and Alex, so they don't show up on their own.
        assert_eq!(g.items[0].path, "C:\\Users\\Alex\\Videos");
        assert_eq!(g.items[0].delta, 29 * gb as i64);
        assert!(g.items.iter().any(|i| i.path == "C:\\Old" && i.delta == -(5 * gb as i64)));
        assert!(!g.items.iter().any(|i| i.path == "C:\\Users"));
        assert!(!g.items.iter().any(|i| i.path == "C:\\Games"));
    }

    #[test]
    fn cleans_only_known_caches() {
        let base = std::env::temp_dir().join(format!("wi-clean-{}", std::process::id()));
        let cache = base.join("AppData").join("Local").join("Temp");
        fs::create_dir_all(cache.join("sub")).unwrap();
        fs::write(cache.join("a.tmp"), vec![0u8; 1000]).unwrap();
        fs::write(cache.join("sub").join("b.tmp"), vec![0u8; 500]).unwrap();
        let other = base.join("Documents");
        fs::create_dir_all(&other).unwrap();
        fs::write(other.join("thesis.docx"), b"x").unwrap();

        assert_eq!(clean_rule(&cache.to_string_lossy()).unwrap().label, "Dočasné súbory");
        assert!(clean_rule(&other.to_string_lossy()).is_none());
        assert!(clean_contents(&other.to_string_lossy()).is_err());
        assert!(clean_contents("Temp").is_err()); // relative paths never
        // Fresh files may belong to a running installer: they stay for a day.
        assert_eq!(clean_contents(&cache.to_string_lossy()).unwrap(), 0);
        let old = SystemTime::now() - std::time::Duration::from_secs(3 * 86_400);
        for f in ["a.tmp", "sub/b.tmp"] {
            fs::File::options().write(true).open(cache.join(f)).unwrap().set_modified(old).unwrap();
        }
        assert_eq!(clean_contents(&cache.to_string_lossy()).unwrap(), 1500);
        assert!(cache.is_dir() && fs::read_dir(&cache).unwrap().next().is_none());
        assert!(other.join("thesis.docx").exists());

        // The tree follows: sizes shrink up to the root, the cache entry goes away.
        fs::write(cache.join("c.tmp"), vec![0u8; 2 << 20]).unwrap();
        let s = Scanner::default();
        s.start(base.to_string_lossy().into_owned());
        wait(&s);
        let mut t = s.tree.lock().unwrap().take().unwrap();
        let before = t.nodes[0].size;
        let cp = cache.to_string_lossy().into_owned();
        assert!(t.find(&cp).is_some());
        t.shrink(&cp, 2 << 20, false);
        assert_eq!(t.nodes[0].size, before - (2 << 20));
        assert!(t.caches.is_empty());
        let _ = fs::remove_dir_all(&base);
    }

    #[test]
    fn cache_patterns() {
        let root = if cfg!(windows) { "C:/" } else { "/" };
        let l = |p: &str| clean_rule(&format!("{root}{p}").replace('\\', "/")).map(|r| r.label);
        assert_eq!(l(r"Users\a\AppData\Local\Google\Chrome\User Data\Profile 2\Cache"), Some("Cache prehliadača"));
        assert_eq!(l(r"Users\a\AppData\Local\Mozilla\Firefox\Profiles\x1.default\cache2"), Some("Cache prehliadača"));
        // One folder of any name, not two and not none.
        assert_eq!(l(r"Users\a\AppData\Local\Google\Chrome\User Data\Default\Sync\Cache"), None);
        assert_eq!(l(r"Users\a\AppData\Local\Google\Chrome\User Data\Default"), None);
        assert!(ends_like(r"c:\amd", r"c:\amd") && !ends_like(r"d:\x\c:\amd", r"c:\amd"));
        for r in CACHE_RULES {
            assert!(["contents", "careful", "bin", "windows"].contains(&r.how), "{}", r.label);
            assert!(r.matches.iter().all(|m| m.to_lowercase() == *m), "{}", r.label);
        }
        // Every label the quick check asks for exists (it would panic otherwise).
        quick_check_paths();
        let base = std::env::temp_dir();
        assert_eq!(expand(&base.to_string_lossy()), [base.to_string_lossy()]);
    }

    #[test]
    fn mft_volume_builds_the_same_tree() {
        use crate::mft::{Entry, Volume};
        let e = |parent: u32, name: &str, size: u64, dir: bool| Some(Entry { parent, name: name.into(), size, mtime: 19000, dir, cloud: false });
        let mut entries = vec![None; 30];
        entries[5] = e(5, ".", 0, true);
        entries[16] = e(5, "SteamLibrary", 0, true);
        entries[17] = e(16, "steamapps", 0, true);
        entries[18] = e(17, "common", 0, true);
        entries[19] = e(18, "Hollow Knight", 0, true);
        entries[20] = e(19, "data.bin", 2 << 20, false);
        entries[21] = e(5, "small.txt", 10, false);
        entries[22] = Some(Entry { parent: 5, name: "cloud.mp4".into(), size: 0, mtime: 0, dir: false, cloud: true });
        entries[23] = e(99, "orphan", 5, false); // parent outside the volume
        let v = Volume { entries };
        let ctx = Ctx::new(Arc::new(Progress::default()), Arc::new(AtomicBool::new(false)));
        let d = scan_from_volume(&v, 5, "C:\\", &ctx);
        assert_eq!(d.size, (2 << 20) + 10);
        assert_eq!(d.files, 2);
        assert_eq!(d.small_count, 1);
        let t = Tree::build(d, "C:\\", Vec::new(), 19500);
        let o = t.owners();
        assert_eq!(o.games[0].label, "Hollow Knight");
        assert_eq!(o.games[0].size, 2 << 20);
        let top = ctx.top.into_inner().unwrap();
        assert_eq!(top.len(), 1);
    }

    #[test]
    fn tags_game_libraries_and_programs() {
        let root = r"c:";
        let t = |parent: &str, name: &str| {
            tag_for(
                &parent.to_lowercase(),
                name,
                &format!("{}\\{}", parent.to_lowercase(), name.to_lowercase()),
                root,
            )
        };
        assert_eq!(
            t(r"C:\Program Files\Epic Games", "Fortnite")
                .unwrap()
                .source,
            Some("Epic Games")
        );
        assert_eq!(
            t(r"C:\Program Files\Epic Games", "Launcher").unwrap().kind,
            TagKind::App
        );
        assert_eq!(
            t(r"D:\XboxGames", "Forza Horizon 5").unwrap().kind,
            TagKind::Game
        );
        assert_eq!(
            t(r"C:\Program Files", "Blender Foundation").unwrap().kind,
            TagKind::App
        );
        assert_eq!(
            t(r"C:\Program Files", "WindowsApps").unwrap().kind,
            TagKind::System
        );
        assert_eq!(
            t(r"C:\Users\Alex\AppData\Roaming", "discord").unwrap().kind,
            TagKind::AppData
        );
        assert!(t(r"C:\Users\Alex\AppData\Local", "Temp").is_none());
        assert_eq!(t(r"C:", "Windows").unwrap().kind, TagKind::System);
        assert!(t(r"C:\Users", "Alex").is_none());
    }

    #[test]
    fn spots_installers_and_cleanup_rules() {
        assert!(is_installer("setup_obs_30.exe"));
        assert!(is_installer("win11.iso"));
        assert!(!is_installer("projekt.drp"));
        assert_eq!(
            match_cache(r"c:\windows.old", "windows.old").unwrap().label,
            "Stará verzia Windowsu"
        );
        assert_eq!(
            match_cache(r"c:\users\a\appdata\local\crashdumps", "crashdumps")
                .unwrap()
                .label,
            "Výpisy po pádoch"
        );
        assert!(match_cache(r"c:\users\a\videos", "videos").is_none());
        // Every quick-check label must exist as a rule (expect() would panic otherwise).
        assert!(!quick_check_paths().is_empty());
    }

    #[test]
    fn unused_folders_have_nothing_new() {
        let base = std::env::temp_dir().join(format!("wi-un-{}", std::process::id()));
        fs::create_dir_all(base.join("a/b")).unwrap();
        fs::write(base.join("a/b/x"), vec![0u8; 10]).unwrap();
        let hour = std::time::Duration::from_secs(3600);
        assert!(unused_info(&base, SystemTime::now() - hour).is_none());
        assert_eq!(unused_info(&base, SystemTime::now() + hour).unwrap().size, 10);
        assert_eq!(folder_info(&base).files, 1);
        let _ = fs::remove_dir_all(&base);
    }

    #[test]
    fn render_cache_leaves_optimized_media_alone() {
        let base = std::env::temp_dir().join(format!("wi-rc-{}", std::process::id()));
        let clip = base.join("CacheClip");
        fs::create_dir_all(clip.join("OptimizedMedia")).unwrap();
        fs::create_dir_all(clip.join("a1b2")).unwrap();
        fs::write(clip.join("OptimizedMedia/keep.dvcc"), vec![0u8; 700]).unwrap();
        fs::write(clip.join("a1b2/x.dvcc"), vec![0u8; 300]).unwrap();
        let p = clip.to_string_lossy().into_owned();
        let (hits, _) = quick_check(&[(p.clone(), clean_rule(&p).unwrap())], None);
        assert_eq!((hits[0].size, hits[0].files, hits[0].paths[0].size), (300, 1, 300));
        assert_eq!(clean_contents(&p), Ok(300));
        assert!(clip.join("OptimizedMedia/keep.dvcc").exists() && !clip.join("a1b2").exists());
        let _ = fs::remove_dir_all(&base);
    }

    #[test]
    fn quick_check_sizes_folders() {
        let base = std::env::temp_dir().join(format!("wi-qc-{}", std::process::id()));
        let _ = fs::remove_dir_all(&base);
        fs::create_dir_all(base.join("AppData/Local/Temp")).unwrap();
        fs::create_dir_all(base.join("Windows/Temp")).unwrap();
        fs::write(base.join("AppData/Local/Temp/a"), vec![0u8; 1000]).unwrap();
        fs::write(base.join("Windows/Temp/b"), vec![0u8; 500]).unwrap();
        let rule = CACHE_RULES
            .iter()
            .find(|r| r.label == "Dočasné súbory")
            .unwrap();
        let paths = vec![
            (base.join("AppData").join("Local").join("Temp").to_string_lossy().into_owned(), rule),
            (base.join("Windows").join("Temp").to_string_lossy().into_owned(), rule),
            (base.join("missing").to_string_lossy().into_owned(), rule),
        ];
        let (hits, inst) = quick_check(&paths, Some(base.clone()));
        assert_eq!(hits.len(), 1);
        assert_eq!(hits[0].size, 1500);
        assert_eq!(hits[0].files, 2);
        // Every folder is listed, so cleaning frees what the total promises.
        assert_eq!(hits[0].paths.iter().map(|p| p.size).sum::<u64>(), hits[0].size);
        assert_eq!(hits[0].paths.len(), 2);
        assert!(inst.is_empty());
        let _ = fs::remove_dir_all(&base);
    }
}
