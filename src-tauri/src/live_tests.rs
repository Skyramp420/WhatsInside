//! Tests that talk to a real Windows: registry, Recycle Bin, an uninstall
//! from start to finish. CI runs them on every push. Everything they create
//! carries a unique name and is removed again.

use crate::{actions, autostart, care, files, guard, leftovers, procs, programs, regw, risk, storage, tweaks};
use std::path::{Path, PathBuf};
use winreg::enums::*;
use winreg::RegKey;

fn hkcu() -> RegKey {
    RegKey::predef(HKEY_CURRENT_USER)
}
fn env(k: &str) -> PathBuf {
    PathBuf::from(std::env::var(k).unwrap())
}

#[test]
fn undo_brings_back_a_custom_value() {
    // The user's own value (200) is neither ours (100) nor the default (400).
    let t = tweaks::find("menu_delay").unwrap();
    let k = hkcu().open_subkey_with_flags(r"Control Panel\Desktop", KEY_READ | KEY_WRITE).unwrap();
    let original: Option<String> = k.get_value("MenuShowDelay").ok();
    k.set_value("MenuShowDelay", &"200").unwrap();
    let before = tweaks::capture(t);
    let apply = |c: &tweaks::Cmd| regw::run(&regw::parse(&c.args).unwrap()).unwrap();
    tweaks::commands(t, true).iter().for_each(apply);
    assert_eq!(k.get_value::<String, _>("MenuShowDelay").unwrap(), "100");
    for s in tweaks::revert_steps(t, &before) {
        match s {
            tweaks::Step::Write { key, name, raw } => regw::write_raw(key, name, &raw).unwrap(),
            tweaks::Step::Run(c) => apply(&c),
        }
    }
    assert_eq!(k.get_value::<String, _>("MenuShowDelay").unwrap(), "200");
    match original {
        Some(v) => k.set_value("MenuShowDelay", &v).unwrap(),
        None => k.delete_value("MenuShowDelay").unwrap(),
    }
}

#[test]
fn files_move_and_go_to_the_bin() {
    let base = std::env::temp_dir().join(format!("wi-live-{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&base);
    std::fs::create_dir_all(base.join("to")).unwrap();
    let f = base.join("video.bin");
    std::fs::write(&f, vec![7u8; 5000]).unwrap();
    std::fs::write(base.join("to").join("video.bin"), b"other").unwrap();
    files::move_to(&f.to_string_lossy(), &base.join("to").to_string_lossy()).unwrap();
    let moved = base.join("to").join("video (2).bin");
    assert!(!f.exists() && moved.exists());
    assert_eq!(std::fs::read(base.join("to").join("video.bin")).unwrap(), b"other");
    assert_eq!(files::trash(&moved.to_string_lossy(), false).unwrap(), 5000);
    assert!(!moved.exists());
    assert!(files::trash(&moved.to_string_lossy(), false).is_err());
    assert!(files::trash(r"C:\Windows\System32\drivers", false).is_err());
    std::fs::write(&f, b"x").unwrap();
    files::trash(&f.to_string_lossy(), true).unwrap();
    assert!(!f.exists());
    let _ = std::fs::remove_dir_all(&base);
}

/// A pretend program with everything a messy uninstaller leaves behind.
#[test]
fn uninstall_and_leftovers_end_to_end() {
    let name = format!("Wizzlefang{}", std::process::id());
    let dir = env("LOCALAPPDATA").join("Programs").join(&name);
    let data = env("APPDATA").join(&name);
    let unrelated = env("APPDATA").join(format!("{name}er Other"));
    for d in [&dir, &data, &unrelated] {
        std::fs::create_dir_all(d).unwrap();
    }
    std::fs::write(data.join("settings.ini"), b"a=1").unwrap();
    let exe = dir.join("app.exe");
    std::fs::write(&exe, b"MZ").unwrap();
    let un = format!(r"Software\Microsoft\Windows\CurrentVersion\Uninstall\{name}");
    let (u, _) = hkcu().create_subkey(&un).unwrap();
    u.set_value("DisplayName", &format!("{name} 1.2.3 (x64)")).unwrap();
    u.set_value("InstallLocation", &dir.to_string_lossy().as_ref()).unwrap();
    // "Uninstalls" by deleting its exe and its entry, and leaves the rest.
    let sys = env("SystemRoot").join("System32");
    let bat = dir.join("uninstall.bat");
    std::fs::write(&bat, format!("@echo off\r\ndel \"{}\"\r\n\"{}\" delete \"HKCU\\{un}\" /f\r\n", exe.display(), sys.join("reg.exe").display())).unwrap();
    u.set_value("UninstallString", &format!("\"{}\" /c \"{}\"", sys.join("cmd.exe").display(), bat.display())).unwrap();
    hkcu().create_subkey(format!(r"Software\{name}\Settings")).unwrap();
    let run = hkcu().create_subkey(r"Software\Microsoft\Windows\CurrentVersion\Run").unwrap().0;
    run.set_value(&name, &format!("\"{}\" --tray", exe.display())).unwrap();

    let id = format!("HKCU|{name}");
    let p = programs::list().into_iter().find(|p| p.id == id).expect("listed");
    assert_eq!(p.dir.as_deref().map(str::to_lowercase), Some(dir.to_string_lossy().to_lowercase()));
    assert!(!p.broken && !programs::needs_admin(&id));

    // Still installed: nothing of it may be touched.
    let busy = leftovers::Item { kind: "folder".into(), path: dir.to_string_lossy().into_owned(), ..Default::default() };
    assert!(leftovers::remove(&busy).is_err());
    programs::uninstall(&id, false).unwrap();
    assert!(!programs::list().iter().any(|p| p.id == id));

    let found = leftovers::find(&[p]);
    let has = |kind: &str, end: &str| found.iter().any(|i| i.kind == kind && i.sure == "sure" && i.path.to_lowercase().ends_with(&end.to_lowercase()));
    assert!(has("folder", &format!(r"Programs\{name}")), "{found:#?}");
    // Its data is found, but nobody picks it for the user.
    assert!(!has("folder", &format!(r"Roaming\{name}")) && found.iter().any(|i| i.data && i.sure == "maybe" && i.path.eq_ignore_ascii_case(&data.to_string_lossy())), "{found:#?}");
    assert!(has("reg", &format!(r"HKCU\SOFTWARE\{name}")), "{found:#?}");
    assert!(found.iter().any(|i| i.kind == "value" && i.value == name), "{found:#?}");
    assert!(!found.iter().any(|i| i.path.contains("Other")), "{found:#?}");

    let backups = || std::fs::read_dir(leftovers::backup_dir().unwrap()).unwrap().count();
    let n = backups();
    for i in &found {
        leftovers::remove(i).unwrap_or_else(|e| panic!("{i:?}: {e}"));
    }
    assert!(!dir.exists() && !data.exists() && unrelated.exists());
    assert!(hkcu().open_subkey(format!(r"Software\{name}")).is_err());
    assert!(run.get_value::<String, _>(&name).is_err());
    assert_eq!(backups(), n + 2);
    let _ = std::fs::remove_dir_all(&unrelated);
}

#[test]
fn signatures_and_connections() {
    let me = std::env::current_exe().unwrap();
    let l = risk::check(&[], None);
    assert!(l.iter().all(|c| !c.path.eq_ignore_ascii_case(&me.to_string_lossy())));
    for p in [r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe", r"C:\Program Files\PowerShell\7\pwsh.exe"] {
        if Path::new(p).exists() {
            let s = risk::signature_for_test(p);
            println!("{p}: {s:?}");
            assert!(matches!(&s, risk::Signature::Valid { by } if !by.is_empty()), "{p}: {s:?}");
        }
    }
    assert_eq!(risk::signature_for_test(&me.to_string_lossy()), risk::Signature::None);
}

#[test]
fn reading_the_system_works() {
    assert!(procs::paths().len() > 1);
    fn timed<R>(what: &str, f: impl FnOnce() -> R) -> R {
        let t = std::time::Instant::now();
        let r = f();
        println!("{what}: {} ms", t.elapsed().as_millis());
        r
    }
    let auto = timed("startup", || autostart::list(&Default::default()));
    println!("  {} entries", auto.len());
    let progs = timed("programs", programs::list);
    println!("  {} programs, {} with a folder, {} silent, {} used", progs.len(), progs.iter().filter(|p| p.dir.is_some()).count(), progs.iter().filter(|p| p.quiet).count(), progs.iter().filter(|p| p.last_used.is_some()).count());
    for p in &progs {
        println!("  {:?} {} | {} | {:?} | {}", p.kind, p.name, p.role, p.dir, p.size >> 20);
    }
    for (id, size) in timed("sizes", || programs::sizes(&progs.iter().filter(|p| p.size == 0).filter_map(|p| Some((p.id.clone(), p.dir.clone()?))).collect::<Vec<_>>())) {
        println!("  {id} {}", size >> 20);
    }
    for i in timed("old leftovers", leftovers::old) {
        println!("  {} {} {} {}", i.sure, i.kind, i.path, i.value);
    }
    let checked = timed("risk", || risk::check(&auto, None));
    for c in &checked {
        println!("  {} {} {:?} {:?} {} conns", c.level, c.path, c.signature, c.reasons.iter().map(|r| r.points).collect::<Vec<_>>(), c.conns.len());
    }
    println!("security: {:?}", timed("security", care::security));
    timed("battery", care::batteries);
    timed("extensions", care::extensions);
    timed("temperature", care::cpu_temp);
    println!("updates: {:?}", timed("winget", crate::setup::updates));
    // Nothing on a clean machine may be called dangerous.
    assert!(checked.iter().all(|c| c.level != "high"), "{checked:#?}");
    // Every folder of a quick-check entry is one we may clean.
    for (p, r) in storage::quick_check_paths() {
        assert!(r.how == "windows" || storage::clean_rule(&p).is_some(), "{p}");
    }
}

#[test]
fn guard_adds_and_removes_its_startup_entry() {
    let run = hkcu().create_subkey(r"Software\Microsoft\Windows\CurrentVersion\Run").unwrap().0;
    guard::save(&guard::Settings { on: true, with_windows: true }).unwrap();
    assert!(run.get_value::<String, _>("WhatsInside").unwrap().ends_with("--guard"));
    guard::save(&guard::Settings { on: false, with_windows: true }).unwrap();
    assert!(run.get_value::<String, _>("WhatsInside").is_err());
    guard::save(&guard::Settings::default()).unwrap();
}

#[test]
fn a_whole_run_applies_logs_and_undoes() {
    let key = |k: &str| actions::Action::Startup { id: format!("tweak:{k}"), name: k.into(), toggle: autostart::Toggle::Tweak { key: k.into() }, enable: true };
    let on = |k: &str| tweaks::list().into_iter().find(|t| t.key == k).unwrap().on;
    let keys = ["ad_id", "explorer_thispc", "classic_menu"];
    let before: Vec<bool> = keys.iter().map(|k| on(k)).collect();
    let run = format!("test-{}", std::process::id());
    let out = actions::apply(keys.iter().map(|k| key(k)).collect(), Some(run.clone()));
    assert!(out.iter().all(|o| o.ok), "{out:?}");
    assert!(keys.iter().all(|k| on(k)));
    let (ok, failed, err) = actions::undo_run(&run);
    assert_eq!((ok, failed), (3, 0), "{err:?}");
    assert_eq!(keys.iter().map(|k| on(k)).collect::<Vec<_>>(), before);
    assert_eq!(actions::undo_run(&run).0, 0);
}
