//! Language of the texts that don't go through the window: the tray and
//! notifications. Uses the same dictionary as the UI (ui/i18n-en.js).

use std::sync::LazyLock;

const DICTIONARY: &str = include_str!("../../ui/i18n-en.js");

struct Dictionary {
    exact: std::collections::HashMap<String, String>,
    /// Texts with `{0}`…, longest first so the most specific one wins.
    patterns: Vec<(Vec<Piece>, String, usize)>,
}

enum Piece {
    Text(String),
    Slot(char),
}

fn pieces(s: &str) -> Vec<Piece> {
    let mut out = Vec::new();
    let mut text = String::new();
    let c: Vec<char> = s.chars().collect();
    let mut i = 0;
    while i < c.len() {
        if c[i] == '{' && i + 2 < c.len() && c[i + 1].is_ascii_digit() && c[i + 2] == '}' {
            if !text.is_empty() {
                out.push(Piece::Text(std::mem::take(&mut text)));
            }
            out.push(Piece::Slot(c[i + 1]));
            i += 3;
        } else {
            text.push(c[i]);
            i += 1;
        }
    }
    if !text.is_empty() {
        out.push(Piece::Text(text));
    }
    out
}

static EN: LazyLock<Dictionary> = LazyLock::new(|| {
    // One `"Slovak": "English",` per line.
    let body: String = DICTIONARY.lines().filter(|l| l.starts_with("  \"")).collect::<Vec<_>>().join("\n");
    let exact: std::collections::HashMap<String, String> =
        serde_json::from_str(&format!("{{{}}}", body.trim_end().trim_end_matches(','))).unwrap_or_default();
    let mut patterns: Vec<_> = exact
        .iter()
        .filter_map(|(k, v)| {
            let p = pieces(k);
            let literal: usize = p.iter().map(|x| if let Piece::Text(t) = x { t.chars().filter(|c| c.is_alphabetic()).count() } else { 0 }).sum();
            (literal > 3 && p.iter().any(|x| matches!(x, Piece::Slot(_)))).then(|| (p, v.clone(), literal))
        })
        .collect();
    patterns.sort_by_key(|p| std::cmp::Reverse(p.2));
    Dictionary { exact, patterns }
});

/// What the slots hold when `s` has the shape of `p`.
fn fill<'a>(p: &[Piece], s: &'a str) -> Option<Vec<(char, &'a str)>> {
    let mut rest = s;
    let mut open: Option<char> = None;
    let mut out = Vec::new();
    for (i, x) in p.iter().enumerate() {
        match x {
            Piece::Slot(n) => {
                if let Some(o) = open {
                    out.push((o, ""));
                }
                open = Some(*n);
            }
            Piece::Text(t) => {
                let last = i + 1 == p.len();
                let at = match open {
                    None => rest.starts_with(t.as_str()).then_some(0),
                    Some(_) if last => rest.ends_with(t.as_str()).then(|| rest.len() - t.len()),
                    Some(_) => rest.find(t.as_str()),
                }?;
                if let Some(o) = open.take() {
                    out.push((o, &rest[..at]));
                }
                rest = &rest[at + t.len()..];
            }
        }
    }
    match open {
        Some(o) => out.push((o, rest)),
        None if !rest.is_empty() => return None,
        None => {}
    }
    Some(out)
}

pub fn english(s: &str) -> String {
    if let Some(t) = EN.exact.get(s) {
        return t.clone();
    }
    for (p, en, _) in &EN.patterns {
        if let Some(slots) = fill(p, s) {
            // The text in a slot can itself be ours (a reason inside a notification).
            return pieces(en)
                .into_iter()
                .map(|x| match x {
                    Piece::Text(t) => t,
                    Piece::Slot(n) => slots.iter().find(|x| x.0 == n).map(|x| if x.1.len() < s.len() { english(x.1) } else { x.1.to_string() }).unwrap_or_default(),
                })
                .collect();
        }
    }
    s.to_string()
}

fn file(name: &str) -> Option<std::path::PathBuf> {
    std::env::var("LOCALAPPDATA").ok().map(|d| std::path::PathBuf::from(d).join(name))
}

fn saved() -> Option<&'static str> {
    let l = std::fs::read_to_string(file("WhatsInside")?.join("lang.json")).ok()?;
    ["sk", "en"].into_iter().find(|x| *x == l.trim())
}

/// Language for the window before the user picks one: the saved one, or
/// Slovak for people who used the app before it had English (their WebView
/// folder is already there). None = go by the language of Windows.
pub fn start() -> Option<&'static str> {
    saved().or_else(|| file("com.wherestheapp.whatsinside")?.join("EBWebView").exists().then_some("sk"))
}

/// The text in the language picked in the window (it saves it as `lang.json`).
pub fn tr(s: &str) -> String {
    if saved() == Some("en") { english(s) } else { s.to_string() }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_dictionary_loads() {
        assert!(EN.exact.len() > 1500, "{}", EN.exact.len());
        // Every slot used in a translation exists in its Slovak text.
        for (k, v) in &EN.exact {
            for x in pieces(v) {
                if let Piece::Slot(n) = x {
                    assert!(k.contains(&format!("{{{n}}}")), "{k} -> {v}");
                }
            }
        }
    }

    #[test]
    fn notifications_come_out_in_english() {
        assert_eq!(english("WhatsInside stráži podozrivé programy"), "WhatsInside is watching for suspicious programs");
        assert_eq!(english("Podozrivý program: svchost.exe"), "Suspicious program: svchost.exe");
        assert_eq!(english("Pribudlo: Foo, Bar. V Po spustení to vieš vypnúť."), "Added: Foo, Bar. You can turn it off in Startup.");
        assert_eq!(
            english("Tvári sa ako dokument, ale je to program. Otvor WhatsInside a preskenuj ho Defenderom."),
            "It pretends to be a document but it's a program. Open WhatsInside and scan it with Defender."
        );
        for alerts in [vec!["bluescreen"], vec!["whea"], vec!["gpu_reset"]] {
            let a: Vec<_> = alerts.into_iter().map(|k| crate::watch::Alert { kind: k, time: 1 }).collect();
            let (t, b) = crate::watch::message(&a);
            assert_ne!(english(t), t);
            assert_ne!(english(&b), b);
        }
        assert_eq!(english("nieco.exe"), "nieco.exe");
    }
}
