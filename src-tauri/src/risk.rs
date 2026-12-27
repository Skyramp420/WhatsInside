//! Which running programs deserve a second look, and why.
//!
//! This is a set of plain observations (no signature, runs from Temp,
//! borrows the name of a Windows process…), not an antivirus: every point
//! comes with its reason, and the UI hands suspicious files to Defender.

use crate::catalog;
use serde::Serialize;
use std::collections::HashMap;
use std::sync::Mutex;

#[derive(Serialize, Clone, Debug, PartialEq, Eq)]
#[serde(tag = "s", rename_all = "snake_case")]
pub enum Signature {
    /// Signed and untouched.
    Valid { by: String },
    /// No signature at all. Normal for small and home-made programs.
    None,
    /// The file was changed after signing.
    Tampered,
    /// Signed, but Windows doesn't trust who signed it (or it expired).
    Untrusted { by: String },
    /// Couldn't check (no access to the file).
    Unknown,
}

#[derive(Serialize, Clone, Debug, PartialEq, Eq)]
pub struct Reason {
    pub points: u32,
    pub text: String,
}

/// Facts about one program file.
#[derive(Clone, Debug)]
pub struct Facts<'a> {
    pub exe: &'a str,
    pub path: &'a str,
    pub signature: Signature,
    /// In the catalog of programs we know.
    pub known: bool,
    /// Starts with Windows from a place Task Manager doesn't show.
    pub hidden_start: bool,
    /// Talks to the internet right now.
    pub online: bool,
    /// Days since the file appeared; None = unknown.
    pub age_days: Option<u32>,
}

/// "kjx8fqz2.exe": a name nobody would give a program.
pub fn random_name(exe: &str) -> bool {
    let s = exe.to_lowercase();
    let s = s.strip_suffix(".exe").unwrap_or(&s);
    if s.len() < 7 || !s.chars().all(|c| c.is_ascii_alphanumeric()) {
        return false;
    }
    let letters: Vec<char> = s.chars().filter(|c| c.is_ascii_alphabetic()).collect();
    let vowels = letters.iter().filter(|c| "aeiouy".contains(**c)).count();
    let switches = s.as_bytes().windows(2).filter(|w| w[0].is_ascii_digit() != w[1].is_ascii_digit()).count();
    let mut run = 0;
    let mut longest = 0;
    for c in s.chars() {
        run = if c.is_ascii_alphabetic() && !"aeiouy".contains(c) { run + 1 } else { 0 };
        longest = longest.max(run);
    }
    switches >= 3 || (letters.len() >= 7 && vowels * 6 < letters.len()) || longest >= 7
}

pub fn judge(f: &Facts) -> Vec<Reason> {
    let mut r = Vec::new();
    let mut add = |points: u32, text: &str| r.push(Reason { points, text: text.to_string() });
    let p = f.path.to_lowercase();
    let signed = matches!(f.signature, Signature::Valid { .. });
    if catalog::is_impostor(f.exe, Some(f.path)) {
        add(80, "Má názov súčasti Windowsu, ale beží z iného priečinka.");
    }
    match &f.signature {
        Signature::Tampered => add(75, "Súbor bol po podpísaní zmenený."),
        Signature::Untrusted { by } => add(20, &if by.is_empty() { "Podpisu Windows nedôveruje alebo už neplatí.".to_string() } else { format!("Podpisu od {by} Windows nedôveruje alebo už neplatí.") }),
        Signature::None => add(15, "Nemá digitálny podpis, nevidno, kto ho vydal."),
        _ => {}
    }
    let lower = f.exe.to_lowercase();
    let stem = lower.strip_suffix(".exe").unwrap_or(&lower);
    if [".pdf", ".doc", ".docx", ".jpg", ".png", ".mp4", ".txt", ".zip", ".xls", ".xlsx"].iter().any(|e| stem.ends_with(e)) {
        add(60, "Tvári sa ako dokument, ale je to program.");
    }
    if !signed {
        let temp = p.contains(r"\appdata\local\temp\") || catalog::is_writable_windows_path(&p);
        if temp {
            add(30, "Beží z dočasného priečinka.");
        } else if p.contains(r"\downloads\") || p.contains(r"\stiahnuté\") {
            add(10, "Beží priamo zo Stiahnutých súborov.");
        } else if p.contains(r"\users\public\") || p.contains(r":\programdata\") && p.matches('\\').count() <= 2 || p.contains(r":\perflogs\") || p.contains(r":\$recycle.bin\") {
            add(35, "Beží z miesta, kde programy bežne nebývajú.");
        } else if p.contains(r"\appdata\") && !p.contains(r"\appdata\local\programs\") {
            add(5, "Beží z priečinka na dáta používateľa.");
        }
        if random_name(f.exe) {
            add(15, "Má náhodne vyzerajúci názov.");
        }
        if f.hidden_start && !f.known {
            add(15, "Spúšťa sa s Windowsom z miesta, ktoré Správca úloh neukáže.");
        }
        if f.online && !f.known {
            add(10, "Komunikuje na internete.");
        }
        if f.age_days.is_some_and(|d| d <= 3) && !f.known {
            add(5, "Je v PC len pár dní.");
        }
    }
    r
}

/// "high" = check it now, "mid" = worth a look, "" = nothing special.
pub fn level(reasons: &[Reason]) -> &'static str {
    match reasons.iter().map(|r| r.points).sum::<u32>() {
        // An unsigned installer that unpacks to Temp and downloads the rest gets
        // 60; that's common, so it takes more than that to raise the alarm.
        70.. => "high",
        35..=69 => "mid",
        _ => "",
    }
}

// ---------------------------------------------------------------- network

#[derive(Serialize, Clone, Debug, PartialEq, Eq, Hash)]
pub struct Conn {
    pub pid: u32,
    pub ip: String,
    pub port: u16,
}

/// Addresses that stay at home.
pub fn is_local_ip(ip: &std::net::IpAddr) -> bool {
    match ip {
        std::net::IpAddr::V4(v) => v.is_loopback() || v.is_private() || v.is_link_local() || v.is_unspecified() || v.is_multicast() || v.is_broadcast(),
        std::net::IpAddr::V6(v) => v.to_ipv4_mapped().is_some_and(|m| is_local_ip(&m.into())) || v.is_loopback() || v.is_unspecified() || v.is_multicast() || (v.segments()[0] & 0xfe00) == 0xfc00 || (v.segments()[0] & 0xffc0) == 0xfe80,
    }
}

// ---------------------------------------------------------------- report

#[derive(Serialize, Clone, Debug)]
pub struct Checked {
    pub path: String,
    pub exe: String,
    pub pids: Vec<u32>,
    pub signature: Signature,
    pub reasons: Vec<Reason>,
    pub level: &'static str,
    /// Remote addresses it is connected to.
    pub conns: Vec<Conn>,
    pub app: Option<&'static str>,
}

/// Signatures don't change while the file doesn't; checking takes a moment.
type Cache = HashMap<String, (u64, i64, Signature)>;
static CACHE: Mutex<Option<Cache>> = Mutex::new(None);

fn signature_of(path: &str) -> Signature {
    let Ok(m) = std::fs::metadata(path) else { return Signature::Unknown };
    let t = m.modified().ok().and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok()).map(|d| d.as_secs() as i64).unwrap_or(0);
    let key = path.to_lowercase();
    if let Some((s, mt, sig)) = CACHE.lock().unwrap().get_or_insert_with(HashMap::new).get(&key) {
        if *s == m.len() && *mt == t {
            return sig.clone();
        }
    }
    let sig = platform::verify(path);
    CACHE.lock().unwrap().get_or_insert_with(HashMap::new).insert(key, (m.len(), t, sig.clone()));
    sig
}

#[cfg(all(test, windows))]
pub fn signature_for_test(path: &str) -> Signature {
    platform::verify(path)
}

/// Checks running programs outside Windows' own folders. `only` limits it
/// to some paths (what's new since last time).
pub fn check(auto: &[crate::autostart::Item], only: Option<&dyn Fn(&str) -> bool>) -> Vec<Checked> {
    use rayon::prelude::*;
    let mut by: HashMap<String, (String, String, Vec<u32>)> = HashMap::new();
    for (pid, exe, path) in crate::procs::paths() {
        let Some(path) = path else { continue };
        if catalog::is_windows_process(&exe, Some(&path)) || pid == std::process::id() || only.is_some_and(|f| !f(&path)) {
            continue;
        }
        by.entry(path.to_lowercase()).or_insert_with(|| (exe, path, Vec::new())).2.push(pid);
    }
    let conns = platform::connections();
    let hidden: std::collections::HashSet<&str> = auto.iter().filter(|i| i.enabled && i.hidden).filter_map(|i| i.exe.as_deref()).collect();
    let mut out: Vec<Checked> = by
        .into_par_iter()
        .map(|(_, (exe, path, pids))| {
            let app = catalog::find(&[&exe, &path]).map(|a| a.name);
            let mine: Vec<Conn> = conns.iter().filter(|c| pids.contains(&c.pid)).cloned().collect();
            let age_days = std::fs::metadata(&path).ok().and_then(|m| m.created().ok()).and_then(|t| t.elapsed().ok()).map(|d| (d.as_secs() / 86_400) as u32);
            let signature = signature_of(&path);
            let f = Facts { exe: &exe, path: &path, signature: signature.clone(), known: app.is_some(), hidden_start: hidden.contains(exe.to_lowercase().as_str()), online: !mine.is_empty(), age_days };
            let reasons = judge(&f);
            Checked { level: level(&reasons), reasons, signature, conns: mine, app, pids, exe, path }
        })
        .collect();
    let sum = |c: &Checked| c.reasons.iter().map(|r| r.points).sum::<u32>();
    out.sort_by(|a, b| sum(b).cmp(&sum(a)).then(a.exe.to_lowercase().cmp(&b.exe.to_lowercase())));
    out
}

pub fn file_hash(path: &str) -> Result<String, String> {
    use sha2::{Digest, Sha256};
    let mut f = std::fs::File::open(path).map_err(|e| e.to_string())?;
    let mut h = Sha256::new();
    std::io::copy(&mut f, &mut h).map_err(|e| e.to_string())?;
    Ok(h.finalize().iter().map(|b| format!("{b:02x}")).collect())
}

/// What MpCmdRun's exit code means for a single file scan.
pub fn scan_result(code: i32) -> Result<(bool, &'static str), String> {
    match code {
        0 => Ok((true, "Defender v ňom nič nenašiel.")),
        2 => Ok((false, "Defender v ňom našiel hrozbu. Otvor Zabezpečenie Windows a nechaj ju odstrániť.")),
        c => Err(format!("Defender ho nepreskenoval (kód {c}). Možno používaš iný antivírus.")),
    }
}

#[cfg(windows)]
mod platform {
    use super::*;
    use std::net::{IpAddr, Ipv4Addr, Ipv6Addr};
    use windows::core::{GUID, PCWSTR};
    use windows::Win32::Foundation::{HANDLE, HWND};
    use windows::Win32::NetworkManagement::IpHelper::{GetExtendedTcpTable, MIB_TCP6TABLE_OWNER_PID, MIB_TCPTABLE_OWNER_PID, TCP_TABLE_OWNER_PID_CONNECTIONS};
    use windows::Win32::Security::Cryptography::{CertGetNameStringW, CERT_NAME_SIMPLE_DISPLAY_TYPE};
    use windows::Win32::Security::WinTrust::*;

    const NO_WINDOW: u32 = 0x0800_0000;

    fn signer(state: HANDLE) -> String {
        unsafe {
            let data = WTHelperProvDataFromStateData(state);
            if data.is_null() {
                return String::new();
            }
            let s = WTHelperGetProvSignerFromChain(data, 0, false, 0);
            if s.is_null() || (*s).csCertChain == 0 || (*s).pasCertChain.is_null() {
                return String::new();
            }
            let cert = (*(*s).pasCertChain).pCert;
            let mut buf = [0u16; 256];
            let n = CertGetNameStringW(cert, CERT_NAME_SIMPLE_DISPLAY_TYPE, 0, None, Some(&mut buf)) as usize;
            String::from_utf16_lossy(&buf[..n.saturating_sub(1).min(255)])
        }
    }

    /// Checks the signature inside the file. No network: revocation lists
    /// are not downloaded.
    pub fn verify(path: &str) -> Signature {
        let w: Vec<u16> = path.encode_utf16().chain([0]).collect();
        let mut file = WINTRUST_FILE_INFO { cbStruct: std::mem::size_of::<WINTRUST_FILE_INFO>() as u32, pcwszFilePath: PCWSTR(w.as_ptr()), ..Default::default() };
        let mut data = WINTRUST_DATA {
            cbStruct: std::mem::size_of::<WINTRUST_DATA>() as u32,
            dwUIChoice: WTD_UI_NONE,
            fdwRevocationChecks: WTD_REVOKE_NONE,
            dwUnionChoice: WTD_CHOICE_FILE,
            Anonymous: WINTRUST_DATA_0 { pFile: &mut file },
            dwStateAction: WTD_STATEACTION_VERIFY,
            dwProvFlags: WTD_CACHE_ONLY_URL_RETRIEVAL,
            ..Default::default()
        };
        let mut action: GUID = WINTRUST_ACTION_GENERIC_VERIFY_V2;
        unsafe {
            let r = WinVerifyTrust(HWND::default(), &mut action, &mut data as *mut _ as *mut _);
            let by = signer(data.hWVTStateData);
            data.dwStateAction = WTD_STATEACTION_CLOSE;
            WinVerifyTrust(HWND::default(), &mut action, &mut data as *mut _ as *mut _);
            match r as u32 {
                0 => Signature::Valid { by },
                // TRUST_E_NOSIGNATURE, SUBJECT_FORM_UNKNOWN, PROVIDER_UNKNOWN
                0x800B_0100 | 0x800B_0003 | 0x800B_0001 => Signature::None,
                0x8009_6010 => Signature::Tampered, // TRUST_E_BAD_DIGEST
                0x8007_0005 | 0x8007_0020 | 0x8007_0002 | 0x8009_2003 => Signature::Unknown,
                _ => Signature::Untrusted { by },
            }
        }
    }

    fn table(family: u32) -> Option<Vec<u8>> {
        unsafe {
            let mut n = 0u32;
            GetExtendedTcpTable(None, &mut n, false, family, TCP_TABLE_OWNER_PID_CONNECTIONS, 0);
            for _ in 0..3 {
                // u64s keep the buffer aligned for the structs inside.
                let mut b = vec![0u64; (n as usize + 4096) / 8 + 1];
                n = (b.len() * 8) as u32;
                if GetExtendedTcpTable(Some(b.as_mut_ptr() as *mut _), &mut n, false, family, TCP_TABLE_OWNER_PID_CONNECTIONS, 0) == 0 {
                    return Some(b.iter().flat_map(|x| x.to_ne_bytes()).collect());
                }
            }
            None
        }
    }

    pub fn connections() -> Vec<Conn> {
        const V4: u32 = 2;
        const V6: u32 = 23;
        const ESTABLISHED: u32 = 5;
        let mut out = std::collections::HashSet::new();
        let port = |p: u32| u16::from_be(p as u16);
        unsafe {
            if let Some(b) = table(V4) {
                let t = b.as_ptr() as *const MIB_TCPTABLE_OWNER_PID;
                let n = std::ptr::read_unaligned(std::ptr::addr_of!((*t).dwNumEntries)) as usize;
                let first = std::ptr::addr_of!((*t).table) as *const windows::Win32::NetworkManagement::IpHelper::MIB_TCPROW_OWNER_PID;
                for i in 0..n {
                    let r = std::ptr::read_unaligned(first.add(i));
                    let ip = IpAddr::V4(Ipv4Addr::from(r.dwRemoteAddr.to_ne_bytes()));
                    if r.dwState == ESTABLISHED && !is_local_ip(&ip) {
                        out.insert(Conn { pid: r.dwOwningPid, ip: ip.to_string(), port: port(r.dwRemotePort) });
                    }
                }
            }
            if let Some(b) = table(V6) {
                let t = b.as_ptr() as *const MIB_TCP6TABLE_OWNER_PID;
                let n = std::ptr::read_unaligned(std::ptr::addr_of!((*t).dwNumEntries)) as usize;
                let first = std::ptr::addr_of!((*t).table) as *const windows::Win32::NetworkManagement::IpHelper::MIB_TCP6ROW_OWNER_PID;
                for i in 0..n {
                    let r = std::ptr::read_unaligned(first.add(i));
                    let ip = IpAddr::V6(Ipv6Addr::from(r.ucRemoteAddr));
                    if r.dwState == ESTABLISHED && !is_local_ip(&ip) {
                        out.insert(Conn { pid: r.dwOwningPid, ip: ip.to_string(), port: port(r.dwRemotePort) });
                    }
                }
            }
        }
        let mut v: Vec<Conn> = out.into_iter().collect();
        v.sort_by(|a, b| (a.pid, &a.ip, a.port).cmp(&(b.pid, &b.ip, b.port)));
        v
    }

    /// Name behind an address (reverse DNS), when there is one.
    pub fn host_of(ip: &str) -> Option<String> {
        use windows::Win32::Networking::WinSock::{GetNameInfoW, WSACleanup, WSAStartup, AF_INET, AF_INET6, IN6_ADDR, IN6_ADDR_0, IN_ADDR, IN_ADDR_0, NI_NAMEREQD, SOCKADDR, SOCKADDR_IN, SOCKADDR_IN6, WSADATA};
        let ip: IpAddr = ip.parse().ok()?;
        let mut host = [0u16; 256];
        unsafe {
            let mut w = WSADATA::default();
            if WSAStartup(0x202, &mut w) != 0 {
                return None;
            }
            let r = match ip {
                IpAddr::V4(v) => {
                    let a = SOCKADDR_IN { sin_family: AF_INET, sin_addr: IN_ADDR { S_un: IN_ADDR_0 { S_addr: u32::from_ne_bytes(v.octets()) } }, ..Default::default() };
                    GetNameInfoW(&a as *const _ as *const SOCKADDR, windows::Win32::Networking::WinSock::socklen_t(std::mem::size_of::<SOCKADDR_IN>() as i32), Some(&mut host), None, NI_NAMEREQD as i32)
                }
                IpAddr::V6(v) => {
                    let a = SOCKADDR_IN6 { sin6_family: AF_INET6, sin6_addr: IN6_ADDR { u: IN6_ADDR_0 { Byte: v.octets() } }, ..Default::default() };
                    GetNameInfoW(&a as *const _ as *const SOCKADDR, windows::Win32::Networking::WinSock::socklen_t(std::mem::size_of::<SOCKADDR_IN6>() as i32), Some(&mut host), None, NI_NAMEREQD as i32)
                }
            };
            WSACleanup();
            if r != 0 {
                return None;
            }
        }
        let end = host.iter().position(|&c| c == 0).unwrap_or(256);
        Some(String::from_utf16_lossy(&host[..end])).filter(|h| !h.is_empty())
    }

    /// Scans one file with Microsoft Defender.
    pub fn defender_scan(path: &str) -> Result<(bool, String), String> {
        use std::os::windows::process::CommandExt;
        if !std::path::Path::new(path).is_file() || path.contains('"') {
            return Err("Súbor už neexistuje.".into());
        }
        let pd = std::env::var("ProgramData").unwrap_or_else(|_| r"C:\ProgramData".into());
        // The newest platform folder, else the copy that came with Windows.
        let exe = std::fs::read_dir(format!(r"{pd}\Microsoft\Windows Defender\Platform"))
            .into_iter()
            .flatten()
            .flatten()
            .map(|e| e.path().join("MpCmdRun.exe"))
            .filter(|p| p.is_file())
            .max()
            .unwrap_or_else(|| std::path::PathBuf::from(r"C:\Program Files\Windows Defender\MpCmdRun.exe"));
        let o = std::process::Command::new(exe)
            .args(["-Scan", "-ScanType", "3", "-File", path, "-DisableRemediation"])
            .creation_flags(NO_WINDOW)
            .output()
            .map_err(|_| "Defender v tomto PC nie je dostupný.".to_string())?;
        scan_result(o.status.code().unwrap_or(-1)).map(|(ok, t)| (ok, t.to_string()))
    }

}

#[cfg(not(windows))]
mod platform {
    use super::*;
    pub fn verify(_: &str) -> Signature {
        Signature::Unknown
    }
    pub fn connections() -> Vec<Conn> {
        Vec::new()
    }
    pub fn host_of(_: &str) -> Option<String> {
        None
    }
    pub fn defender_scan(_: &str) -> Result<(bool, String), String> {
        Err("Len na Windows.".into())
    }
}

pub use platform::{defender_scan, host_of};

#[cfg(test)]
mod tests {
    use super::*;

    fn f<'a>(exe: &'a str, path: &'a str, signature: Signature) -> Facts<'a> {
        Facts { exe, path, signature, known: false, hidden_start: false, online: false, age_days: Some(100) }
    }

    #[test]
    fn dangerous_things_stand_out() {
        let l = |x: &Facts| level(&judge(x));
        assert_eq!(l(&f("svchost.exe", r"C:\Users\a\svchost.exe", Signature::None)), "high");
        assert_eq!(l(&f("faktura.pdf.exe", r"C:\Users\a\Downloads\faktura.pdf.exe", Signature::None)), "high");
        assert_eq!(l(&f("x.exe", r"C:\Program Files\X\x.exe", Signature::Tampered)), "high");
        let drop = Facts { hidden_start: true, online: true, age_days: Some(1), ..f("kx8f2qz9.exe", r"C:\Users\a\AppData\Local\Temp\kx8f2qz9.exe", Signature::None) };
        assert_eq!(l(&drop), "high");
        assert_eq!(l(&f("tool.exe", r"C:\Users\a\AppData\Local\Temp\tool.exe", Signature::None)), "mid");
        let installer = Facts { online: true, age_days: Some(0), ..f("setup.exe", r"C:\Users\a\AppData\Local\Temp\is-1\setup.exe", Signature::None) };
        assert_eq!(l(&installer), "mid");
    }

    #[test]
    fn ordinary_unsigned_programs_are_left_alone() {
        let l = |x: &Facts| level(&judge(x));
        // Home-made apps: unsigned, in AppData, starting with Windows, online.
        let own = Facts { online: true, ..f("LookAtThis.exe", r"C:\Users\a\AppData\Local\LookAtThis\LookAtThis.exe", Signature::None) };
        assert_eq!(l(&own), "");
        assert_eq!(l(&f("tool.exe", r"D:\Tools\tool.exe", Signature::None)), "");
        let signed = Facts { hidden_start: true, online: true, age_days: Some(0), ..f("updater.exe", r"C:\Users\a\AppData\Local\Temp\x\updater.exe", Signature::Valid { by: "Google LLC".into() }) };
        assert!(judge(&signed).is_empty());
        for n in ["Cyberpunk2077.exe", "lghub_agent.exe", "WINWORD.EXE", "msedgewebview2.exe", "obs64.exe", "steamwebhelper.exe", "Spotify.exe", "rundll32.exe", "nvcontainer.exe", "PhoneExperienceHost.exe"] {
            assert!(!random_name(n), "{n}");
        }
        for n in ["kx8f2qz9.exe", "qwrtzxcvb.exe", "a1b2c3d4.exe"] {
            assert!(random_name(n), "{n}");
        }
    }

    #[test]
    fn local_addresses() {
        for ip in ["127.0.0.1", "192.168.1.10", "10.1.1.1", "::1", "fe80::1", "fd00::5", "::ffff:192.168.0.1"] {
            assert!(is_local_ip(&ip.parse().unwrap()), "{ip}");
        }
        for ip in ["8.8.8.8", "2a00:1450:4014::1", "::ffff:1.1.1.1"] {
            assert!(!is_local_ip(&ip.parse().unwrap()), "{ip}");
        }
    }

    #[test]
    fn scan_codes_and_hash() {
        assert!(scan_result(0).unwrap().0 && !scan_result(2).unwrap().0 && scan_result(5).is_err());
        let p = std::env::temp_dir().join(format!("wi-h-{}", std::process::id()));
        std::fs::write(&p, b"abc").unwrap();
        assert!(file_hash(&p.to_string_lossy()).unwrap().starts_with("ba7816bf"));
        let _ = std::fs::remove_file(&p);
    }
}
