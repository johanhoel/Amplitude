//! quorum: the app on the USB stick.
//!
//!   quorum init <stick> --name A                 set up a stick behind a start password
//!   quorum group-id <name>                       a new group id, e.g. board-3f9a2c1e
//!   quorum propose <out> --threshold N <card>... [--previous <roster>]
//!   quorum start <stick>                         unlock, then a prompt (type 'help')

use std::io::{self, BufRead, Write};
use std::path::{Path, PathBuf};
use std::process::ExitCode;

use quorum::kill::KillOrder;
use quorum::roster::Roster;
use quorum::setup::{self, Card};
use quorum::token::{SoftToken, Token};
use quorum::vault::{Kdf, Vault, VaultState, MIN_PASSWORD};
use quorum::Error;

const HELP: &str = "\
  groups                      the groups on this stick
  card <group> <file>         write this member's card for a group (new group or next keys)
  sign <roster-file>          check and sign a proposed roster
  join <roster-file>          install a fully signed roster
  inbox <group>               received messages
  id <group>                  this member's public keys in a group
  kill <group> <order-file>   KILL SWITCH: wipe the group here and write the order for the others
  apply-kill <order-file>     a kill order from another member: wipe that group
  duress                      set a duress password (opening with it empties the stick)
  passwd                      change the start password
  wipe                        destroy everything on this stick
  lock                        save, wipe keys from memory, quit";

fn usage() -> ExitCode {
    eprintln!(
        "usage:\n  quorum init <stick> --name <member>\n  quorum group-id <name>\n  \
         quorum propose <out> --threshold <n> <card>... [--previous <roster>]\n  quorum start <stick>"
    );
    ExitCode::from(2)
}

/// No core dumps and no debugger attach: a crash must not write keys to disk.
fn harden() {
    #[cfg(target_os = "linux")]
    unsafe {
        libc::prctl(libc::PR_SET_DUMPABLE, 0, 0, 0, 0);
    }
    #[cfg(unix)]
    unsafe {
        let zero = libc::rlimit { rlim_cur: 0, rlim_max: 0 };
        libc::setrlimit(libc::RLIMIT_CORE, &zero);
    }
}

fn ask(prompt: &str) -> io::Result<zeroize::Zeroizing<String>> {
    rpassword::prompt_password(prompt).map(zeroize::Zeroizing::new)
}

fn ask_new(what: &str) -> Result<zeroize::Zeroizing<String>, Error> {
    let a = ask(&format!("Choose a {what} ({MIN_PASSWORD}+ characters): "))?;
    if *a != *ask("Type it again: ")? {
        return Err(Error::Vault("the two passwords differ".into()));
    }
    Ok(a)
}

fn short(b: &[u8]) -> String {
    quorum::crypto::sha256_hex(b)[..16].to_string()
}

fn qr(text: &str) -> String {
    use qrcode::render::unicode::Dense1x2;
    match qrcode::QrCode::new(text.as_bytes()) {
        Ok(c) => c.render::<Dense1x2>().quiet_zone(true).build(),
        Err(_) => String::new(),
    }
}

fn read_json<T: serde::de::DeserializeOwned>(p: &Path) -> Result<T, Error> {
    Ok(serde_json::from_slice(&std::fs::read(p)?)?)
}

fn write_json<T: serde::Serialize>(p: &Path, v: &T) -> Result<(), Error> {
    std::fs::write(p, serde_json::to_vec_pretty(v)?)?;
    Ok(())
}

fn main() -> ExitCode {
    harden();
    let args: Vec<String> = std::env::args().skip(1).collect();
    let r = match args.first().map(String::as_str) {
        Some("init") if args.len() == 4 && args[2] == "--name" => init(PathBuf::from(&args[1]), &args[3]),
        Some("group-id") if args.len() == 2 => {
            println!("{}", setup::group_id(&args[1]));
            Ok(())
        }
        Some("propose") if args.len() >= 5 => propose(&args[1..]),
        Some("start") if args.len() == 2 => start(PathBuf::from(&args[1])),
        _ => return usage(),
    };
    match r {
        Ok(()) => ExitCode::SUCCESS,
        Err(e) => {
            eprintln!("quorum: {e}");
            ExitCode::FAILURE
        }
    }
}

fn init(stick: PathBuf, name: &str) -> Result<(), Error> {
    println!("New member {name} on {}", stick.display());
    let pw = ask_new("start password")?;
    println!("Encrypting the stick (Argon2id, 256 MiB)...");
    Vault::create(&stick, &pw, None, Kdf::STRONG, VaultState::new(name))?;
    println!("Done. Without the start password the stick holds only random-looking bytes.");
    println!("Next: 'quorum start {}', then 'duress' to set a duress password.", stick.display());
    Ok(())
}

fn propose(args: &[String]) -> Result<(), Error> {
    let out = PathBuf::from(&args[0]);
    let mut threshold = None;
    let mut previous = None;
    let mut cards = Vec::new();
    let mut it = args[1..].iter();
    while let Some(a) = it.next() {
        match a.as_str() {
            "--threshold" => threshold = it.next().and_then(|t| t.parse().ok()),
            "--previous" => previous = Some(read_json::<Roster>(Path::new(it.next().ok_or(Error::Roster("--previous needs a file".into()))?))?),
            f => cards.push(read_json::<Card>(Path::new(f))?),
        }
    }
    let t = threshold.ok_or_else(|| Error::Roster("--threshold <n> is required".into()))?;
    let r = setup::propose(&cards, t, previous.as_ref())?;
    write_json(&out, &r)?;
    println!("Roster for {} epoch {}: {} members, threshold {t}", r.group, r.epoch, r.members.len());
    for c in &cards {
        println!("  {:<12} card {}", c.member, c.fingerprint());
    }
    println!("Fingerprint {}\n{}", r.fingerprint(), qr(&r.fingerprint()));
    println!("Everyone checks this fingerprint, then signs: 'sign {}' on their own stick.", out.display());
    Ok(())
}

fn start(stick: PathBuf) -> Result<(), Error> {
    let pw = ask("Start password: ")?;
    println!("Unlocking...");
    let mut v = match Vault::open(&stick, &pw, None, Kdf::STRONG) {
        Ok((v, _)) => v, // a duress unlock looks exactly like a normal one
        Err(Error::WrongPassword) => {
            std::thread::sleep(std::time::Duration::from_secs(2));
            return Err(Error::WrongPassword);
        }
        Err(e) => return Err(e),
    };
    drop(pw);
    println!("Unlocked. Member {}, {} groups.", v.state.member, v.state.groups.len());
    println!("Type 'help' for commands. 'lock' wipes the keys from memory and quits.");
    let stdin = io::stdin();
    loop {
        print!("{}> ", v.state.member);
        io::stdout().flush()?;
        let mut line = String::new();
        if stdin.lock().read_line(&mut line)? == 0 {
            break;
        }
        let words: Vec<&str> = line.split_whitespace().collect();
        if words.is_empty() {
            continue;
        }
        if matches!(words[0], "lock" | "quit" | "exit") {
            break;
        }
        if words[0] == "wipe" {
            let typed = ask("  This destroys every key and message on this stick. Type WIPE to go on: ")?;
            if typed.as_str() == "WIPE" {
                v.wipe()?;
                println!("Wiped. The stick is empty.");
                return Ok(());
            }
            println!("  not wiped");
            continue;
        }
        if let Err(e) = command(&mut v, &words) {
            println!("  {e}");
        }
    }
    v.save()?;
    drop(v);
    println!("Locked.");
    Ok(())
}

fn command(v: &mut Vault, w: &[&str]) -> Result<(), Error> {
    match w {
        ["help"] => println!("{HELP}"),
        ["groups"] => {
            if v.state.groups.is_empty() && v.state.tombstones.is_empty() {
                println!("  no groups yet: 'card <group-id> <file>' to start one");
            }
            for (id, g) in &v.state.groups {
                match &g.state.roster {
                    Some(r) => println!(
                        "  {id:<24} epoch {}, {} members, threshold {}{}, {} messages",
                        r.epoch,
                        r.members.len(),
                        r.threshold,
                        if g.state.frozen { ", FROZEN" } else { "" },
                        g.inbox.len()
                    ),
                    None => println!("  {id:<24} card made, waiting for the roster"),
                }
            }
            for (id, t) in &v.state.tombstones {
                println!("  {id:<24} KILLED by {} at epoch {}", t.by, t.epoch);
            }
        }
        ["card", group, file] => {
            let c = setup::make_card(v, group)?;
            write_json(Path::new(file), &c)?;
            println!("  card for {group} epoch {} written to {file}\n  card fingerprint {}", c.epoch, c.fingerprint());
        }
        ["sign", file] => {
            let mut r: Roster = read_json(Path::new(file))?;
            println!("  {} epoch {}, {} members, threshold {}:", r.group, r.epoch, r.members.len(), r.threshold);
            for m in r.members.keys() {
                println!("    {m}");
            }
            println!("  fingerprint {}\n{}", r.fingerprint(), qr(&r.fingerprint()));
            let ok = ask("  Does this fingerprint match what everyone else sees? Type yes: ")?;
            if ok.as_str() != "yes" {
                println!("  not signed");
                return Ok(());
            }
            setup::sign(v, &mut r)?;
            write_json(Path::new(file), &r)?;
            println!("  signed ({} of {} signatures)", r.signatures.len(), r.members.len());
        }
        ["join", file] => {
            let r: Roster = read_json(Path::new(file))?;
            setup::join(v, &r)?;
            println!("  joined {} epoch {}, fingerprint {}", r.group, r.epoch, r.fingerprint());
        }
        ["inbox", group] => {
            let g = v.group(group)?;
            if g.inbox.is_empty() {
                println!("  no messages");
            }
            for m in &g.inbox {
                println!("  {} (epoch {}): {}", m.from, m.epoch, m.text);
            }
        }
        ["id", group] => {
            let t = SoftToken::new(v.group(group)?.keys.clone());
            let e = t.enc_public()?;
            let sp = t.sign_public()?;
            println!("  identity  Ed25519    {}...  (fingerprint {})", &hex::encode(&sp)[..32], short(&sp));
            println!("  encrypt   X25519     {}...", &hex::encode(&e.x25519)[..32]);
            println!("            ML-KEM-768 {} bytes, fingerprint {}", e.mlkem.len(), short(&e.mlkem));
        }
        ["kill", group, file] => {
            let typed = ask(&format!("  KILL {group}: every member's keys and messages for it will be wiped. Type KILL: "))?;
            if typed.as_str() != "KILL" {
                println!("  not killed");
                return Ok(());
            }
            let order = v.kill_group(group)?;
            write_json(Path::new(file), &order)?;
            println!("  {group} is wiped on this stick. Send {file} to the other members.");
        }
        ["apply-kill", file] => {
            let order: KillOrder = read_json(Path::new(file))?;
            if v.apply_kill(&order)? {
                println!("  {} was killed by {}: wiped on this stick", order.group, order.from);
            } else {
                println!("  {} was already dead", order.group);
            }
        }
        ["duress"] => {
            println!("  Opening the stick with the duress password empties it and shows a member with no groups.");
            let d = ask_new("duress password")?;
            v.set_duress(&d, None, Kdf::STRONG)?;
            println!("  duress password set");
        }
        ["passwd"] => {
            let n = ask_new("new start password")?;
            v.change_password(&n, None, Kdf::STRONG)?;
            println!("  changed");
        }
        _ => println!("  unknown command '{}', try 'help'", w.join(" ")),
    }
    Ok(())
}
