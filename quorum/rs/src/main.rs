//! quorum: the app on the USB stick.
//!
//!   quorum init  <stick> --name A     new member: keys and an empty vault, behind a start password
//!   quorum start <stick>              asks the start password, then opens a prompt
//!
//! Group formation, messaging and Tor transport come in the next steps; this
//! binary covers the stick: creating it, unlocking it, locking it.

use std::io::{self, BufRead, Write};
use std::path::PathBuf;
use std::process::ExitCode;

use quorum::token::{SoftToken, Token};
use quorum::vault::{Kdf, Vault, VaultState, MIN_PASSWORD};
use quorum::Error;

fn usage() -> ExitCode {
    eprintln!("usage:\n  quorum init <stick> --name <member>\n  quorum start <stick>");
    ExitCode::from(2)
}

fn ask(prompt: &str) -> io::Result<zeroize::Zeroizing<String>> {
    rpassword::prompt_password(prompt).map(zeroize::Zeroizing::new)
}

fn short(b: &[u8]) -> String {
    quorum::crypto::sha256_hex(b)[..16].to_string()
}

fn main() -> ExitCode {
    let args: Vec<String> = std::env::args().skip(1).collect();
    let r = match args.first().map(String::as_str) {
        Some("init") if args.len() == 4 && args[2] == "--name" => init(PathBuf::from(&args[1]), &args[3]),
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
    let pw = ask(&format!("Choose a start password ({MIN_PASSWORD}+ characters): "))?;
    if *pw != *ask("Type it again: ")? {
        return Err(Error::Vault("the two passwords differ".into()));
    }
    println!("Encrypting the stick (Argon2id, 256 MiB)...");
    let v = Vault::create(&stick, &pw, None, Kdf::STRONG, VaultState::new(name))?;
    let t = SoftToken::new(v.state.keys.clone());
    println!("Done. Identity fingerprint {}", short(&t.sign_public()?));
    println!("Without the start password the stick holds only random-looking bytes.");
    Ok(())
}

fn start(stick: PathBuf) -> Result<(), Error> {
    let pw = ask("Start password: ")?;
    println!("Unlocking...");
    let mut v = match Vault::open(&stick, &pw, None, Kdf::STRONG) {
        Ok(v) => v,
        Err(Error::WrongPassword) => {
            std::thread::sleep(std::time::Duration::from_secs(2));
            return Err(Error::WrongPassword);
        }
        Err(e) => return Err(e),
    };
    drop(pw);
    let t = SoftToken::new(v.state.keys.clone());
    let group = match &v.state.group.roster {
        Some(r) => format!("{} epoch {} ({} members)", r.group, r.epoch, r.members.len()),
        None => "none yet".into(),
    };
    println!("Unlocked. Member {}, group {group}, {} messages.", v.state.member, v.state.inbox.len());
    println!("Type 'help' for commands. 'lock' wipes the keys from memory and quits.");
    let stdin = io::stdin();
    loop {
        print!("{}> ", v.state.member);
        io::stdout().flush()?;
        let mut line = String::new();
        if stdin.lock().read_line(&mut line)? == 0 {
            break;
        }
        match line.trim() {
            "help" => println!("  id       this member's public keys\n  inbox    received messages\n  passwd   change the start password\n  lock     lock and quit"),
            "id" => {
                let e = t.enc_public()?;
                println!("  member    {}", v.state.member);
                let sp = t.sign_public()?;
                println!("  identity  Ed25519   {}  (fingerprint {})", hex::encode(&sp)[..32].to_string() + "...", short(&sp));
                println!("  encrypt   X25519    {}...", &hex::encode(&e.x25519)[..32]);
                println!("            ML-KEM-768 {} bytes, fingerprint {}", e.mlkem.len(), short(&e.mlkem));
            }
            "inbox" => {
                if v.state.inbox.is_empty() {
                    println!("  no messages");
                }
                for m in &v.state.inbox {
                    println!("  {} (epoch {}): {}", m.from, m.epoch, m.text);
                }
            }
            "passwd" => {
                let new = ask("  New start password: ")?;
                if *new != *ask("  Again: ")? {
                    println!("  the two passwords differ, nothing changed");
                    continue;
                }
                match v.change_password(&new, None, Kdf::STRONG) {
                    Ok(()) => println!("  changed"),
                    Err(e) => println!("  {e}"),
                }
            }
            "lock" | "quit" | "exit" => break,
            "" => {}
            other => println!("  unknown command '{other}', try 'help'"),
        }
    }
    v.save()?;
    drop(v);
    println!("Locked.");
    Ok(())
}
