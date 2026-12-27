# WhatsInside

Ľahký prehľad o tom, čo je v tvojom PC. Časť rodiny appiek **WheresTheApp** (téma Čistá).

Nič nemení bez opýtania a každú zmenu nastavení vie vrátiť. Keď ju zavrieš, nebeží nič: žiadna služba, nič na pozadí. Výnimky sú dve a obe si zapneš sám: stráženie počas ladenia a stráženie rizikových programov. Vtedy ostane ikona pri hodinách.

Slovensky a anglicky.

**Stiahnuť:** [najnovší inštalátor](https://github.com/Skyramp420/WhatsInside/releases/latest). Ďalšie verzie si appka stiahne sama.

## Čo vie (v0.12)

- **Pomocník**: meranie pred a po (procesor v pokoji, pamäť, procesy, spúšťanie, čas štartu) a jedna obrazovka so všetkým, čo stojí za pozornosť: disky, cache, staré inštalačky, pamäť, automatické spúšťanie a nastavenie hardvéru.
- **Optimalizácia jedným klikom**: profil Bežný, Herný, Strih alebo Notebook. Najprv presný zoznam, potom cache, nastavenia, spúšťanie a TRIM s jedným oknom UAC a porovnanie pred a po. Celá sa dá vrátiť jedným tlačidlom na pôvodné hodnoty. Čo sa vrátiť nedá alebo je vec vkusu, je zvlášť a predvolene vypnuté.
- **Výkon**: kontrola hardvéru, ktorá na mnohých PC odhalí najväčšie straty: RAM bez zapnutého XMP/EXPO, jeden kanál pamäte, monitor nastavený na 60 Hz, kábel monitora v základnej doske namiesto grafiky, starý ovládač grafiky. K tomu úpravy Windowsu, ktoré naozaj niečo robia (oneskorenie po prihlásení, nahrávanie hier na pozadí, HAGS, integrita pamäte, plán napájania…), každá s prepínačom späť. A zoznam obľúbených „optimalizácií“, ktoré zámerne nerobíme, s vysvetlením prečo.
- **Hry**: meranie FPS v akejkoľvek hre (priemer, 1 % a 0,1 % lows) cez Intel PresentMon, porovnanie pred a po zmene a odhad, či hru brzdí procesor alebo grafika. Počas merania sleduje teplotu a takty grafiky (NVIDIA) a odhalí prehrievanie. Režim „Idem hrať“ zavrie vybrané appky a po hre ich spustí späť. Nájde nainštalované hry (Steam, Epic, Riot, Battle.net, Minecraft) a ku známym poradí DLSS/FSR, Reflex a nastavenia podľa tvojej grafiky. Ukáže aj veľkosť shader cache.
- **Ladenie**: rady k XMP/EXPO, undervoltu a pretaktovaniu podľa tvojho procesora a grafiky (bez zásahu do taktov). Kým testuješ krok, appka ostane v lište a upozorní na chybu hardvéru (WHEA), reset grafiky alebo pád hneď, ako ju Windows zapíše. Výsledky krokov ostávajú v denníku ladenia aj so zmenou FPS.
- **Nový Windows**: nastavenie čerstvého Windowsu jedným tlačidlom: prehliadač a obľúbené appky cez winget (priamo od výrobcov), odinštalovanie Edge (v EÚ) a OneDrive, odstránenie predinštalovaných appiek a odporúčané nastavenia. Jedno okno UAC, priebeh krok po kroku.
- **Windows**: úpravy Windowsu 11 s prepínačom späť (klasické kontextové menu, Štart bez Bingu a reklám, prípony súborov, „Ukončiť úlohu“, Windows Update bez prepisovania ovládačov a bez reštartu bez opýtania, história schránky…), kontrola OneDrive priečinkov a odinštalovanie predinštalovaných appiek.
- **Úložisko**: rýchly scan cez MFT (ako WizTree) alebo paralelný scan, duplikáty podľa celého obsahu, hromadný výber, mazanie do Koša, presun na iný disk, čistenie cache, porovnanie s predchádzajúcim skenom, prehľadná mapa s ikonami a náhľadom obsahu, vyhľadávanie, označenie hier (Steam, Epic, Xbox, GOG, Riot, Ubisoft, EA, Battle.net) a programov, najväčšie súbory, staré súbory, cache na uvoľnenie.
- **Programy**: nainštalované programy a hry s veľkosťou a odhadom posledného použitia, odinštalovanie viacerých naraz a hľadanie zvyškov (priečinky, registre, služby, úlohy, odkazy, firewall), aj po dávno odinštalovaných. Priečinky idú do Koša, ostatné sa zálohuje do `%LOCALAPPDATA%\WhatsInside\backup`.
- **Procesy**: kontrola rizikových programov (podpis, umiestnenie, falošné súčasti Windowsu, spojenia) s dôvodmi, sken Defenderom, VirusTotal podľa odtlačku a voliteľné stráženie. Živý prehľad zoskupený podľa appky s vysvetlením, služby bežiace v svchost, značka „So systémom“, ukončenie procesu a 30-sekundové meranie, čo pracuje, keď nič nerobíš.
- **Po spustení**: Run kľúče, priečinok Po spustení, naplánované úlohy, služby, RunOnce a Winlogon, aj to, čo Správca úloh neukáže. Vypínanie jedným klikom, pri službách s jediným oknom UAC.
- **Údržba**: aktualizácie appiek cez winget, stav zabezpečenia (antivírus, firewall, UAC, Secure Boot, šifrovanie), oprava Windowsu (SFC, DISM, DNS, sieť), rozšírenia prehliadača a ich práva, opotrebenie batérie, teplota procesora z MSI Afterburneru alebo Core Tempu.
- **Hardvér**: komponenty PC a zberateľská karta na zdieľanie (Discord).
- **Stabilita**: modré obrazovky, hardvérové chyby, pády appiek a resety grafiky z denníka Windowsu v ľudskej reči, zdravie SSD, čas štartu a appky, služby a ovládače, ktoré ho zdržiavajú.
- **História zmien**: všetko, čo WhatsInside kedy zmenil, po dňoch, s tlačidlom Vrátiť.
- **Aktualizácie**: z GitHub Releases, overené cez SHA-256.

Čo nerobí: nič nemaže bez potvrdenia, nič nemení na pozadí a nemá vlastnú službu ani ovládač v jadre. Kontrola rizikových programov je doplnok k antivírusu, nie jeho náhrada.

## Plán

| Kedy | Čo |
|---|---|
| ďalej | samostatná záložka na ovládanie svetiel, certifikát na podpisovanie |

## Svetlá (RGB)

Zatiaľ len rozpoznanie zariadení a výrobcovských appiek (MSI Center, GIGABYTE Control Center, Armoury Crate, iCUE, SignalRGB…). Ovládanie bude mať vlastnú záložku, ID zariadení vychádzajú z [OpenRGB](https://gitlab.com/CalcProgrammer1/OpenRGB).

## Vývoj

```
npx @tauri-apps/cli@2 dev      # spustí appku
cd src-tauri && cargo test     # testy
```
UI je čisté HTML/CSS/JS v `ui/` bez build kroku. V obyčajnom prehliadači sa otvorí s testovacími dátami (`ui/mock.js`).

Každý push na `main` zostaví cez GitHub Actions `whatsinside.exe` (prenosná verzia) aj inštalátor.

Vydanie: zvýš verziu v `src-tauri/Cargo.toml` a `src-tauri/tauri.conf.json`, napíš `notes/vX.Y.Z.md` a pushni tag `vX.Y.Z`. CI vytvorí Release s inštalátorom a `latest.json`, z ktorého si appky aktualizáciu stiahnu.

### Texty a angličtina

Appka je napísaná po slovensky. Anglický preklad je slovník v `ui/i18n-en.js` (`{0}` je číslo, názov alebo iný text), používa ho okno aj oznámenia. Ku každému novému textu patrí riadok v slovníku, CI to kontroluje:

```
npm i --no-save acorn acorn-walk && node tools/i18n-check.mjs
```

### Podpisovanie

CI podpíše exe, inštalátor aj odinštalátor, keď má repozitár secrets `SIGN_PFX_BASE64` (certifikát .pfx v base64) a `SIGN_PFX_PASSWORD`. Bez nich zostaví nepodpísanú verziu ako doteraz. Postup sa dá vyskúšať bez certifikátu: Actions → build → Run workflow → „Vyskúšať podpisovanie“.

## Licencia
GPL-2.0-only. Písmo Inter (SIL OFL). Na meranie FPS je pribalený [Intel PresentMon](https://github.com/GameTechDev/PresentMon) (MIT), licencie sú v `ui/third-party.txt`.
