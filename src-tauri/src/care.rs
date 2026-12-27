//! Looking after Windows: its own repair tools, security at a glance,
//! browser extensions, battery wear and the processor temperature.
//!
//! Nothing here invents a repair of its own. It runs the tools Microsoft
//! ships (SFC, DISM, Disk Cleanup, defrag /L, netsh) and says what they said.

use serde::{Deserialize, Serialize};
use std::path::Path;

pub fn repair_name(what: &str) -> &'static str {
    match what {
        "sfc" => "Oprava súborov Windowsu (SFC)",
        "dism" => "Oprava obrazu Windowsu (DISM)",
        "components" => "Čistenie starých súčastí Windowsu",
        "dns" => "Vyčistenie DNS",
        "network" => "Obnovenie siete",
        _ => "Údržba",
    }
}

/// SFC's result in plain words, from its log-independent exit text. The
/// output is translated, so the codes around it decide.
pub fn sfc_result(code: i32, cbs_repaired: bool, cbs_failed: bool) -> Result<String, String> {
    if cbs_failed {
        return Err("Našiel poškodené súbory, ale všetky opraviť nevedel. Spusti opravu obrazu (DISM) a potom SFC znova.".into());
    }
    if cbs_repaired {
        return Ok("Našiel poškodené súbory a opravil ich. Reštartuj PC.".into());
    }
    match code {
        0 => Ok("Všetky súbory Windowsu sú v poriadku.".into()),
        c => Err(format!("SFC skončil s chybou {c}. Reštartuj PC a skús to znova.")),
    }
}

/// What SFC wrote into CBS.log since `from` (text of the new part).
pub fn read_cbs(new_part: &str) -> (bool, bool) {
    let sr: Vec<&str> = new_part.lines().filter(|l| l.contains("[SR]")).collect();
    (sr.iter().any(|l| l.contains("Repairing corrupted file") || l.contains("Repaired file")), sr.iter().any(|l| l.contains("Cannot repair member file") || l.contains("Could not reproject corrupted file")))
}

// ---------------------------------------------------------------- security

#[derive(Serialize, Deserialize, Clone, Debug, Default, PartialEq)]
#[serde(default)]
pub struct Security {
    /// Names of registered antivirus programs that are switched on.
    pub antivirus: Vec<String>,
    pub realtime: Option<bool>,
    /// Age of Defender's virus definitions in days.
    pub definitions_age: Option<u32>,
    pub tamper: Option<bool>,
    pub firewall: Option<bool>,
    pub uac: Option<bool>,
    pub secure_boot: Option<bool>,
    /// Drive encryption of the system drive: 1 on, 2 off, 3 encrypting, …
    pub bitlocker: Option<u32>,
    /// Days since the last installed Windows update.
    pub update_age: Option<u32>,
    pub smartscreen: Option<bool>,
}

#[cfg_attr(not(windows), allow(dead_code))]
const SECURITY_PS: &str = r#"
$ErrorActionPreference='SilentlyContinue'
$o=@{}
$o.antivirus=@(Get-CimInstance -Namespace root/SecurityCenter2 -ClassName AntiVirusProduct | Where-Object { (($_.productState -shr 12) -band 0xF) -eq 1 } | ForEach-Object { [string]$_.displayName })
$m=Get-MpComputerStatus
if($m){ $o.realtime=[bool]$m.RealTimeProtectionEnabled; $o.definitions_age=[int]$m.AntivirusSignatureAge; $o.tamper=[bool]$m.IsTamperProtected }
$f=@(Get-NetFirewallProfile); if($f.Count){ $o.firewall=(@($f | Where-Object { $_.Enabled -ne 'True' }).Count -eq 0) }
$u=(Get-ItemProperty 'HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\Policies\System').EnableLUA; if($u -ne $null){ $o.uac=($u -ne 0) }
$s=(Get-ItemProperty 'HKLM:\SYSTEM\CurrentControlSet\Control\SecureBoot\State').UEFISecureBootEnabled; if($s -ne $null){ $o.secure_boot=($s -eq 1) }
$b=(New-Object -ComObject Shell.Application).NameSpace("$env:SystemDrive\").Self.ExtendedProperty('System.Volume.BitLockerProtection'); if($b -ne $null){ $o.bitlocker=[int]$b }
$h=Get-HotFix | Where-Object InstalledOn | Sort-Object InstalledOn | Select-Object -Last 1; if($h){ $o.update_age=[int]((Get-Date)-$h.InstalledOn).TotalDays }
$e=(Get-ItemProperty 'HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\Explorer').SmartScreenEnabled; $o.smartscreen=($e -ne 'Off')
$o | ConvertTo-Json -Compress
"#;

pub fn parse_security(json: &str) -> Option<Security> {
    let mut v: serde_json::Value = serde_json::from_str(json.trim().trim_start_matches('\u{feff}')).ok()?;
    // A list of one comes back as a bare string.
    if let Some(a) = v.get_mut("antivirus") {
        if a.is_string() {
            *a = serde_json::json!([a.clone()]);
        } else if a.is_null() {
            *a = serde_json::json!([]);
        }
    }
    serde_json::from_value(v).ok()
}

// ---------------------------------------------------------------- battery

#[derive(Serialize, Clone, Debug, Default, PartialEq)]
pub struct Battery {
    pub name: String,
    pub design: u64,
    pub full: u64,
    pub cycles: u32,
}

fn tag<'a>(xml: &'a str, name: &str) -> Option<&'a str> {
    let a = xml.find(&format!("<{name}>"))? + name.len() + 2;
    let b = xml[a..].find(&format!("</{name}>"))? + a;
    Some(xml[a..b].trim())
}

/// Batteries from `powercfg /batteryreport /xml`.
pub fn parse_battery(xml: &str) -> Vec<Battery> {
    xml.split("<Battery>")
        .skip(1)
        .filter_map(|b| {
            let num = |n| tag(b, n).and_then(|v| v.parse::<u64>().ok());
            Some(Battery { name: tag(b, "Id").unwrap_or("Batéria").to_string(), design: num("DesignCapacity")?, full: num("FullChargeCapacity")?, cycles: num("CycleCount").unwrap_or(0) as u32 })
        })
        .filter(|b| b.design > 0)
        .collect()
}

// ---------------------------------------------------------------- browser extensions

#[derive(Serialize, Clone, Debug, PartialEq, Eq)]
pub struct Extension {
    pub browser: &'static str,
    pub profile: String,
    pub id: String,
    pub name: String,
    pub version: String,
    pub enabled: bool,
    /// Not installed from the browser's store.
    pub sideloaded: bool,
    /// Installed by a policy or another program, the user can't remove it.
    pub forced: bool,
    /// Can read and change every page you visit.
    pub all_sites: bool,
    /// Other powerful permissions, in plain words.
    pub powers: Vec<&'static str>,
}

const POWERS: &[(&str, &str)] = &[
    ("nativeMessaging", "spúšťa program v PC"),
    ("debugger", "ovláda celý prehliadač"),
    ("proxy", "mení, kadiaľ ide internet"),
    ("cookies", "číta prihlásenia"),
    ("history", "číta históriu"),
    ("clipboardRead", "číta schránku"),
    ("webRequest", "vidí všetku komunikáciu"),
    ("management", "spravuje iné rozšírenia"),
];

fn is_all_sites(p: &str) -> bool {
    p == "<all_urls>" || p.starts_with("*://*/") || p.starts_with("https://*/") || p.starts_with("http://*/")
}

fn strings<'a>(v: &'a serde_json::Value, key: &str) -> Vec<&'a str> {
    v.get(key).and_then(|x| x.as_array()).into_iter().flatten().filter_map(|x| x.as_str()).collect()
}

/// One Chromium extension: its manifest and its entry in the profile's settings.
pub fn chromium_extension(browser: &'static str, profile: &str, id: &str, manifest: &serde_json::Value, settings: Option<&serde_json::Value>, message: impl Fn(&str) -> Option<String>) -> Option<Extension> {
    // Themes and the browser's own parts aren't interesting.
    if manifest.get("theme").is_some() {
        return None;
    }
    let raw = manifest.get("name")?.as_str()?;
    let name = raw.strip_prefix("__MSG_").and_then(|k| k.strip_suffix("__")).map(|k| message(k).unwrap_or_else(|| id.to_string())).unwrap_or_else(|| raw.to_string());
    let mut perms = strings(manifest, "permissions");
    perms.extend(strings(manifest, "host_permissions"));
    let scripts = manifest.get("content_scripts").and_then(|x| x.as_array()).into_iter().flatten().flat_map(|c| strings(c, "matches"));
    let all_sites = perms.iter().any(|p| is_all_sites(p)) || scripts.into_iter().any(is_all_sites);
    let s = |k: &str| settings.and_then(|s| s.get(k));
    let location = s("location").and_then(|x| x.as_i64()).unwrap_or(1);
    // 5 and 10 are components shipped with the browser.
    if location == 5 || location == 10 {
        return None;
    }
    let disabled = s("disable_reasons").is_some_and(|d| d.as_i64().is_some_and(|n| n != 0) || d.as_array().is_some_and(|a| !a.is_empty())) || s("state").and_then(|x| x.as_i64()) == Some(0);
    Some(Extension {
        browser,
        profile: profile.into(),
        id: id.into(),
        name,
        version: manifest.get("version").and_then(|v| v.as_str()).unwrap_or("").into(),
        enabled: !disabled,
        sideloaded: s("from_webstore").and_then(|x| x.as_bool()) == Some(false) && !matches!(location, 7 | 9),
        forced: matches!(location, 2 | 3 | 6 | 7 | 9),
        all_sites,
        powers: POWERS.iter().filter(|(p, _)| perms.contains(p)).map(|(_, t)| *t).collect(),
    })
}

/// Firefox keeps a list of everything in `extensions.json`.
pub fn firefox_extensions(profile: &str, json: &str) -> Vec<Extension> {
    let Ok(v) = serde_json::from_str::<serde_json::Value>(json) else { return Vec::new() };
    v.get("addons")
        .and_then(|a| a.as_array())
        .into_iter()
        .flatten()
        .filter(|a| a.get("type").and_then(|t| t.as_str()) == Some("extension"))
        .filter(|a| !a.get("location").and_then(|l| l.as_str()).is_some_and(|l| l.starts_with("app-builtin") || l.starts_with("app-system")))
        .filter_map(|a| {
            let up = a.get("userPermissions").cloned().unwrap_or_default();
            let mut perms = strings(&up, "permissions");
            perms.extend(strings(&up, "origins"));
            let src = a.get("sourceURI").and_then(|s| s.as_str()).unwrap_or("");
            Some(Extension {
                browser: "Firefox",
                profile: profile.into(),
                id: a.get("id")?.as_str()?.into(),
                name: a.pointer("/defaultLocale/name").and_then(|n| n.as_str()).unwrap_or("?").into(),
                version: a.get("version").and_then(|n| n.as_str()).unwrap_or("").into(),
                enabled: a.get("active").and_then(|x| x.as_bool()).unwrap_or(false),
                sideloaded: !src.is_empty() && !src.contains("addons.mozilla.org"),
                forced: a.get("foreignInstall").and_then(|x| x.as_bool()).unwrap_or(false),
                all_sites: perms.iter().any(|p| is_all_sites(p)),
                powers: POWERS.iter().filter(|(p, _)| perms.contains(p)).map(|(_, t)| *t).collect(),
            })
        })
        .collect()
}

fn json_file(p: &Path) -> Option<serde_json::Value> {
    let s = std::fs::read_to_string(p).ok()?;
    serde_json::from_str(s.trim_start_matches('\u{feff}')).ok()
}

/// Extensions in one Chromium profile folder.
fn chromium_profile(browser: &'static str, dir: &Path) -> Vec<Extension> {
    let profile = dir.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();
    let prefs: Vec<serde_json::Value> = ["Secure Preferences", "Preferences"].iter().filter_map(|f| json_file(&dir.join(f))).collect();
    let mut out = Vec::new();
    for e in std::fs::read_dir(dir.join("Extensions")).into_iter().flatten().flatten() {
        let id = e.file_name().to_string_lossy().into_owned();
        if id.len() != 32 {
            continue;
        }
        // One folder per version; the newest one counts.
        let Some(ver) = std::fs::read_dir(e.path()).into_iter().flatten().flatten().map(|v| v.path()).filter(|v| v.join("manifest.json").is_file()).max() else { continue };
        let Some(m) = json_file(&ver.join("manifest.json")) else { continue };
        let settings = prefs.iter().find_map(|p| p.pointer(&format!("/extensions/settings/{id}")));
        let locale = m.get("default_locale").and_then(|l| l.as_str()).unwrap_or("en").to_string();
        let msg = |k: &str| {
            [locale.as_str(), "en", "en_US"].iter().find_map(|l| {
                let j = json_file(&ver.join("_locales").join(l).join("messages.json"))?;
                j.as_object()?.iter().find(|(n, _)| n.eq_ignore_ascii_case(k))?.1.get("message")?.as_str().map(String::from)
            })
        };
        out.extend(chromium_extension(browser, &profile, &id, &m, settings, msg));
    }
    out
}

pub fn extensions() -> Vec<Extension> {
    let env = |k: &str| std::env::var(k).unwrap_or_default();
    let (local, roaming) = (env("LOCALAPPDATA"), env("APPDATA"));
    let mut out = Vec::new();
    for (name, root) in [
        ("Chrome", format!(r"{local}\Google\Chrome\User Data")),
        ("Edge", format!(r"{local}\Microsoft\Edge\User Data")),
        ("Brave", format!(r"{local}\BraveSoftware\Brave-Browser\User Data")),
        ("Vivaldi", format!(r"{local}\Vivaldi\User Data")),
        ("Opera", format!(r"{roaming}\Opera Software")),
    ] {
        for p in std::fs::read_dir(root).into_iter().flatten().flatten().map(|e| e.path()).filter(|p| p.is_dir()) {
            out.extend(chromium_profile(name, &p));
            // Newer Opera keeps profiles one level deeper.
            if name == "Opera" {
                out.extend(chromium_profile(name, &p.join("Default")));
            }
        }
    }
    for p in std::fs::read_dir(format!(r"{roaming}\Mozilla\Firefox\Profiles")).into_iter().flatten().flatten() {
        if let Ok(j) = std::fs::read_to_string(p.path().join("extensions.json")) {
            let name = p.file_name().to_string_lossy().into_owned();
            out.extend(firefox_extensions(name.split_once('.').map(|x| x.1).unwrap_or(&name), &j));
        }
    }
    out
}

// ---------------------------------------------------------------- processor temperature

#[derive(Serialize, Clone, Debug, PartialEq)]
pub struct CpuTemp {
    pub celsius: f32,
    /// Which program measured it.
    pub source: &'static str,
}

/// MSI Afterburner shares its readings in memory: a header, then entries
/// with fixed-size names followed by the value.
pub fn parse_afterburner(m: &[u8]) -> Option<f32> {
    let u = |o: usize| m.get(o..o + 4).map(|b| u32::from_le_bytes([b[0], b[1], b[2], b[3]]));
    if u(0)? != 0x4D41_484D {
        return None; // "MAHM"
    }
    let (head, n, size) = (u(8)? as usize, u(12)? as usize, u(16)? as usize);
    if size < 1324 || n > 512 {
        return None;
    }
    (0..n).find_map(|i| {
        let e = m.get(head + i * size..head + (i + 1) * size)?;
        let end = e[..260].iter().position(|&b| b == 0).unwrap_or(260);
        let name = String::from_utf8_lossy(&e[..end]);
        let v = f32::from_le_bytes([e[1300], e[1301], e[1302], e[1303]]);
        (name == "CPU temperature" && (1.0..130.0).contains(&v)).then_some(v)
    })
}

/// Core Temp: loads[256], TjMax[128], core count, cpu count, temps[256]…
pub fn parse_coretemp(m: &[u8]) -> Option<f32> {
    let u = |o: usize| m.get(o..o + 4).map(|b| u32::from_le_bytes([b[0], b[1], b[2], b[3]]));
    let f = |o: usize| u(o).map(f32::from_bits);
    let (cores, cpus) = (u(1536)? as usize, u(1540)? as usize);
    let n = cores.checked_mul(cpus.max(1))?;
    if n == 0 || n > 256 {
        return None;
    }
    let after = 1544 + 1024 + 16 + 100;
    let (fahrenheit, delta) = (*m.get(after)? != 0, *m.get(after + 1)? != 0);
    let tj = u(1024)? as f32;
    (0..n)
        .filter_map(|i| f(1544 + i * 4))
        .map(|t| if delta { tj - t } else { t })
        .map(|t| if fahrenheit { (t - 32.0) / 1.8 } else { t })
        .filter(|t| (1.0..130.0).contains(t))
        .reduce(f32::max)
}

#[cfg(windows)]
mod platform {
    use super::*;
    use std::os::windows::process::CommandExt;
    use std::process::Command;
    use windows::core::PCWSTR;

    const NO_WINDOW: u32 = 0x0800_0000;

    fn system32(exe: &str) -> std::path::PathBuf {
        let root = std::env::var("SystemRoot").unwrap_or_else(|_| r"C:\Windows".into());
        Path::new(&root).join("System32").join(exe)
    }

    fn run(exe: &str, args: &[&str]) -> Result<(i32, String), String> {
        let o = Command::new(system32(exe)).args(args).creation_flags(NO_WINDOW).output().map_err(|e| format!("{exe}: {e}"))?;
        Ok((o.status.code().unwrap_or(-1), crate::autostart::decode(&o.stdout)))
    }

    fn cbs_len() -> u64 {
        std::fs::metadata(cbs()).map(|m| m.len()).unwrap_or(0)
    }
    fn cbs() -> std::path::PathBuf {
        Path::new(&std::env::var("SystemRoot").unwrap_or_else(|_| r"C:\Windows".into())).join(r"Logs\CBS\CBS.log")
    }

    pub fn repair(what: &str) -> Result<String, String> {
        match what {
            "sfc" => {
                use std::io::{Read, Seek, SeekFrom};
                let from = cbs_len();
                let (code, _) = run("sfc.exe", &["/scannow"])?;
                let mut part = Vec::new();
                if let Ok(mut f) = std::fs::File::open(cbs()) {
                    // The log starts over when it gets too long.
                    let at = if cbs_len() >= from { from } else { 0 };
                    let _ = f.seek(SeekFrom::Start(at)).and_then(|_| f.read_to_end(&mut part));
                }
                let (fixed, failed) = read_cbs(&String::from_utf8_lossy(&part));
                sfc_result(code, fixed, failed)
            }
            "dism" => match run("Dism.exe", &["/Online", "/Cleanup-Image", "/RestoreHealth"])? {
                (0, _) => Ok("Obraz Windowsu je v poriadku. Teraz sa oplatí spustiť aj SFC.".into()),
                (3010, _) => Ok("Hotovo, reštartuj PC.".into()),
                (c, _) => Err(format!("DISM skončil s chybou 0x{:08X}. Skontroluj internet, opravné súbory sťahuje z Windows Update.", c as u32)),
            },
            "components" => match run("Dism.exe", &["/Online", "/Cleanup-Image", "/StartComponentCleanup"])? {
                (0 | 3010, _) => Ok("Staré verzie súčastí Windowsu sú preč.".into()),
                (c, _) => Err(format!("DISM skončil s chybou 0x{:08X}.", c as u32)),
            },
            "dns" => match run("ipconfig.exe", &["/flushdns"])? {
                (0, _) => Ok("Windows si adresy stránok zistí nanovo.".into()),
                (c, _) => Err(format!("Nepodarilo sa (chyba {c}).")),
            },
            "network" => {
                let (a, _) = run("netsh.exe", &["winsock", "reset"])?;
                // `int ip reset` returns 1 for a value it may not touch; that's normal.
                let _ = run("netsh.exe", &["int", "ip", "reset"])?;
                let _ = run("ipconfig.exe", &["/flushdns"]);
                if a == 0 { Ok("Sieť je obnovená, reštartuj PC.".into()) } else { Err(format!("Nepodarilo sa (chyba {a}).")) }
            }
            _ => Err("Neznáma oprava.".into()),
        }
    }

    /// TRIM on every drive that supports it.
    pub fn trim() -> Result<(), String> {
        // Non-zero just means one of the drives (a hard disk) can't do it.
        run("defrag.exe", &["/C", "/L"]).map(|_| ())
    }

    /// Windows' own Disk Cleanup knows how to take ownership of the old
    /// system; we only tick the right boxes for it.
    pub fn remove_windows_old() -> Result<u64, String> {
        use winreg::enums::{HKEY_LOCAL_MACHINE, KEY_WRITE};
        let drive = std::env::var("SystemDrive").unwrap_or_else(|_| "C:".into());
        let dirs = ["Windows.old", "$Windows.~BT", "$Windows.~WS"].map(|d| std::path::PathBuf::from(format!(r"{drive}\{d}")));
        let size = || dirs.iter().filter(|d| d.is_dir()).map(|d| crate::storage::folder_size(d)).sum::<u64>();
        let before = size();
        if before == 0 {
            return Err("Žiadna stará verzia Windowsu tu nie je.".into());
        }
        let root = winreg::RegKey::predef(HKEY_LOCAL_MACHINE);
        for h in ["Previous Installations", "Temporary Setup Files"] {
            if let Ok(k) = root.open_subkey_with_flags(format!(r"SOFTWARE\Microsoft\Windows\CurrentVersion\Explorer\VolumeCaches\{h}"), KEY_WRITE) {
                let _ = k.set_value("StateFlags0712", &2u32);
            }
        }
        run("cleanmgr.exe", &["/sagerun:712"])?;
        let after = size();
        if after * 10 > before * 9 {
            return Err("Čistenie disku ju neodstránilo. Skús Nastavenia → Systém → Úložisko → Dočasné súbory.".into());
        }
        Ok(before - after)
    }

    fn ps(script: &str) -> String {
        Command::new("powershell")
            .args(["-NoProfile", "-NonInteractive", "-Command", &format!("[Console]::OutputEncoding=[Text.Encoding]::UTF8; {script}")])
            .creation_flags(NO_WINDOW)
            .output()
            .map(|o| String::from_utf8_lossy(&o.stdout).into_owned())
            .unwrap_or_default()
    }

    pub fn security() -> Security {
        parse_security(&ps(SECURITY_PS)).unwrap_or_default()
    }

    pub fn batteries() -> Vec<Battery> {
        let f = std::env::temp_dir().join(format!("whatsinside-battery-{}.xml", std::process::id()));
        let _ = run("powercfg.exe", &["/batteryreport", "/xml", "/output", &f.to_string_lossy()]);
        let xml = std::fs::read(&f).map(|b| crate::autostart::decode(&b)).unwrap_or_default();
        let _ = std::fs::remove_file(&f);
        parse_battery(&xml)
    }

    /// Copy of a named block of memory another program shares.
    fn shared(name: &str, len: usize) -> Option<Vec<u8>> {
        use windows::Win32::Foundation::CloseHandle;
        use windows::Win32::System::Memory::{MapViewOfFile, OpenFileMappingW, UnmapViewOfFile, VirtualQuery, FILE_MAP_READ, MEMORY_BASIC_INFORMATION};
        let w: Vec<u16> = name.encode_utf16().chain([0]).collect();
        unsafe {
            let h = OpenFileMappingW(FILE_MAP_READ.0, false, PCWSTR(w.as_ptr())).ok()?;
            let v = MapViewOfFile(h, FILE_MAP_READ, 0, 0, 0);
            let mut out = None;
            if !v.Value.is_null() {
                // Never read past what is really mapped.
                let mut mi = MEMORY_BASIC_INFORMATION::default();
                VirtualQuery(Some(v.Value), &mut mi, std::mem::size_of::<MEMORY_BASIC_INFORMATION>());
                let n = len.min(mi.RegionSize);
                out = Some(std::slice::from_raw_parts(v.Value as *const u8, n).to_vec());
                let _ = UnmapViewOfFile(v);
            }
            let _ = CloseHandle(h);
            out
        }
    }

    pub fn cpu_temp() -> Option<CpuTemp> {
        shared("MAHMSharedMemory", 1 << 20)
            .and_then(|m| parse_afterburner(&m))
            .map(|celsius| CpuTemp { celsius, source: "MSI Afterburner" })
            .or_else(|| shared("CoreTempMappingObject", 1 << 14).and_then(|m| parse_coretemp(&m)).map(|celsius| CpuTemp { celsius, source: "Core Temp" }))
    }
}

#[cfg(not(windows))]
mod platform {
    use super::*;
    pub fn repair(_: &str) -> Result<String, String> {
        Err("Len na Windows.".into())
    }
    pub fn trim() -> Result<(), String> {
        Err("Len na Windows.".into())
    }
    pub fn remove_windows_old() -> Result<u64, String> {
        Err("Len na Windows.".into())
    }
    pub fn security() -> Security {
        Security::default()
    }
    pub fn batteries() -> Vec<Battery> {
        Vec::new()
    }
    pub fn cpu_temp() -> Option<CpuTemp> {
        None
    }
}

#[cfg_attr(not(windows), allow(unused_imports))]
pub use platform::{batteries, cpu_temp, remove_windows_old, repair, security, trim};

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn repair_results_in_plain_words() {
        assert!(sfc_result(0, false, false).unwrap().contains("v poriadku"));
        assert!(sfc_result(0, true, false).unwrap().contains("opravil"));
        assert!(sfc_result(0, true, true).is_err());
        assert_eq!(read_cbs("2026 CSI 1 [SR] Verify complete\n"), (false, false));
        assert_eq!(read_cbs("x [SR] Repairing corrupted file \\??\\C:\\a\ny [SR] Cannot repair member file b\n"), (true, true));
    }

    #[test]
    fn reads_security_and_battery() {
        let s = parse_security(r#"{"antivirus":"Windows Defender","realtime":true,"definitions_age":1,"firewall":false,"bitlocker":2,"smartscreen":true}"#).unwrap();
        assert_eq!(s.antivirus, ["Windows Defender"]);
        assert_eq!((s.firewall, s.bitlocker, s.uac), (Some(false), Some(2), None));
        assert!(parse_security(r#"{"antivirus":null}"#).unwrap().antivirus.is_empty());
        let b = parse_battery("<Batteries><Battery><Id>DELL X</Id><DesignCapacity>60000</DesignCapacity><FullChargeCapacity>45000</FullChargeCapacity><CycleCount>312</CycleCount></Battery></Batteries>");
        assert_eq!(b, [Battery { name: "DELL X".into(), design: 60000, full: 45000, cycles: 312 }]);
        assert!(parse_battery("<BatteryReport></BatteryReport>").is_empty());
    }

    #[test]
    fn judges_extensions() {
        let m = json!({"name":"__MSG_appName__","version":"1.2","permissions":["cookies","storage"],"host_permissions":["*://*/*"]});
        let e = chromium_extension("Chrome", "Default", "abc", &m, Some(&json!({"location":1,"from_webstore":false})), |k| (k == "appName").then(|| "Kupóny".into())).unwrap();
        assert_eq!((e.name.as_str(), e.all_sites, e.sideloaded, e.forced, e.enabled), ("Kupóny", true, true, false, true));
        assert_eq!(e.powers, ["číta prihlásenia"]);
        // The browser's own components and themes stay out; policy installs are marked.
        assert!(chromium_extension("Chrome", "D", "x", &m, Some(&json!({"location":5})), |_| None).is_none());
        assert!(chromium_extension("Chrome", "D", "x", &json!({"name":"T","theme":{}}), None, |_| None).is_none());
        let f = chromium_extension("Edge", "D", "x", &json!({"name":"P"}), Some(&json!({"location":7,"disable_reasons":[1]})), |_| None).unwrap();
        assert!(f.forced && !f.enabled && !f.all_sites);
        let ff = firefox_extensions("default", r#"{"addons":[{"id":"u@x","type":"extension","location":"app-profile","active":true,"version":"3","defaultLocale":{"name":"uBlock"},"sourceURI":"https://addons.mozilla.org/x.xpi","userPermissions":{"permissions":["webRequest"],"origins":["<all_urls>"]}},{"id":"t","type":"theme"},{"id":"b","type":"extension","location":"app-builtin"}]}"#);
        assert_eq!(ff.len(), 1);
        assert!(ff[0].all_sites && !ff[0].sideloaded && ff[0].name == "uBlock");
    }

    #[test]
    fn reads_shared_temperatures() {
        let mut m = vec![0u8; 32 + 2 * 1324];
        m[..4].copy_from_slice(&0x4D41_484Du32.to_le_bytes());
        m[8..12].copy_from_slice(&32u32.to_le_bytes());
        m[12..16].copy_from_slice(&2u32.to_le_bytes());
        m[16..20].copy_from_slice(&1324u32.to_le_bytes());
        m[32..32 + 15].copy_from_slice(b"GPU temperature");
        let e = 32 + 1324;
        m[e..e + 15].copy_from_slice(b"CPU temperature");
        m[e + 1300..e + 1304].copy_from_slice(&61.5f32.to_le_bytes());
        assert_eq!(parse_afterburner(&m), Some(61.5));
        assert_eq!(parse_afterburner(&m[..100]), None);
        assert_eq!(parse_afterburner(&[0; 64]), None);
        let mut c = vec![0u8; 2800];
        c[1024..1028].copy_from_slice(&100u32.to_le_bytes());
        c[1536..1540].copy_from_slice(&2u32.to_le_bytes());
        c[1540..1544].copy_from_slice(&1u32.to_le_bytes());
        c[1544..1548].copy_from_slice(&55f32.to_le_bytes());
        c[1548..1552].copy_from_slice(&63f32.to_le_bytes());
        assert_eq!(parse_coretemp(&c), Some(63.0));
        c[1544 + 1024 + 16 + 100 + 1] = 1; // distance to TjMax
        assert_eq!(parse_coretemp(&c), Some(45.0));
    }
}
