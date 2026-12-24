//! quorum: the app on the USB stick.
//!
//!   quorum init <stick> --name A [--yubikey]     set up a stick behind a start password (and a YubiKey)
//!   quorum group-id <name>                       a new group id, e.g. board-3f9a2c1e
//!   quorum propose <out> --threshold N <card>... [--previous <roster>]
//!   quorum start <stick> [--yubikey]             unlock, then a prompt (type 'help')
//!   quorum drop --listen 127.0.0.1:7000          run the mailbox server (put it behind a Tor onion service)

use std::io::{self, BufRead, Write};
use std::path::{Path, PathBuf};
use std::process::ExitCode;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex, MutexGuard};
use std::time::Duration;

use rand::Rng;

use quorum::net::{Endpoint, Event, Node};

use quorum::factor::{SecondFactor, Ykman};
use quorum::kill::KillOrder;
use quorum::roster::Roster;
use quorum::setup::{self, Card};
use quorum::token::{SoftToken, Token};
use quorum::remote;
use quorum::vault::{Kdf, Vault, VaultState, MIN_PASSWORD};
use quorum::Error;

const HELP: &str = "\
  set drop <onion:port>       the group's mailbox server (stored encrypted on the stick)
  set socks <host:port>       Tor's SOCKS port (default 127.0.0.1:9050; Tor Browser uses 9150)
  connect                     go online: heartbeats, relaying and fetching every 15-25 s
  send <group> <member> <text>  send a message (needs 5 of N online)
  online <group>              who has been heard from in the last 3 minutes
  sync                        fetch now
  groups                      the groups on this stick
  invite <name> <members> <threshold>  start a group over the mailbox server; prints an invite line
  accept <invite line>        join a group from an invite line
  setup [group]               move a remote setup on; shows the roster to check by voice
  reinvite <group> <members> <threshold>  new keys for a group over the mailbox server (after a freeze)
  setup-cancel <group>        drop a remote setup
  card <group> <file>         write this member's card for a group (new group or next keys)
  sign <roster-file>          check and sign a proposed roster
  join <roster-file>          install a fully signed roster
  inbox <group>               received messages
  id <group>                  this member's keys in a group, and the rotating keys heard from others
  kill <group> [order-file]   KILL SWITCH: wipe the group here and send the order to every member
  apply-kill <order-file>     a kill order from another member: wipe that group
  duress                      set a duress password (opening with it empties the stick)
  passwd                      change the start password
  wipe                        destroy everything on this stick
  lock                        save, wipe keys from memory, quit";

fn usage() -> ExitCode {
    eprintln!(
        "usage:\n  quorum init <stick> --name <member> [--yubikey] [--relay]\n  quorum group-id <name>\n  \
         quorum propose <out> --threshold <n> <card>... [--previous <roster>]\n  quorum start <stick> [--yubikey]\n  \
         quorum run <stick> [--yubikey]       (relay box: unlock once, then relay and stay online)\n  \
         quorum drop --listen <127.0.0.1:port>"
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
    let mut args: Vec<String> = std::env::args().skip(1).collect();
    let yubikey = args.iter().any(|a| a == "--yubikey");
    let relay = args.iter().any(|a| a == "--relay");
    args.retain(|a| a != "--yubikey" && a != "--relay");
    let yk = yubikey.then(Ykman::from_env);
    let r = match args.first().map(String::as_str) {
        Some("init") if args.len() == 4 && args[2] == "--name" => init(PathBuf::from(&args[1]), &args[3], yk, relay),
        Some("group-id") if args.len() == 2 => {
            println!("{}", setup::group_id(&args[1]));
            Ok(())
        }
        Some("propose") if args.len() >= 5 => propose(&args[1..]),
        Some("start") if args.len() == 2 => start(PathBuf::from(&args[1]), yk),
        Some("run") if args.len() == 2 => run(PathBuf::from(&args[1]), yk),
        Some("drop") if args.len() == 3 && args[1] == "--listen" => drop_server(&args[2]),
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

fn factor(yk: &Option<Ykman>) -> Option<&dyn SecondFactor> {
    yk.as_ref().map(|y| y as &dyn SecondFactor)
}

fn init(stick: PathBuf, name: &str, yk: Option<Ykman>, relay: bool) -> Result<(), Error> {
    println!("New {} {name} on {}", if relay { "relay box" } else { "member" }, stick.display());
    let pw = ask_new("start password")?;
    if yk.is_some() {
        println!("The YubiKey's OTP slot {} gets a new secret; whatever it held is gone.", std::env::var("QUORUM_YK_SLOT").unwrap_or_else(|_| "2".into()));
        println!("Touch the YubiKey when it blinks.");
    }
    println!("Encrypting the stick (Argon2id, 256 MiB)...");
    let mut state = VaultState::new(name);
    if relay {
        state.role = quorum::roster::Role::Relay;
    }
    Vault::create(&stick, &pw, factor(&yk), Kdf::STRONG, state)?;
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

fn drop_server(listen: &str) -> Result<(), Error> {
    if !listen.starts_with("127.0.0.1:") && !listen.starts_with("[::1]:") {
        eprintln!("warning: listening on {listen}, not localhost. Members' IP addresses will reach this machine.");
    }
    let l = std::net::TcpListener::bind(listen)?;
    println!("Mailbox server on {listen}. Frames are kept in memory for 14 days. Ctrl+C stops it.");
    quorum::server::serve(l, Arc::new(Mutex::new(quorum::server::Store::default())));
    Ok(())
}

struct App {
    vault: Arc<Mutex<Vault>>,
    node: Option<Arc<Mutex<Node>>>,
    yk: Option<Ykman>,
    /// The background sync thread and its stop flag, so `wipe` can end it.
    stop: Arc<AtomicBool>,
    worker: Option<std::thread::JoinHandle<()>>,
}

/// Lock, and carry on if another thread panicked while holding the lock:
/// the vault on disk is only ever replaced whole, so its state stays usable.
fn lk<T>(m: &Mutex<T>) -> MutexGuard<'_, T> {
    m.lock().unwrap_or_else(|e| e.into_inner())
}

fn show(events: &[Event]) {
    for e in events {
        match e {
            Event::Message { group, from, text } => println!("\n  [{group}] {from}: {text}"),
            Event::Killed { group, by } => println!("\n  [{group}] KILLED by {by}: wiped on this stick"),
            Event::Frozen { group, online } => println!("\n  [{group}] FROZEN: only {online} members online. Rekey in person."),
            Event::Relayed { .. } | Event::Rejected(_) => {}
        }
    }
}

/// A relay box: unlock once, then heartbeat, relay and fetch until stopped.
/// It prints what it does, never message contents (a box receives none).
fn run(stick: PathBuf, yk: Option<Ykman>) -> Result<(), Error> {
    let v = unlock(&stick, &yk)?;
    if v.state.role.is_person() {
        println!("Note: {} is a person's stick, not a relay box. Messages for it are only shown with 'quorum start'.", v.state.member);
    }
    let mut node = Node::new(endpoint(&v)?);
    if yk.is_some() {
        node.factor = Some(Box::new(Ykman::from_env()));
    }
    let mut v = v;
    let started = std::time::Instant::now();
    let (mut relayed, mut last_report) = (0usize, std::time::Instant::now());
    println!("Running as {}. Ctrl+C stops it; the stick is saved after every change.", v.state.member);
    loop {
        let r = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
            node.heartbeat(&v)?;
            node.sync(&mut v)
        }));
        let mins = started.elapsed().as_secs() / 60;
        match r {
            Ok(Ok(events)) => {
                for e in &events {
                    match e {
                        Event::Relayed { group, for_member } => {
                            relayed += 1;
                            println!("[{mins} min] {group}: passed a share on to {for_member}");
                        }
                        Event::Killed { group, by } => println!("[{mins} min] {group}: KILLED by {by}, wiped here"),
                        Event::Frozen { group, online } => println!("[{mins} min] {group}: FROZEN, {online} online"),
                        Event::Message { group, from, .. } => println!("[{mins} min] {group}: a message from {from} (open with 'quorum start')"),
                        Event::Rejected(why) => println!("[{mins} min] rejected: {why}"),
                    }
                }
            }
            Ok(Err(e)) => println!("[{mins} min] the mailbox server is out of reach ({e}); trying again"),
            Err(_) => println!("[{mins} min] a bad packet was skipped"),
        }
        if last_report.elapsed() >= Duration::from_secs(600) {
            let groups: Vec<String> = v.state.groups.keys().map(|g| format!("{g} ({} online)", node.online(&v, g).len())).collect();
            println!("[{mins} min] relayed {relayed} shares so far; {}", groups.join(", "));
            last_report = std::time::Instant::now();
        }
        std::thread::sleep(Duration::from_secs(rand::thread_rng().gen_range(15..=25)));
    }
}

fn unlock(stick: &Path, yk: &Option<Ykman>) -> Result<Vault, Error> {
    let pw = ask("Start password: ")?;
    if yk.is_some() {
        println!("Touch the YubiKey when it blinks.");
    }
    println!("Unlocking...");
    match Vault::open(stick, &pw, factor(yk), Kdf::STRONG) {
        Ok((v, _)) => Ok(v), // a duress unlock looks exactly like a normal one
        Err(Error::WrongPassword) => {
            std::thread::sleep(Duration::from_secs(2));
            Err(Error::WrongPassword)
        }
        Err(e) => Err(e),
    }
}

fn start(stick: PathBuf, yk: Option<Ykman>) -> Result<(), Error> {
    let v = unlock(&stick, &yk)?;
    println!("Unlocked. Member {}, {} groups.", v.state.member, v.state.groups.len());
    println!("Type 'help' for commands. 'lock' wipes the keys from memory and quits.");
    let member = v.state.member.clone();
    let mut app = App { vault: Arc::new(Mutex::new(v)), node: None, yk, stop: Arc::new(AtomicBool::new(false)), worker: None };
    let stdin = io::stdin();
    loop {
        print!("{member}> ");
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
                app.stop.store(true, Ordering::SeqCst);
                if let Some(w) = app.worker.take() {
                    let _ = w.join();
                }
                app.node = None;
                let v = Arc::try_unwrap(app.vault).map_err(|_| Error::Vault("still syncing, try again".into()))?;
                v.into_inner().unwrap_or_else(|e| e.into_inner()).wipe(factor(&app.yk))?;
                println!("Wiped. The stick is empty{}.", if app.yk.is_some() { " and the YubiKey reprogrammed" } else { "" });
                return Ok(());
            }
            println!("  not wiped");
            continue;
        }
        if let Err(e) = command(&mut app, &words, &line) {
            println!("  {e}");
        }
    }
    lk(&app.vault).save()?;
    println!("Locked.");
    Ok(())
}

fn endpoint(v: &Vault) -> Result<Endpoint, Error> {
    let drop = v.state.settings.get("drop").ok_or_else(|| Error::Send("no mailbox server yet: 'set drop <onion:port>'".into()))?;
    Endpoint::parse(drop, v.state.settings.get("socks").map(String::as_str))
}

fn connect(app: &mut App) -> Result<(), Error> {
    if app.node.is_some() {
        println!("  already online");
        return Ok(());
    }
    let ep = endpoint(&lk(&app.vault))?;
    let mut nd = Node::new(ep);
    if app.yk.is_some() {
        nd.factor = Some(Box::new(Ykman::from_env()));
    }
    let node = Arc::new(Mutex::new(nd));
    {
        let mut n = lk(&node);
        let mut v = lk(&app.vault);
        n.heartbeat(&v)?;
        show(&n.sync(&mut v)?);
    }
    let (vault, n2, stop) = (app.vault.clone(), node.clone(), app.stop.clone());
    app.worker = Some(std::thread::spawn(move || loop {
        for _ in 0..rand::thread_rng().gen_range(15..=25) {
            if stop.load(Ordering::SeqCst) {
                return;
            }
            std::thread::sleep(Duration::from_secs(1));
        }
        // A bad packet must not end syncing: a panic is caught and reported.
        let r = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
            let mut n = lk(&n2);
            let mut v = lk(&vault);
            let _ = n.heartbeat(&v);
            n.sync(&mut v)
        }));
        match r {
            Ok(Ok(e)) => show(&e),
            Ok(Err(e)) => println!("\n  (sync failed: {e})"),
            Err(_) => println!("\n  (sync stopped on a bad packet; carrying on)"),
        }
    }));
    app.node = Some(node);
    println!("  online. Groups judge the quorum after 4 minutes of listening.");
    Ok(())
}

fn command(app: &mut App, w: &[&str], line: &str) -> Result<(), Error> {
    match w {
        ["connect"] => return connect(app),
        ["sync"] => {
            let node = app.node.clone().ok_or_else(|| Error::Send("not online: 'connect' first".into()))?;
            let mut v = lk(&app.vault);
            show(&lk(&node).sync(&mut v)?);
            return Ok(());
        }
        ["send", group, to, ..] => {
            let text = line.trim_start().splitn(4, char::is_whitespace).nth(3).unwrap_or("").trim();
            if text.is_empty() {
                return Err(Error::Send("nothing to send".into()));
            }
            let node = app.node.clone().ok_or_else(|| Error::Send("not online: 'connect' first".into()))?;
            let v = lk(&app.vault);
            let id = lk(&node).send(&v, group, to, text)?;
            println!("  sent ({}), split over the online relays", &id[..8]);
            return Ok(());
        }
        ["online", group] => {
            let node = app.node.clone().ok_or_else(|| Error::Send("not online: 'connect' first".into()))?;
            let v = lk(&app.vault);
            let on = lk(&node).online(&v, group);
            let r = v.group(group)?.state.current()?;
            println!("  {} of {} online (threshold {}): {}", on.len(), r.members.len(), r.threshold, on.into_iter().collect::<Vec<_>>().join(" "));
            return Ok(());
        }
        ["kill", group, rest @ ..] => {
            let typed = ask(&format!("  KILL {group}: every member's keys and messages for it will be wiped. Type KILL: "))?;
            if typed.as_str() != "KILL" {
                println!("  not killed");
                return Ok(());
            }
            let mut v = lk(&app.vault);
            let roster = v.group(group)?.state.current()?.clone();
            let order = v.kill_group(group, factor(&app.yk))?;
            println!(
                "  {group} is wiped on this stick{}.",
                if app.yk.is_some() { ", and the YubiKey reprogrammed so old copies cannot be opened" } else { "" }
            );
            if let Some(f) = rest.first() {
                write_json(Path::new(f), &order)?;
                println!("  kill order written to {f}");
            }
            let sent = match &app.node {
                Some(n) => lk(n).flush_kills(&mut v),
                None => endpoint(&v).and_then(|ep| Node::new(ep).flush_kills(&mut v)),
            };
            match sent {
                Ok(n) if n > 0 => println!("  kill order sent to the other {} members", roster.members.len() - 1),
                _ => println!(
                    "  the mailbox server is out of reach. The order is kept on this stick and goes out at the next sync{}",
                    if rest.is_empty() { "; 'kill <group> <file>' also writes it to a file" } else { "" }
                ),
            }
            return Ok(());
        }
        _ => {}
    }
    let mut v = lk(&app.vault);
    let v = &mut *v;
    match w {
        ["help"] => println!("{HELP}"),
        ["invite", name, members, threshold] => {
            let drop = v.state.settings.get("drop").cloned().ok_or_else(|| Error::Send("set the mailbox server first: 'set drop <onion:port>'".into()))?;
            let (Ok(m), Ok(t)) = (members.parse(), threshold.parse()) else {
                return Err(Error::Roster("invite <name> <members> <threshold>, e.g. invite board 7 5".into()));
            };
            let inv = remote::host(v, &drop, name, m, t)?;
            let line = inv.line();
            println!("  group {} for {m} members, threshold {t}. Send this line to each member,", inv.group);
            println!("  over a channel you already trust (in person, Signal, paper). It is good for 7 days:\n");
            println!("  {line}\n{}", qr(&line));
            println!("  Then 'setup' shows how many have answered.");
        }
        ["reinvite", group, members, threshold] => {
            let drop = v.state.settings.get("drop").cloned().ok_or_else(|| Error::Send("set the mailbox server first: 'set drop <onion:port>'".into()))?;
            let (Ok(m), Ok(t)) = (members.parse(), threshold.parse()) else {
                return Err(Error::Roster("reinvite <group> <members> <threshold>".into()));
            };
            let inv = remote::rehost(v, &drop, group, m, t)?;
            let line = inv.line();
            println!("  new keys for {group}: {m} members, threshold {t}. Send this line to each member who stays:\n");
            println!("  {line}\n{}", qr(&line));
        }
        ["accept", rest @ ..] if rest.len() == 3 => {
            let inv = remote::Invite::parse(&rest.join(" "))?;
            if v.state.settings.get("drop").is_some_and(|d| *d != inv.drop) {
                println!("  note: this stick used another mailbox server; it now uses {}", inv.drop);
            }
            v.state.settings.insert("drop".into(), inv.drop.clone());
            let ep = endpoint(v)?;
            let g = remote::accept(v, &ep, &rest.join(" "))?;
            println!("  card for {g} sent to the host. 'setup' fetches the roster when everyone has answered.");
        }
        ["setup", rest @ ..] if rest.len() <= 1 => {
            let groups: Vec<String> = match rest.first() {
                Some(g) => vec![g.to_string()],
                None => v.state.setups.keys().cloned().collect(),
            };
            if groups.is_empty() {
                println!("  no setup in progress: 'invite' starts one, 'accept' joins one");
            }
            let ep = endpoint(v)?;
            for g in groups {
                match remote::step(v, &ep, &g)? {
                    remote::Status::Waiting { have, want, what } => println!("  {g}: waiting, {have} of {want} {what}"),
                    remote::Status::Done(r) => println!("  joined {g} epoch {}, fingerprint {}", r.epoch, r.fingerprint()),
                    remote::Status::Review(r) => {
                        println!("  {g}: {} members, threshold {}:", r.members.len(), r.threshold);
                        for (id, m) in &r.members {
                            let kind = if m.role.is_person() { "" } else { "  (relay box)" };
                            println!("    {id:<12} key {}{kind}", &quorum::crypto::sha256_hex(&m.sign_pub)[..16]);
                        }
                        println!("  fingerprint {}\n{}", r.fingerprint(), qr(&r.fingerprint()));
                        println!("  Call the others and read the fingerprint and the names aloud. Sign only if every");
                        println!("  name is someone you know and everyone sees the same fingerprint.");
                        let ok = ask("  Does it match for everyone? Type yes: ")?;
                        if ok.as_str() == "yes" {
                            remote::approve(v, &ep, &g)?;
                            println!("  signed and sent. 'setup' again later to finish.");
                        } else {
                            println!("  not signed. 'setup-cancel {g}' drops it.");
                        }
                    }
                }
            }
        }
        ["setup-cancel", g] => {
            remote::cancel(v, g)?;
            println!("  {g}: setup dropped");
        }
        ["set", key @ ("drop" | "socks"), value] => {
            v.state.settings.insert(key.to_string(), value.to_string());
            v.save()?;
            println!("  {key} = {value}");
        }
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
            println!("            ML-KEM-1024 {} bytes, fingerprint {}", e.mlkem.len(), short(&e.mlkem));
            let ring = &v.group(group)?.ring;
            let now = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_secs()).unwrap_or(0);
            let hours = |t: u64| (t + quorum::net::KEY_GRACE).saturating_sub(now).div_ceil(3600);
            if ring.seq == 0 {
                println!("  rotating  none yet: the first is made at the next sync");
            } else {
                let cur = v.group(group)?.token().enc_public()?;
                println!("  rotating  key {}, {} min old, fingerprint {}", ring.seq, now.saturating_sub(ring.since) / 60, short(&cur.mlkem));
                let old: Vec<String> = ring.keys.iter().filter(|(r, _)| *r != 0).map(|(r, _)| format!("{} h", hours(*r))).collect();
                if !old.is_empty() {
                    println!("  older     {} kept for packets on their way, destroyed in {}", old.len(), old.join(", "));
                }
            }
            match (ring.roster_gone, ring.roster_retired) {
                (true, _) => println!("  roster    encryption key destroyed"),
                (false, 0) => println!("  roster    encryption key in use"),
                (false, t) => println!("  roster    encryption key destroyed in {} h", hours(t)),
            }
            if !ring.peers.is_empty() {
                let heard: Vec<String> = ring.peers.iter().map(|(m, (n, _))| format!("{m} key {n}")).collect();
                println!("  heard     {}", heard.join(", "));
            }
        }
        ["apply-kill", file] => {
            let order: KillOrder = read_json(Path::new(file))?;
            if v.apply_kill(&order, factor(&app.yk))? {
                println!("  {} was killed by {}: wiped on this stick", order.group, order.from);
            } else {
                println!("  {} was already dead", order.group);
            }
        }
        ["duress"] => {
            println!("  Opening the stick with the duress password empties it and shows a member with no groups.");
            let d = ask_new("duress password")?;
            v.set_duress(&d, factor(&app.yk), Kdf::STRONG)?;
            println!("  duress password set");
        }
        ["passwd"] => {
            let n = ask_new("new start password")?;
            v.change_password(&n, factor(&app.yk), Kdf::STRONG)?;
            println!("  changed");
        }
        _ => println!("  unknown command '{}', try 'help'", w.join(" ")),
    }
    Ok(())
}
