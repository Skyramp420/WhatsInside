//! WhatsInside – ľahký prehľad o tom, čo je v tvojom PC. Od WheresTheApp.
//!
//! Changes happen only when the user asks, are reversible and logged (see
//! `actions`). When the window is closed nothing keeps running: no service,
//! no tray icon, no background thread. The two exceptions are asked for by
//! the user: while a tuning step is being tested (`watch`) the app stays in
//! the tray and checks the event log for hardware errors, and `guard`, off
//! by default, watches for suspicious new programs. In guard mode the window
//! (and its WebView) is really closed, only a small native loop stays.

#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]
#![cfg_attr(not(windows), allow(dead_code))]

mod actions;
mod appx;
mod autostart;
mod bench;
mod care;
mod catalog;
mod deep;
mod display;
mod files;
mod games;
mod gpu;
mod guard;
mod hw;
mod lang;
mod known;
mod leftovers;
#[cfg(all(test, windows))]
mod live_tests;
mod mft;
mod procs;
mod programs;
mod regw;
mod risk;
mod setup;
mod stability;
mod storage;
mod system;
mod tweaks;
mod update;
mod watch;

use std::sync::Mutex;
use tauri::State;

#[derive(Default)]
struct AppState {
    sampler: Mutex<procs::Sampler>,
    scanner: storage::Scanner,
    bench: bench::Bench,
    dupes: files::Dupes,
}

#[tauri::command]
async fn procs_snapshot(state: State<'_, AppState>) -> Result<procs::Snapshot, String> {
    Ok(state.sampler.lock().map_err(|e| e.to_string())?.snapshot())
}

#[tauri::command]
async fn autostart_list() -> Vec<autostart::Item> {
    autostart::list(&actions::changed_services())
}

#[tauri::command]
async fn actions_apply(actions: Vec<actions::Action>, restore: Option<bool>, run: Option<String>) -> Vec<actions::Outcome> {
    actions::apply_with(actions, restore.unwrap_or(false), run)
}

#[derive(serde::Serialize)]
struct UndoneRun {
    ok: usize,
    failed: usize,
    error: Option<String>,
}

/// Takes back everything one optimization changed (one UAC prompt).
#[tauri::command]
async fn changes_undo_run(run: String) -> UndoneRun {
    let (ok, failed, error) = actions::undo_run(&run);
    UndoneRun { ok, failed, error }
}

fn main_window(app: &tauri::AppHandle) -> tauri::Result<tauri::WebviewWindow> {
    let c = app.config().app.windows.first().cloned().unwrap_or_default();
    let mut b = tauri::WebviewWindowBuilder::from_config(app, &c)?;
    if let Some(l) = lang::start() {
        b = b.initialization_script(format!("window.WI_LANG='{l}'"));
    }
    b.build()
}

/// Shows the window, creating it when it isn't there (guard mode).
fn show_main(app: &tauri::AppHandle) {
    use tauri::Manager;
    if let Some(w) = app.get_webview_window("main") {
        let _ = w.unminimize();
        let _ = w.show();
        let _ = w.set_focus();
        return;
    }
    let app = app.clone();
    // Creating a window inside an event handler can deadlock on Windows.
    std::thread::spawn(move || {
        if let Ok(w) = main_window(&app) {
            let _ = w.set_focus();
        }
    });
}

/// The tray icon stays only as long as something is being watched.
fn tray_sync(app: &tauri::AppHandle) {
    if watch::active() || guard::active() {
        let _ = tray_on(app);
        if let Some(t) = app.tray_by_id("tune") {
            let _ = t.set_tooltip(Some(lang::tr(if watch::active() { "WhatsInside stráži stabilitu počas ladenia" } else { "WhatsInside stráži podozrivé programy" })));
        }
    } else {
        let _ = app.remove_tray_by_id("tune");
    }
}

fn guard_on(app: &tauri::AppHandle) {
    use tauri::Emitter;
    let handle = app.clone();
    guard::start(move |a| {
        notify(&handle, &a.title, &a.text);
        let _ = handle.emit("guard-alert", &a);
    });
    tray_sync(app);
}

#[tauri::command]
fn guard_get() -> guard::Settings {
    guard::settings()
}

#[tauri::command]
async fn guard_set(app: tauri::AppHandle, settings: guard::Settings) -> Result<(), String> {
    guard::save(&settings)?;
    if settings.on {
        guard_on(&app);
    } else {
        guard::stop();
        tray_sync(&app);
    }
    Ok(())
}

fn notify(app: &tauri::AppHandle, title: &str, body: &str) {
    use tauri_plugin_notification::NotificationExt;
    let _ = app.notification().builder().title(lang::tr(title)).body(lang::tr(body)).show();
}

fn tray_on(app: &tauri::AppHandle) -> tauri::Result<()> {
    use tauri::menu::{Menu, MenuItem};
    use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
    if app.tray_by_id("tune").is_some() {
        return Ok(());
    }
    let show = MenuItem::with_id(app, "show", lang::tr("Otvoriť WhatsInside"), true, None::<&str>)?;
    let quit = MenuItem::with_id(app, "quit", lang::tr("Zavrieť (stráženie sa vypne)"), true, None::<&str>)?;
    let menu = Menu::with_items(app, &[&show, &quit])?;
    let mut b = TrayIconBuilder::with_id("tune")
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_menu_event(|app, e| match e.id.as_ref() {
            "show" => show_main(app),
            "quit" => app.exit(0),
            _ => {}
        })
        .on_tray_icon_event(|tray, e| {
            if let TrayIconEvent::Click { button: MouseButton::Left, button_state: MouseButtonState::Up, .. } = e {
                show_main(tray.app_handle());
            }
        });
    if let Some(icon) = app.default_window_icon() {
        b = b.icon(icon.clone());
    }
    b.build(app)?;
    Ok(())
}

/// Starts (`since` = when the tuning step began) or stops the hardware-error watch.
#[tauri::command]
async fn tune_watch(app: tauri::AppHandle, since: Option<i64>) -> bool {
    use tauri::Emitter;
    match since {
        Some(t) if t > 0 => {
            let handle = app.clone();
            watch::start(t, move |alerts| {
                let (title, body) = watch::message(&alerts);
                notify(&handle, title, &body);
                let _ = handle.emit("tune-alert", &alerts);
            });
            tray_sync(&app);
            true
        }
        _ => {
            watch::stop();
            tray_sync(&app);
            false
        }
    }
}

fn store_path(key: &str) -> Option<std::path::PathBuf> {
    if key.is_empty() || !key.chars().all(|c| c.is_ascii_lowercase() || c == '_') {
        return None;
    }
    let dir = std::env::var("LOCALAPPDATA").ok().map(|d| std::path::PathBuf::from(d).join("WhatsInside"))?;
    Some(dir.join(format!("{key}.json")))
}

/// Small JSON documents the UI keeps (tuning journal, system measurements).
#[tauri::command]
async fn store_get(key: String) -> Option<String> {
    std::fs::read_to_string(store_path(&key)?).ok()
}

#[tauri::command]
async fn store_set(app: tauri::AppHandle, key: String, value: String) -> Result<(), String> {
    let p = store_path(&key).ok_or("Neplatný kľúč.")?;
    if value.len() > 512 * 1024 {
        return Err("Príliš veľké.".into());
    }
    if let Some(d) = p.parent() {
        std::fs::create_dir_all(d).map_err(|e| e.to_string())?;
    }
    std::fs::write(p, value).map_err(|e| e.to_string())?;
    if key == "lang" {
        // The tray is built with its texts, so build it again.
        let _ = app.remove_tray_by_id("tune");
        tray_sync(&app);
    }
    Ok(())
}

#[tauri::command]
async fn setup_status() -> setup::Status {
    setup::status()
}

/// Opens one of a few known Windows pages (no arbitrary URLs).
#[tauri::command]
fn open_system(target: String) -> Result<(), String> {
    let uri = match target.as_str() {
        "defaultapps" => "ms-settings:defaultapps",
        "appinstaller" => "ms-windows-store://pdp/?productid=9NBLGGH4NNS1",
        "security" => "windowsdefender:",
        "firewall" => "windowsdefender://network",
        "update" => "ms-settings:windowsupdate",
        "storage" => "ms-settings:storagesense",
        "encryption" => "ms-settings:deviceencryption",
        "programs" => "ms-settings:appsfeatures",
        _ => return Err("Neznáma stránka.".into()),
    };
    #[cfg(windows)]
    {
        std::process::Command::new("explorer.exe").arg(uri).spawn().map(|_| ()).map_err(|e| e.to_string())
    }
    #[cfg(not(windows))]
    {
        let _ = uri;
        Err("Len na Windows.".into())
    }
}

#[tauri::command]
fn actions_progress() -> actions::Progress {
    actions::progress()
}

#[tauri::command]
async fn stability_report() -> stability::Report {
    stability::report()
}

#[tauri::command]
async fn disks_list() -> Vec<deep::Disk> {
    deep::disks()
}

/// SSD wear, boot times and restore points: one elevated run.
#[tauri::command]
async fn deep_check() -> Result<deep::Deep, String> {
    let out = std::env::temp_dir().join(format!("whatsinside-deep-{}.json", std::process::id()));
    let code = actions::run_self_elevated(&format!("--deep \"{}\"", out.to_string_lossy()))?;
    let text = std::fs::read_to_string(&out).unwrap_or_default();
    let _ = std::fs::remove_file(&out);
    if code != 0 {
        return Err(format!("Hĺbková kontrola skončila s chybou {code}."));
    }
    deep::parse_deep(&text).ok_or_else(|| "Hĺbková kontrola nevrátila výsledok.".to_string())
}

#[derive(serde::Serialize)]
struct RestoreInfo {
    protection: bool,
    last: u64,
    error: Option<String>,
}

#[tauri::command]
async fn restore_status() -> RestoreInfo {
    let s = actions::restore_state();
    RestoreInfo { protection: deep::protection(), last: s.last, error: s.error }
}

#[tauri::command]
async fn changes_list() -> Vec<actions::Change> {
    actions::changes()
}

#[tauri::command]
async fn changes_undo(index: usize) -> Result<(), String> {
    actions::undo(index)
}

#[tauri::command]
async fn tweaks_list() -> Vec<tweaks::State> {
    tweaks::list()
}

#[tauri::command]
async fn displays_list() -> Vec<display::Display> {
    display::list()
}

#[tauri::command]
async fn bench_start(
    state: State<'_, AppState>,
    exe: String,
    label: String,
    seconds: u32,
    delay: u32,
) -> Result<(), String> {
    state.bench.start(exe, label, seconds, delay)
}

#[tauri::command]
async fn bench_status(state: State<'_, AppState>) -> Result<bench::Status, String> {
    Ok(state.bench.status())
}

#[tauri::command]
async fn bench_cancel(state: State<'_, AppState>) -> Result<(), String> {
    state.bench.cancel()
}

#[tauri::command]
async fn bench_list() -> Vec<bench::Run> {
    bench::list()
}

#[tauri::command]
async fn bench_delete(id: u64) {
    bench::delete(id)
}

#[tauri::command]
async fn gpu_sample() -> Option<gpu::Sample> {
    gpu::sample()
}

#[tauri::command]
async fn appx_list() -> Vec<appx::App> {
    appx::list()
}

#[tauri::command]
async fn games_list() -> Vec<games::Game> {
    games::list()
}

#[tauri::command]
async fn shader_caches() -> Vec<games::ShaderCache> {
    games::shader_caches()
}

#[tauri::command]
async fn update_check() -> update::Check {
    update::check()
}

/// Downloads the new version, starts the installer and quits.
#[tauri::command]
async fn update_install(app: tauri::AppHandle, latest: update::Latest) -> Result<(), String> {
    update::install(&latest)?;
    app.exit(0);
    Ok(())
}

#[tauri::command]
async fn hw_scan() -> hw::HwReport {
    hw::scan()
}

#[tauri::command]
async fn storage_drives() -> Vec<storage::Drive> {
    storage::drives()
}

#[tauri::command]
async fn storage_start(
    state: State<'_, AppState>,
    root: String,
    fast: Option<bool>,
) -> Result<(), String> {
    if !std::path::Path::new(&root).is_dir() {
        return Err("Tento priečinok neexistuje.".into());
    }
    let letter = drive_letter(&root);
    match (fast.unwrap_or(false), letter) {
        (true, Some(l)) => state.scanner.start_with(root, Some(Box::new(move || fast_scan(l)))),
        _ => state.scanner.start(root),
    }
    Ok(())
}

/// "C:\\" → 'C'. Only whole drives can be read through the MFT.
fn drive_letter(root: &str) -> Option<char> {
    let r = root.trim_end_matches(['\\', '/']);
    let mut c = r.chars();
    match (c.next(), c.next(), c.next()) {
        (Some(l), Some(':'), None) if l.is_ascii_alphabetic() => Some(l.to_ascii_uppercase()),
        _ => None,
    }
}

/// Reads a drive's MFT: directly when we're admin, otherwise through an
/// elevated copy of ourselves (one UAC prompt).
fn fast_scan(letter: char) -> Result<mft::Volume, String> {
    if actions::is_admin() {
        return read_mft(letter);
    }
    let out = std::env::temp_dir().join(format!("whatsinside-mft-{}-{}.bin", std::process::id(), letter));
    let code = actions::run_self_elevated(&format!("--mft {letter} \"{}\"", out.to_string_lossy()))?;
    let bytes = std::fs::read(&out);
    let err = std::fs::read_to_string(out.with_extension("err")).ok();
    let _ = std::fs::remove_file(&out);
    let _ = std::fs::remove_file(out.with_extension("err"));
    if code != 0 {
        return Err(err.unwrap_or_else(|| format!("Rýchly scan skončil s chybou {code}.")));
    }
    mft::read_file(&bytes.map_err(|e| e.to_string())?)
}

fn read_mft(letter: char) -> Result<mft::Volume, String> {
    let mut dev = std::fs::File::open(format!("\\\\.\\{letter}:"))
        .map_err(|e| format!("Disk sa nedá otvoriť: {e}"))?;
    // Raw volume reads must stay sector-aligned, so no BufReader here:
    // every read below is a whole sector, record or cluster run.
    mft::read_volume(&mut dev, &|_| {})
}

#[tauri::command]
async fn storage_cancel(state: State<'_, AppState>) -> Result<(), String> {
    state.scanner.cancel();
    Ok(())
}

#[tauri::command]
async fn storage_status(state: State<'_, AppState>) -> Result<storage::Status, String> {
    Ok(state.scanner.status())
}

#[tauri::command]
async fn storage_node(
    state: State<'_, AppState>,
    id: u32,
) -> Result<Option<storage::Listing>, String> {
    Ok(state.scanner.with_tree(|t| t.describe(id)).flatten())
}

#[tauri::command]
async fn storage_top_files(state: State<'_, AppState>) -> Result<Vec<storage::TopFile>, String> {
    Ok(state
        .scanner
        .with_tree(|t| t.top_files.clone())
        .unwrap_or_default())
}

#[tauri::command]
async fn storage_caches(state: State<'_, AppState>) -> Result<Vec<storage::CacheHit>, String> {
    Ok(state
        .scanner
        .with_tree(|t| t.caches.clone())
        .unwrap_or_default())
}

// ---------------------------------------------------------------- duplicates, moving

#[tauri::command]
async fn dupes_start(state: State<'_, AppState>) -> Result<usize, String> {
    let c = state.scanner.with_tree(|t| t.duplicate_candidates()).ok_or("Najprv naskenuj disk.")?;
    let n = c.len();
    state.dupes.start(c);
    Ok(n)
}

#[tauri::command]
async fn dupes_status(state: State<'_, AppState>) -> Result<files::DupStatus, String> {
    Ok(state.dupes.status())
}

#[tauri::command]
async fn dupes_cancel(state: State<'_, AppState>) -> Result<(), String> {
    state.dupes.cancel();
    Ok(())
}

#[tauri::command]
async fn pick_folder(title: String) -> Option<String> {
    files::pick_folder(&title)
}

// ---------------------------------------------------------------- programs

#[tauri::command]
async fn programs_list() -> Vec<programs::Program> {
    programs::list()
}

#[tauri::command]
async fn programs_sizes(list: Vec<(String, String)>) -> std::collections::HashMap<String, u64> {
    programs::sizes(&list)
}

/// What removed programs left behind; `programs` are their entries from before.
#[tauri::command]
async fn leftovers_find(programs: Vec<programs::Program>) -> Vec<leftovers::Item> {
    leftovers::find(&programs)
}

#[tauri::command]
async fn leftovers_old() -> Vec<leftovers::Item> {
    leftovers::old()
}

#[tauri::command]
async fn open_backups() -> Result<(), String> {
    reveal(&leftovers::backup_dir()?.to_string_lossy())
}

// ---------------------------------------------------------------- safety

#[tauri::command]
async fn risk_check() -> Vec<risk::Checked> {
    risk::check(&autostart::list(&actions::changed_services()), None)
}

#[derive(serde::Serialize)]
struct ScanResult {
    clean: bool,
    text: String,
}

#[tauri::command]
async fn defender_scan(path: String) -> Result<ScanResult, String> {
    risk::defender_scan(&path).map(|(clean, text)| ScanResult { clean, text })
}

#[tauri::command]
async fn net_host(ip: String) -> Option<String> {
    risk::host_of(&ip)
}

/// Opens VirusTotal at the file's fingerprint. The file itself never leaves the PC.
#[tauri::command]
async fn virustotal(path: String) -> Result<(), String> {
    let h = risk::file_hash(&path)?;
    open_web(&format!("https://www.virustotal.com/gui/file/{h}"))
}

fn open_web(url: &str) -> Result<(), String> {
    #[cfg(windows)]
    {
        std::process::Command::new("explorer.exe").arg(url).spawn().map(|_| ()).map_err(|e| e.to_string())
    }
    #[cfg(not(windows))]
    {
        let _ = url;
        Err("Len na Windows.".into())
    }
}

/// Shows a program's file or folder in File Explorer.
#[tauri::command]
async fn reveal_path(path: String) -> Result<(), String> {
    if path.contains('"') || !std::path::Path::new(&path).is_absolute() || !std::path::Path::new(&path).exists() {
        return Err("Táto cesta už neexistuje.".into());
    }
    reveal(&path)
}

// ---------------------------------------------------------------- care

#[tauri::command]
async fn updates_list() -> Result<Vec<setup::Update>, String> {
    setup::updates()
}

#[tauri::command]
async fn security_state() -> care::Security {
    care::security()
}

#[tauri::command]
async fn batteries() -> Vec<care::Battery> {
    care::batteries()
}

#[tauri::command]
async fn extensions_list() -> Vec<care::Extension> {
    care::extensions()
}

#[tauri::command]
async fn cpu_temp() -> Option<care::CpuTemp> {
    care::cpu_temp()
}

/// Opens File Explorer at a path. Only paths inside the scanned folder are
/// accepted, so the UI can't be used to launch arbitrary things.
#[tauri::command]
async fn storage_reveal(state: State<'_, AppState>, path: String) -> Result<(), String> {
    let allowed = state
        .scanner
        .with_tree(|t| t.contains_path(&path))
        .unwrap_or(false);
    if !allowed || path.contains('"') {
        return Err("Táto cesta nie je v naskenovanom priečinku.".into());
    }
    reveal(&path)
}

#[tauri::command]
async fn storage_owners(state: State<'_, AppState>) -> Result<storage::Owners, String> {
    Ok(state.scanner.with_tree(|t| t.owners()).unwrap_or_default())
}

#[tauri::command]
async fn storage_growth(state: State<'_, AppState>) -> Result<storage::Growth, String> {
    Ok(state.scanner.with_tree(|t| t.growth()).unwrap_or_default())
}

#[tauri::command]
async fn storage_old(state: State<'_, AppState>) -> Result<Vec<storage::OldFile>, String> {
    Ok(state
        .scanner
        .with_tree(|t| t.old_files.clone())
        .unwrap_or_default())
}

#[tauri::command]
async fn storage_search(
    state: State<'_, AppState>,
    query: String,
) -> Result<Vec<storage::Hit>, String> {
    Ok(state
        .scanner
        .with_tree(|t| t.search(&query, 200))
        .unwrap_or_default())
}

#[derive(serde::Deserialize)]
struct CleanItem {
    /// "cache" (delete contents), "trash" (to the Recycle Bin), "bin" (empty
    /// it), "move" (to `dest`), "windows_old"
    kind: String,
    path: String,
    label: String,
    #[serde(default)]
    permanent: bool,
    #[serde(default)]
    dest: String,
}

/// Cleans caches, sends files to the Recycle Bin or empties it. Cache
/// folders are checked against the known rules, files must be inside the
/// scanned folder. Afterwards the scan result follows along.
#[tauri::command]
async fn storage_clean(state: State<'_, AppState>, items: Vec<CleanItem>) -> Result<Vec<actions::Outcome>, String> {
    let mut acts = Vec::new();
    for it in &items {
        acts.push(match it.kind.as_str() {
            "cache" => {
                if storage::clean_rule(&it.path).is_none() {
                    return Err(format!("{} nie je známa cache.", it.path));
                }
                actions::Action::Clean { path: it.path.clone(), label: it.label.clone() }
            }
            "trash" => {
                let inside = state.scanner.with_tree(|t| t.contains_path(&it.path)).unwrap_or(false);
                if !inside {
                    return Err("Tento súbor nie je v naskenovanom priečinku.".into());
                }
                actions::Action::Trash { path: it.path.clone(), label: it.label.clone(), permanent: it.permanent }
            }
            "move" => actions::Action::Move { path: it.path.clone(), dest: it.dest.clone(), label: it.label.clone() },
            "windows_old" => actions::Action::RemoveWindowsOld,
            "bin" => actions::Action::EmptyBin,
            _ => return Err("Neznáma akcia.".into()),
        });
    }
    let sizes: Vec<u64> = items.iter().map(|it| if it.kind == "move" { state.scanner.with_tree(|t| t.size_of(&it.path)).unwrap_or(0) } else { 0 }).collect();
    let res = actions::apply(acts, None);
    state.scanner.with_tree_mut(|t| {
        for ((it, r), size) in items.iter().zip(&res).zip(sizes) {
            match (r.ok, it.kind.as_str()) {
                (true, "move") => t.shrink(&it.path, size, true),
                (true, k) if k != "bin" => t.shrink(&it.path, r.freed.unwrap_or(0), k == "trash"),
                _ => {}
            }
        }
    });
    let gone: Vec<String> = items.iter().zip(&res).filter(|(i, r)| r.ok && matches!(i.kind.as_str(), "trash" | "move")).map(|(i, _)| i.path.clone()).collect();
    if !gone.is_empty() {
        state.dupes.removed(&gone);
    }
    Ok(res)
}

#[derive(serde::Serialize)]
struct Quick {
    caches: Vec<storage::QuickHit>,
    installers: Vec<storage::OldFile>,
}

/// Sizes the well-known cleanup spots without a full scan (a second or two).
#[tauri::command]
async fn quick_check() -> Quick {
    let downloads = std::env::var("USERPROFILE")
        .ok()
        .map(|u| std::path::PathBuf::from(u).join("Downloads"));
    let (caches, installers) = storage::quick_check(&storage::quick_check_paths(), downloads);
    Quick { caches, installers }
}

#[tauri::command]
async fn system_facts() -> system::Facts {
    system::facts()
}

#[tauri::command]
async fn pc_specs() -> system::Specs {
    system::specs()
}

/// Saves the share card PNG to Pictures\WhatsInside and shows it in Explorer.
#[tauri::command]
async fn save_card(png_base64: String) -> Result<String, String> {
    use base64::Engine;
    let bytes = base64::engine::general_purpose::STANDARD
        .decode(png_base64.trim_start_matches("data:image/png;base64,"))
        .map_err(|e| e.to_string())?;
    if !bytes.starts_with(&[0x89, b'P', b'N', b'G']) {
        return Err("Neplatný obrázok.".into());
    }
    let home = std::env::var("USERPROFILE")
        .map_err(|_| "Nenašiel som priečinok používateľa.".to_string())?;
    let dir = std::path::Path::new(&home)
        .join("Pictures")
        .join("WhatsInside");
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    let secs = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0);
    let path = dir.join(format!("WhatsInside-PC-{secs}.png"));
    std::fs::write(&path, bytes).map_err(|e| e.to_string())?;
    let p = path.to_string_lossy().into_owned();
    let _ = reveal(&p);
    Ok(p)
}

#[cfg(windows)]
fn reveal(path: &str) -> Result<(), String> {
    use std::os::windows::process::CommandExt;
    let p = std::path::Path::new(path);
    let mut cmd = std::process::Command::new("explorer");
    if p.is_dir() {
        cmd.raw_arg(format!("\"{path}\""));
    } else {
        cmd.raw_arg(format!("/select,\"{path}\""));
    }
    cmd.spawn().map(|_| ()).map_err(|e| e.to_string())
}

#[cfg(not(windows))]
fn reveal(_path: &str) -> Result<(), String> {
    Err("Len na Windows.".into())
}

fn main() {
    // Elevated helper mode: run a batch of changes after the UAC prompt, then quit.
    let args: Vec<String> = std::env::args().collect();
    if let Some(i) = args.iter().position(|a| a == "--mft") {
        // Elevated helper: read the drive's MFT into a compact file.
        let (Some(l), Some(out)) = (args.get(i + 1).and_then(|s| s.chars().next()), args.get(i + 2)) else {
            std::process::exit(2);
        };
        let out = std::path::PathBuf::from(out);
        match read_mft(l.to_ascii_uppercase()) {
            Ok(v) => {
                let ok = std::fs::File::create(&out)
                    .map(std::io::BufWriter::new)
                    .and_then(|mut w| {
                        mft::write_volume(&v, &mut w)?;
                        std::io::Write::flush(&mut w)
                    });
                std::process::exit(if ok.is_ok() { 0 } else { 3 });
            }
            Err(e) => {
                let _ = std::fs::write(out.with_extension("err"), e);
                std::process::exit(1);
            }
        }
    }
    if let Some(i) = args.iter().position(|a| a == "--deep") {
        let code = args.get(i + 1).map(|o| deep::run_helper(o)).unwrap_or(2);
        std::process::exit(code);
    }
    if let Some(i) = args.iter().position(|a| a == "--apply") {
        if let (Some(input), Some(output), Some(sha)) = (args.get(i + 1), args.get(i + 2), args.get(i + 3)) {
            actions::run_batch(input, output, sha);
        }
        return;
    }
    let hidden = args.iter().any(|a| a == "--guard");
    tauri::Builder::default()
        // A second start just brings up the one that already runs.
        .plugin(tauri_plugin_single_instance::init(|app, args, _| {
            if !args.iter().any(|a| a == "--guard") {
                show_main(app);
            }
        }))
        .plugin(tauri_plugin_notification::init())
        .setup(move |app| {
            let g = guard::settings();
            if g.on {
                guard_on(app.handle());
            }
            if !(hidden && g.on) {
                main_window(app.handle())?;
            }
            Ok(())
        })
        .on_window_event(|w, e| {
            // While a tuning step is being watched, closing the window hides it to the tray.
            if let tauri::WindowEvent::CloseRequested { api, .. } = e {
                if watch::active() {
                    api.prevent_close();
                    let _ = w.hide();
                    if watch::first_hide() {
                        use tauri::Manager;
                        notify(w.app_handle(), "WhatsInside stráži ďalej", "Počas ladenia ostávam v lište pri hodinách a ozvem sa, ak Windows zachytí chybu hardvéru.");
                    }
                }
            }
        })
        .manage(AppState::default())
        .invoke_handler(tauri::generate_handler![
            procs_snapshot,
            autostart_list,
            hw_scan,
            storage_drives,
            storage_start,
            storage_cancel,
            storage_status,
            storage_node,
            storage_top_files,
            storage_caches,
            storage_reveal,
            storage_owners,
            storage_old,
            storage_search,
            storage_clean,
            storage_growth,
            stability_report,
            disks_list,
            deep_check,
            restore_status,
            quick_check,
            system_facts,
            pc_specs,
            save_card,
            actions_apply,
            changes_list,
            changes_undo,
            update_check,
            update_install,
            tweaks_list,
            displays_list,
            bench_start,
            bench_status,
            bench_cancel,
            bench_list,
            bench_delete,
            gpu_sample,
            games_list,
            appx_list,
            shader_caches,
            tune_watch,
            setup_status,
            actions_progress,
            open_system,
            store_get,
            store_set,
            changes_undo_run,
            guard_get,
            guard_set,
            dupes_start,
            dupes_status,
            dupes_cancel,
            pick_folder,
            programs_list,
            programs_sizes,
            leftovers_find,
            leftovers_old,
            open_backups,
            risk_check,
            defender_scan,
            net_host,
            virustotal,
            reveal_path,
            updates_list,
            security_state,
            batteries,
            extensions_list,
            cpu_temp,
        ])
        .build(tauri::generate_context!())
        .expect("WhatsInside sa nepodarilo spustiť")
        .run(|_, e| {
            // Guard mode: the window closes for real, the app stays in the tray.
            // `code` is set when we quit on purpose (tray menu, update).
            if let tauri::RunEvent::ExitRequested { api, code: None, .. } = e {
                if guard::active() {
                    api.prevent_exit();
                }
            }
        });
}

#[cfg(test)]
mod tests {
    #[test]
    fn store_keys_stay_inside_the_data_folder() {
        assert!(super::store_path("../evil").is_none());
        assert!(super::store_path("").is_none());
        assert!(super::store_path("Tune").is_none());
    }

    #[test]
    fn only_whole_drives_go_fast() {
        assert_eq!(super::drive_letter("C:\\"), Some('C'));
        assert_eq!(super::drive_letter("d:"), Some('D'));
        assert_eq!(super::drive_letter("C:\\Users"), None);
    }
}
