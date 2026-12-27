//! Deleting, moving and comparing the user's own files.
//!
//! Deleting means the Recycle Bin. Windows destroys a file instead when it
//! doesn't fit there (or the drive has no bin), so we check first and say
//! so; it is only deleted for good after the user confirmed exactly that.

use rayon::prelude::*;
use serde::Serialize;
use sha2::{Digest, Sha256};
use std::collections::HashMap;
use std::io::{Read, Seek, SeekFrom};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering::Relaxed};
use std::sync::{Arc, Mutex};

/// Starts the error for things that would be destroyed, so the UI can ask.
pub const NO_BIN: &str = "[natrvalo]";

fn norm(path: &str) -> String {
    path.trim_end_matches(['\\', '/']).to_lowercase().replace('/', "\\")
}

/// Why a path must not be deleted or moved as a whole, or None when it's fine.
pub fn protected(path: &str) -> Option<&'static str> {
    let p = norm(path);
    let parts: Vec<&str> = p.split('\\').filter(|x| !x.is_empty()).collect();
    if path.contains("..") || path.contains('"') || parts.len() < 2 || !(parts[0].len() == 2 && parts[0].ends_with(':')) {
        return Some("Celý disk ani neúplnú cestu nemažem.");
    }
    match parts[1] {
        "windows" | "$windows.~bt" | "$windows.~ws" | "recovery" | "boot" | "efi" | "system volume information" | "$recycle.bin" | "config.msi" | "$sysreset" => {
            return Some("Toto patrí Windowsu, nechám to tak.")
        }
        "windows.old" => return Some("Starú verziu Windowsu odstránim cez kartu Na uvoľnenie."),
        "program files" | "program files (x86)" | "programdata" => {
            return Some("Toto patrí nainštalovanému programu. Odinštaluj ho v Programoch, nech nezostane rozbitý.")
        }
        "pagefile.sys" | "swapfile.sys" | "hiberfil.sys" | "bootmgr" | "bootnxt" | "dumpstack.log.tmp" if parts.len() == 2 => {
            return Some("Súbor Windowsu, nemaže sa ručne.")
        }
        "users" | "documents and settings" => {
            // Profiles themselves and their standard folders stay; what's inside is the user's.
            const HOME: &[&str] = &[
                "appdata", "desktop", "documents", "downloads", "pictures", "videos", "music", "onedrive", "ntuser.dat", "contacts", "favorites", "links", "saved games", "searches",
            ];
            if parts.len() <= 3 || (parts.len() == 4 && HOME.contains(&parts[3])) || (parts.len() == 5 && parts[3] == "appdata") {
                return Some("Základný priečinok používateľa, celý ho nemažem. Otvor ho a vyber, čo je vo vnútri.");
            }
        }
        _ => {}
    }
    None
}

// ---------------------------------------------------------------- duplicates

#[derive(Serialize, Clone, Debug, PartialEq, Eq)]
pub struct Copy {
    pub path: String,
    pub age_days: u32,
    /// The one to keep: the oldest, unless it looks like a copy by its name.
    pub keep: bool,
}

#[derive(Serialize, Clone, Debug, PartialEq, Eq)]
pub struct Group {
    pub size: u64,
    pub files: Vec<Copy>,
}

#[derive(Serialize, Clone, Debug, Default)]
pub struct DupStatus {
    /// "idle", "running", "done"
    pub phase: &'static str,
    pub total: u64,
    pub read: u64,
    pub files: usize,
    pub groups: Vec<Group>,
    /// What deleting every extra copy would free.
    pub extra: u64,
}

#[derive(Clone, Debug)]
pub struct Candidate {
    pub path: String,
    pub size: u64,
    pub age_days: u32,
}

/// Programs, games and app data have copies on purpose.
const DUP_SKIP: &[&str] = &[
    r"\windows\", r"\windows.old\", r"\program files", r"\programdata\", r"\appdata\", r"\steamapps\", r"\xboxgames\", r"\epic games\", r"\riot games\", r"\windowsapps\",
    r"\$recycle.bin", r"\node_modules\", r"\.git\", r"\.minecraft\", r"\battle.net\", r"\ubisoft\", r"\gog games\", r"\cacheclip\", r"\system volume information\",
];

pub fn worth_comparing(lower_path: &str) -> bool {
    !DUP_SKIP.iter().any(|s| lower_path.contains(s))
}

/// "foto (1).jpg", "foto – kópia.jpg", "foto - Copy.jpg"
fn looks_like_copy(path: &str) -> bool {
    let name = path.rsplit(['\\', '/']).next().unwrap_or(path).to_lowercase();
    let stem = name.rsplit_once('.').map(|x| x.0).unwrap_or(&name).trim();
    stem.ends_with(')') && stem.rsplit_once('(').is_some_and(|(_, n)| n.trim_end_matches(')').chars().all(|c| c.is_ascii_digit()))
        || ["kópia", "kopia", "copy", "kopie"].iter().any(|w| stem.ends_with(w) || stem.contains(&format!("{w} (")))
}

/// Reading an online-only file would download it from the cloud.
#[cfg(windows)]
fn local(p: &Path) -> bool {
    use std::os::windows::fs::MetadataExt;
    std::fs::metadata(p).map(|m| m.file_attributes() & (0x1000 | 0x40000 | 0x40_0000) == 0).unwrap_or(false)
}
#[cfg(not(windows))]
fn local(p: &Path) -> bool {
    p.is_file()
}

/// Two names for the same data on disk: deleting one frees nothing.
#[cfg(windows)]
fn same_file_id(p: &Path) -> Option<(u32, u64)> {
    use std::os::windows::io::AsRawHandle;
    use windows::Win32::Foundation::HANDLE;
    use windows::Win32::Storage::FileSystem::{GetFileInformationByHandle, BY_HANDLE_FILE_INFORMATION};
    let f = std::fs::File::open(p).ok()?;
    let mut i = BY_HANDLE_FILE_INFORMATION::default();
    unsafe { GetFileInformationByHandle(HANDLE(f.as_raw_handle()), &mut i).ok()? };
    Some((i.dwVolumeSerialNumber, ((i.nFileIndexHigh as u64) << 32) | i.nFileIndexLow as u64))
}
#[cfg(unix)]
fn same_file_id(p: &Path) -> Option<(u32, u64)> {
    use std::os::unix::fs::MetadataExt;
    std::fs::metadata(p).ok().map(|m| (m.dev() as u32, m.ino()))
}

const PROBE: usize = 64 * 1024;

/// Start, middle and end of a file: tells most different files apart without reading them.
fn probe(p: &Path, size: u64) -> Option<[u8; 32]> {
    let mut f = std::fs::File::open(p).ok()?;
    let mut h = Sha256::new();
    let mut buf = vec![0u8; PROBE];
    for at in [0, size / 2, size.saturating_sub(PROBE as u64)] {
        f.seek(SeekFrom::Start(at)).ok()?;
        let n = f.read(&mut buf).ok()?;
        h.update(&buf[..n]);
    }
    Some(h.finalize().into())
}

fn full(p: &Path, read: &AtomicU64, cancel: &AtomicBool) -> Option<[u8; 32]> {
    let mut f = std::fs::File::open(p).ok()?;
    let mut h = Sha256::new();
    let mut buf = vec![0u8; 1 << 20];
    loop {
        if cancel.load(Relaxed) {
            return None;
        }
        let n = f.read(&mut buf).ok()?;
        if n == 0 {
            return Some(h.finalize().into());
        }
        h.update(&buf[..n]);
        read.fetch_add(n as u64, Relaxed);
    }
}

fn regroup<K: std::hash::Hash + Eq + Send>(files: Vec<Candidate>, key: impl Fn(&Candidate) -> Option<K> + Sync) -> Vec<Vec<Candidate>> {
    let keyed: Vec<(Option<K>, Candidate)> = files.into_par_iter().map(|c| (key(&c), c)).collect();
    let mut m: HashMap<K, Vec<Candidate>> = HashMap::new();
    for (k, c) in keyed {
        if let Some(k) = k {
            m.entry(k).or_default().push(c);
        }
    }
    m.into_values().filter(|v| v.len() > 1).collect()
}

/// Files with identical content. Compares size, then samples, then every byte.
pub fn duplicates(files: Vec<Candidate>, total: &AtomicU64, read: &AtomicU64, cancel: &AtomicBool) -> Vec<Group> {
    let mut by_size: HashMap<u64, Vec<Candidate>> = HashMap::new();
    for c in files {
        by_size.entry(c.size).or_default().push(c);
    }
    let maybe: Vec<Candidate> = by_size.into_values().filter(|v| v.len() > 1).flatten().filter(|c| local(Path::new(&c.path))).collect();
    let sampled = regroup(maybe, |c| if cancel.load(Relaxed) { None } else { probe(Path::new(&c.path), c.size).map(|h| (c.size, h)) });
    let sampled: Vec<Candidate> = sampled.into_iter().flatten().collect();
    total.store(sampled.iter().map(|c| c.size).sum(), Relaxed);
    let mut out: Vec<Group> = regroup(sampled, |c| full(Path::new(&c.path), read, cancel).map(|h| (c.size, h)))
        .into_iter()
        .filter_map(|v| {
            let mut ids = std::collections::HashSet::new();
            let mut v: Vec<Candidate> = v.into_iter().filter(|c| same_file_id(Path::new(&c.path)).is_none_or(|i| ids.insert(i))).collect();
            if v.len() < 2 {
                return None;
            }
            v.sort_by(|a, b| looks_like_copy(&a.path).cmp(&looks_like_copy(&b.path)).then(b.age_days.cmp(&a.age_days)).then(a.path.len().cmp(&b.path.len())).then(a.path.cmp(&b.path)));
            Some(Group { size: v[0].size, files: v.into_iter().enumerate().map(|(i, c)| Copy { path: c.path, age_days: c.age_days, keep: i == 0 }).collect() })
        })
        .collect();
    out.sort_by_key(|g| std::cmp::Reverse((g.size * (g.files.len() as u64 - 1), g.files[0].path.clone())));
    out
}

#[derive(Default)]
struct Job {
    total: AtomicU64,
    read: AtomicU64,
    cancel: AtomicBool,
    files: usize,
    result: Mutex<Option<Vec<Group>>>,
}

#[derive(Default)]
pub struct Dupes {
    job: Mutex<Option<Arc<Job>>>,
}

impl Dupes {
    pub fn start(&self, files: Vec<Candidate>) {
        self.cancel();
        let job = Arc::new(Job { files: files.len(), ..Default::default() });
        *self.job.lock().unwrap() = Some(job.clone());
        std::thread::spawn(move || {
            let g = duplicates(files, &job.total, &job.read, &job.cancel);
            *job.result.lock().unwrap() = Some(g);
        });
    }

    pub fn cancel(&self) {
        if let Some(j) = self.job.lock().unwrap().take() {
            j.cancel.store(true, Relaxed);
        }
    }

    pub fn status(&self) -> DupStatus {
        let Some(j) = self.job.lock().unwrap().clone() else { return DupStatus { phase: "idle", ..Default::default() } };
        let groups = j.result.lock().unwrap().clone();
        DupStatus {
            phase: if groups.is_some() { "done" } else { "running" },
            total: j.total.load(Relaxed),
            read: j.read.load(Relaxed),
            files: j.files,
            extra: groups.iter().flatten().map(|g| g.size * (g.files.len() as u64 - 1)).sum(),
            groups: groups.unwrap_or_default(),
        }
    }

    /// Forget files that are gone now.
    pub fn removed(&self, paths: &[String]) {
        let Some(j) = self.job.lock().unwrap().clone() else { return };
        let mut r = j.result.lock().unwrap();
        if let Some(gs) = r.as_mut() {
            for g in gs.iter_mut() {
                g.files.retain(|f| !paths.iter().any(|p| norm(p) == norm(&f.path)));
                if !g.files.iter().any(|f| f.keep) {
                    if let Some(f) = g.files.first_mut() {
                        f.keep = true;
                    }
                }
            }
            gs.retain(|g| g.files.len() > 1);
        }
    }
}

// ---------------------------------------------------------------- moving

/// Where something lands: `dest\name`, or `dest\name (2)` when it's taken.
pub fn free_name(dest: &Path, name: &str, exists: impl Fn(&Path) -> bool) -> PathBuf {
    let first = dest.join(name);
    if !exists(&first) {
        return first;
    }
    let (stem, ext) = match name.rsplit_once('.') {
        Some((s, e)) if !s.is_empty() && e.len() <= 5 => (s, format!(".{e}")),
        _ => (name, String::new()),
    };
    (2..10_000).map(|i| dest.join(format!("{stem} ({i}){ext}"))).find(|p| !exists(p)).unwrap_or(first)
}

pub fn check_move(path: &str, dest: &str) -> Result<(), String> {
    if let Some(why) = protected(path) {
        return Err(why.into());
    }
    let (p, d) = (norm(path), norm(dest));
    if d == p || d.starts_with(&format!("{p}\\")) {
        return Err("Cieľ je vo vnútri toho, čo presúvaš.".into());
    }
    if norm(&path.rsplit_once(['\\', '/']).map(|x| x.0.to_string()).unwrap_or_default()) == d {
        return Err("Už tam je.".into());
    }
    Ok(())
}

#[cfg(windows)]
mod platform {
    use super::{check_move, free_name, protected, NO_BIN};
    use std::path::Path;
    use windows::core::PCWSTR;
    use windows::Win32::Storage::FileSystem::{GetDriveTypeW, GetVolumeNameForVolumeMountPointW};
    use windows::Win32::UI::Shell::{SHFileOperationW, SHFILEOPSTRUCTW};

    fn wide(s: &str) -> Vec<u16> {
        s.encode_utf16().chain([0]).collect()
    }

    /// Biggest thing the Recycle Bin of this path's drive takes, in bytes.
    /// 0 = nothing (no bin, or it's set to delete right away), None = unknown.
    pub fn bin_limit(path: &str) -> Option<u64> {
        let root = format!("{}\\", path.get(..2)?);
        let w = wide(&root);
        const REMOVABLE: u32 = 2;
        const REMOTE: u32 = 4;
        if matches!(unsafe { GetDriveTypeW(PCWSTR(w.as_ptr())) }, REMOVABLE | REMOTE) {
            return Some(0);
        }
        let mut buf = [0u16; 64];
        unsafe { GetVolumeNameForVolumeMountPointW(PCWSTR(w.as_ptr()), &mut buf).ok()? };
        let vol = String::from_utf16_lossy(&buf);
        let guid = &vol[vol.find('{')?..=vol.find('}')?];
        let k = winreg::RegKey::predef(winreg::enums::HKEY_CURRENT_USER)
            .open_subkey(format!(r"Software\Microsoft\Windows\CurrentVersion\Explorer\BitBucket\Volume\{guid}"))
            .ok()?;
        if k.get_value::<u32, _>("NukeOnDelete").unwrap_or(0) == 1 {
            return Some(0);
        }
        k.get_value::<u32, _>("MaxCapacity").ok().map(|mb| mb as u64 * 1024 * 1024)
    }

    /// Runs a shell file operation; `flags` are FOF_*.
    fn shell(func: u32, from: &str, to: Option<&str>, flags: u16) -> Result<(), String> {
        // Lists of paths end with two zeros.
        let list = |s: &str| -> Vec<u16> { s.encode_utf16().chain([0, 0]).collect() };
        let from = list(from);
        let to = to.map(list);
        let mut op = SHFILEOPSTRUCTW {
            wFunc: func,
            pFrom: PCWSTR(from.as_ptr()),
            pTo: to.as_ref().map(|t| PCWSTR(t.as_ptr())).unwrap_or(PCWSTR::null()),
            fFlags: flags,
            ..Default::default()
        };
        let r = unsafe { SHFileOperationW(&mut op) };
        if op.fAnyOperationsAborted.as_bool() {
            return Err("Zrušené.".into());
        }
        if r != 0 {
            return Err(format!("Windows to nedovolil (kód {r}). Možno je súbor otvorený."));
        }
        Ok(())
    }

    const FO_MOVE: u32 = 1;
    const FO_DELETE: u32 = 3;
    const SILENT: u16 = 0x4;
    const NOCONFIRMATION: u16 = 0x10;
    const ALLOWUNDO: u16 = 0x40;
    const NOCONFIRMMKDIR: u16 = 0x200;
    const NOERRORUI: u16 = 0x400;
    /// Windows asks before destroying something that should have gone to the bin.
    const WANTNUKEWARNING: u16 = 0x4000;

    /// Moves a file or folder to the Recycle Bin, or deletes it for good
    /// when `permanent`. Returns its size.
    pub fn trash(path: &str, permanent: bool) -> Result<u64, String> {
        if let Some(why) = protected(path) {
            return Err(why.into());
        }
        to_bin(path, permanent)
    }

    /// Same without the check of what may be deleted: `leftovers` has its own.
    pub fn to_bin(path: &str, permanent: bool) -> Result<u64, String> {
        let p = Path::new(path);
        if !p.exists() {
            return Err("Už tam nie je.".into());
        }
        let size = if p.is_dir() { crate::storage::folder_size(p) } else { p.metadata().map(|m| m.len()).unwrap_or(0) };
        if !permanent && bin_limit(path).is_some_and(|max| size > max) {
            return Err(format!("{NO_BIN} Nezmestí sa do Koša, Windows by to zmazal natrvalo."));
        }
        let undo = if permanent { 0 } else { ALLOWUNDO | WANTNUKEWARNING };
        shell(FO_DELETE, path, None, NOCONFIRMATION | SILENT | NOERRORUI | undo)?;
        if p.exists() {
            return Err("Nepodarilo sa to zmazať. Možno je súbor otvorený.".into());
        }
        Ok(size)
    }

    /// Moves into `dest`; Windows shows its usual progress window.
    pub fn move_to(path: &str, dest: &str) -> Result<(), String> {
        check_move(path, dest)?;
        let (p, d) = (Path::new(path), Path::new(dest));
        if !p.exists() || !d.is_dir() {
            return Err("Súbor alebo cieľový priečinok už neexistuje.".into());
        }
        let name = p.file_name().ok_or("Neplatná cesta.")?.to_string_lossy().into_owned();
        let target = free_name(d, &name, |x| x.exists());
        shell(FO_MOVE, path, Some(&target.to_string_lossy()), NOCONFIRMMKDIR)?;
        if p.exists() || !target.exists() {
            return Err("Presun sa nedokončil, pôvodný súbor ostal na mieste.".into());
        }
        Ok(())
    }

    /// The system "choose a folder" dialog.
    pub fn pick_folder(title: &str) -> Option<String> {
        use windows::Win32::System::Com::{CoCreateInstance, CoInitializeEx, CoTaskMemFree, CoUninitialize, CLSCTX_INPROC_SERVER, COINIT_APARTMENTTHREADED};
        use windows::Win32::UI::Shell::{FileOpenDialog, IFileOpenDialog, FOS_FORCEFILESYSTEM, FOS_PICKFOLDERS, SIGDN_FILESYSPATH};
        let title = wide(title);
        // Its own thread: the dialog needs a single-threaded apartment.
        std::thread::spawn(move || unsafe {
            CoInitializeEx(None, COINIT_APARTMENTTHREADED).ok().ok()?;
            let r = (|| {
                let d: IFileOpenDialog = CoCreateInstance(&FileOpenDialog, None, CLSCTX_INPROC_SERVER).ok()?;
                d.SetOptions(d.GetOptions().ok()? | FOS_PICKFOLDERS | FOS_FORCEFILESYSTEM).ok()?;
                d.SetTitle(PCWSTR(title.as_ptr())).ok()?;
                let owner = windows::Win32::UI::WindowsAndMessaging::GetForegroundWindow();
                d.Show(Some(owner)).ok()?;
                let s = d.GetResult().ok()?.GetDisplayName(SIGDN_FILESYSPATH).ok()?;
                let out = s.to_string().ok();
                CoTaskMemFree(Some(s.0 as *const _));
                out
            })();
            CoUninitialize();
            r
        })
        .join()
        .ok()
        .flatten()
    }
}

#[cfg(not(windows))]
mod platform {
    pub fn trash(_: &str, _: bool) -> Result<u64, String> {
        Err("Len na Windows.".into())
    }
    pub fn to_bin(_: &str, _: bool) -> Result<u64, String> {
        Err("Len na Windows.".into())
    }
    pub fn move_to(_: &str, _: &str) -> Result<(), String> {
        Err("Len na Windows.".into())
    }
    pub fn pick_folder(_: &str) -> Option<String> {
        None
    }
}

#[cfg_attr(not(windows), allow(unused_imports))]
pub use platform::{move_to, pick_folder, to_bin, trash};

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn system_and_program_folders_are_safe() {
        for p in [
            r"C:\", "C:", r"C:\Windows\System32", r"C:\Program Files\Steam", r"c:/programdata/x", r"C:\Users", r"C:\Users\Alex", r"C:\Users\Alex\Documents\", r"C:\Users\Alex\AppData\Local",
            r"C:\pagefile.sys", r"D:\a\..\..\Windows", r"\\server\share\x", "relative", r"C:\Windows.old",
        ] {
            assert!(protected(p).is_some(), "{p}");
        }
        for p in [r"C:\Users\Alex\Videos\old.mov", r"C:\Users\Alex\AppData\Local\OldApp", r"D:\Projekty", r"D:\SteamLibrary\steamapps\common\X", r"C:\hry\windows\x"] {
            assert!(protected(p).is_none(), "{p}");
        }
    }

    #[test]
    fn finds_identical_files_only() {
        let base = std::env::temp_dir().join(format!("wi-dup-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&base);
        std::fs::create_dir_all(base.join("b")).unwrap();
        let data: Vec<u8> = (0..400_000u32).map(|i| (i % 251) as u8).collect();
        let mut near = data.clone();
        near[120_000] ^= 1; // same size, same samples, different content
        let w = |n: &str, d: &[u8]| {
            let p = base.join(n);
            std::fs::write(&p, d).unwrap();
            p.to_string_lossy().into_owned()
        };
        let a = w("video.mov", &data);
        let b = w("video (1).mov", &data);
        let c = w("b/other.mov", &data);
        let n = w("near.mov", &near);
        let u = w("unique.mov", &data[..1000]);
        let hard = base.join("hard.mov");
        std::fs::hard_link(&a, &hard).unwrap();
        let cand = |p: &str, age: u32| Candidate { path: p.into(), size: std::fs::metadata(p).unwrap().len(), age_days: age };
        let (t, r, x) = (AtomicU64::new(0), AtomicU64::new(0), AtomicBool::new(false));
        let g = duplicates(vec![cand(&b, 50), cand(&a, 5), cand(&c, 9), cand(&n, 1), cand(&u, 1), cand(&hard.to_string_lossy(), 1)], &t, &r, &x);
        assert_eq!(g.len(), 1);
        let paths: Vec<_> = g[0].files.iter().map(|f| f.path.as_str()).collect();
        // The hard link is the same data as `a`, so only one of the two counts.
        assert_eq!(paths.len(), 3);
        assert!(!paths.contains(&n.as_str()));
        // Kept: the oldest that isn't named like a copy.
        assert_eq!(g[0].files.iter().filter(|f| f.keep).map(|f| f.path.as_str()).collect::<Vec<_>>(), [c.as_str()]);
        assert_eq!(r.load(Relaxed), t.load(Relaxed));

        let d = Dupes::default();
        d.start(vec![cand(&b, 50), cand(&c, 9)]);
        while d.status().phase != "done" {
            std::thread::sleep(std::time::Duration::from_millis(5));
        }
        assert_eq!(d.status().extra, 400_000);
        d.removed(&[b.clone()]);
        assert!(d.status().groups.is_empty());
        let _ = std::fs::remove_dir_all(&base);
    }

    #[test]
    fn knows_copy_names_and_skips_programs() {
        assert!(looks_like_copy(r"C:\a\foto (1).jpg") && looks_like_copy(r"C:\a\foto – kópia.jpg") && looks_like_copy("x - Copy (2).txt"));
        assert!(!looks_like_copy(r"C:\a\film (2024 cut).mov") && !looks_like_copy("photocopy_final.jpg.png"));
        assert!(worth_comparing(r"c:\users\alex\videos\x.mov"));
        assert!(!worth_comparing(r"d:\steamlibrary\steamapps\common\x\a.pak"));
    }

    #[test]
    fn moving_never_overwrites() {
        let d = Path::new("D");
        assert_eq!(free_name(d, "a.mov", |_| false), d.join("a.mov"));
        assert_eq!(free_name(d, "a.mov", |p| !p.to_string_lossy().contains("(3)")), d.join("a (3).mov"));
        assert_eq!(free_name(d, "projekt", |p| p.ends_with("projekt")), d.join("projekt (2)"));
        assert!(check_move(r"D:\a", r"D:\a\b").is_err());
        assert!(check_move(r"D:\x\a.mov", r"D:\x").is_err());
        assert!(check_move(r"D:\x\a.mov", r"E:\").is_ok());
    }
}
