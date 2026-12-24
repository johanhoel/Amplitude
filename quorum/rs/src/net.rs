//! A member's side of the network: talking to the mailbox server, and the
//! node that sends, relays, collects, keeps track of who is online, freezes
//! a group when too few are, and carries kill orders.
//!
//! The server is reached through Tor's SOCKS port (`Endpoint::Tor`). The
//! .onion name goes to Tor as a name, so no DNS lookup ever leaves the
//! machine. `Endpoint::Direct` exists for tests and a LAN trial only.

use std::collections::{BTreeMap, BTreeSet, HashMap};
use std::io::{Read, Write};
use std::net::TcpStream;
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

use rand::{rngs::OsRng, RngCore};

use crate::crypto::{verify, EncPublic};
use crate::kill::KillOrder;
use crate::message::{self, Collector, Forwarded, ShareOut};
use crate::roster::Roster;
use crate::token::{SoftToken, Token};
use crate::vault::GroupEntry;
use crate::vault::{Received, Vault};
use crate::wire::{self, read_len, request, Mailbox, Wire, FRAME, OP_COVER, OP_GET, OP_PUT, RESP_HEAD, ST_OK};
use crate::{Error, Result};

/// How long a heartbeat counts as "online".
pub const ALIVE_FOR: Duration = Duration::from_secs(180);
/// A node judges the quorum only after it has listened this long.
pub const WARMUP: Duration = Duration::from_secs(240);
pub const MAX_TEXT: usize = 2000;
const MAX_PENDING: usize = 1000;
/// A half-delivered message is dropped after this long.
const PENDING_FOR: Duration = Duration::from_secs(3600);
/// Message ids remembered per group, so a replayed message is not shown twice.
const MAX_DELIVERED: usize = 10_000;
/// How far ahead of this clock a heartbeat's time may be.
const CLOCK_SKEW: u64 = 30;

#[derive(Clone, Debug)]
pub enum Endpoint {
    /// Tor SOCKS proxy (127.0.0.1:9050 for the tor service, :9150 for Tor Browser) and the drop's onion address.
    Tor { socks: String, onion: String },
    /// Plain TCP. Tests and LAN trials only: the server sees your IP.
    Direct(String),
}

impl Endpoint {
    pub fn parse(drop: &str, socks: Option<&str>) -> Result<Endpoint> {
        let host = drop.rsplit_once(':').map_or(drop, |(h, _)| h);
        if host.ends_with(".onion") {
            Ok(Endpoint::Tor { socks: socks.unwrap_or("127.0.0.1:9050").into(), onion: drop.into() })
        } else if socks.is_none() && std::env::var("QUORUM_ALLOW_DIRECT").as_deref() == Ok("1") {
            Ok(Endpoint::Direct(drop.into()))
        } else {
            Err(Error::Send(format!(
                "{drop} is not an .onion address. Quorum only talks through Tor (set QUORUM_ALLOW_DIRECT=1 for a LAN trial)"
            )))
        }
    }

    fn connect(&self) -> Result<TcpStream> {
        let t = Some(Duration::from_secs(60));
        let s = match self {
            Endpoint::Direct(a) => TcpStream::connect(a)?,
            Endpoint::Tor { socks, onion } => {
                let mut s = TcpStream::connect(socks)?;
                s.set_read_timeout(t)?;
                socks5_connect(&mut s, onion)?;
                s
            }
        };
        s.set_read_timeout(t)?;
        s.set_write_timeout(t)?;
        Ok(s)
    }
}

/// SOCKS5, no auth, CONNECT by domain name (ATYP 3) so Tor resolves the onion.
fn socks5_connect(s: &mut TcpStream, target: &str) -> Result<()> {
    let (host, port) = target.rsplit_once(':').ok_or_else(|| Error::Send("drop address needs :port".into()))?;
    let port: u16 = port.parse().map_err(|_| Error::Send("bad port".into()))?;
    s.write_all(&[5, 1, 0])?;
    let mut r = [0u8; 2];
    s.read_exact(&mut r)?;
    if r != [5, 0] {
        return Err(Error::Send("the SOCKS proxy refused (is Tor running?)".into()));
    }
    let mut req = vec![5, 1, 0, 3, host.len() as u8];
    req.extend_from_slice(host.as_bytes());
    req.extend_from_slice(&port.to_be_bytes());
    s.write_all(&req)?;
    let mut head = [0u8; 4];
    s.read_exact(&mut head)?;
    if head[1] != 0 {
        return Err(Error::Send(format!("Tor could not reach the drop (SOCKS error {})", head[1])));
    }
    let skip = match head[3] {
        1 => 4 + 2,
        4 => 16 + 2,
        3 => {
            let mut l = [0u8; 1];
            s.read_exact(&mut l)?;
            l[0] as usize + 2
        }
        _ => return Err(Error::Send("bad SOCKS reply".into())),
    };
    let mut rest = vec![0u8; skip];
    s.read_exact(&mut rest)?;
    Ok(())
}

/// One connection to the drop, for a batch of requests.
pub struct Conn(TcpStream);

impl Conn {
    pub fn open(ep: &Endpoint) -> Result<Conn> {
        Ok(Conn(ep.connect()?))
    }

    fn call(&mut self, op: u8, mb: &Mailbox, payload: &[u8]) -> Result<(u8, Vec<u8>)> {
        self.0.write_all(&request(op, mb, payload))?;
        let mut f = vec![0u8; FRAME];
        self.0.read_exact(&mut f)?;
        let n = read_len(&f, 1).min(FRAME - RESP_HEAD);
        Ok((f[0], f[RESP_HEAD..RESP_HEAD + n].to_vec()))
    }

    pub fn put(&mut self, mb: &Mailbox, payload: &[u8]) -> Result<()> {
        match self.call(OP_PUT, mb, payload)?.0 {
            ST_OK => Ok(()),
            s => Err(Error::Send(format!("the drop refused a packet (status {s})"))),
        }
    }

    pub fn get(&mut self, mb: &Mailbox) -> Result<Option<Vec<u8>>> {
        let (st, p) = self.call(OP_GET, mb, b"")?;
        Ok((st == ST_OK).then_some(p))
    }

    /// A request that looks like any other and does nothing.
    pub fn cover(&mut self) -> Result<()> {
        let mut mb = [0u8; 32];
        OsRng.fill_bytes(&mut mb);
        self.call(OP_COVER, &mb, b"").map(|_| ())
    }
}

fn now() -> u64 {
    SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_secs()).unwrap_or(0)
}

fn alive_body(group: &str, epoch: u64, from: &str, at: u64, seq: u64, key: &EncPublic) -> Vec<u8> {
    let k = crate::crypto::sha256_hex(&key.binding());
    format!("quorum/alive/v2|{group}|{epoch}|{from}|{at}|{seq}|{k}").into_bytes()
}

/// Rotating keys: a new one every day, old ones destroyed three days after.
pub const ROTATE_EVERY: u64 = 24 * 3600;
pub const KEY_GRACE: u64 = 72 * 3600;

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Event {
    Message { group: String, from: String, text: String },
    Relayed { group: String, for_member: String },
    Killed { group: String, by: String },
    Frozen { group: String, online: usize },
    Rejected(String),
}

pub struct Node {
    pub endpoint: Endpoint,
    /// The YubiKey, so a kill order that arrives over the network also reprograms it.
    pub factor: Option<Box<dyn crate::factor::SecondFactor + Send>>,
    started: Instant,
    seen: HashMap<(String, String), u64>,
    collectors: HashMap<String, (Instant, Collector)>,
    /// Seconds between rotating keys, and how long a retired key is kept.
    pub rotate_every: u64,
    pub key_grace: u64,
}

impl Node {
    pub fn new(endpoint: Endpoint) -> Node {
        Node {
            endpoint,
            factor: None,
            started: Instant::now(),
            seen: HashMap::new(),
            collectors: HashMap::new(),
            rotate_every: ROTATE_EVERY,
            key_grace: KEY_GRACE,
        }
    }

    /// For tests: pretend the node has been listening long enough to judge the quorum.
    pub fn skip_warmup(&mut self) {
        self.started = Instant::now() - WARMUP - Duration::from_secs(1);
    }

    pub fn online(&self, v: &Vault, group: &str) -> BTreeSet<String> {
        let t = now();
        let mut s: BTreeSet<String> = self
            .seen
            .iter()
            .filter(|((g, _), at)| g == group && t.saturating_sub(**at) <= ALIVE_FOR.as_secs())
            .map(|((_, m), _)| m.clone())
            .collect();
        s.insert(v.state.member.clone());
        s
    }

    fn put_to(&self, c: &mut Conn, r: &Roster, member: &str, w: &Wire) -> Result<()> {
        let m = r.members.get(member).ok_or_else(|| Error::Send(format!("{member} not in roster")))?;
        c.put(&wire::mailbox_of(r, member)?, &wire::pack(&m.enc_pub, w)?)
    }

    /// Tell every other member of every group that this member is here.
    /// One connection per group, so the server cannot link a member's groups
    /// by connection. A full or failing mailbox does not stop the others.
    pub fn heartbeat(&mut self, v: &Vault) -> Result<()> {
        let me = v.state.member.clone();
        let (mut sent, mut last_err) = (0, None);
        for (gid, g) in &v.state.groups {
            let Some(r) = g.sealing_roster() else { continue };
            let r = &r;
            if !r.members.contains_key(&me) {
                continue;
            }
            let at = now();
            let tok = g.token();
            let (seq, key) = (g.ring.seq, tok.enc_public()?);
            let sig = tok.sign(&alive_body(gid, r.epoch, &me, at, seq, &key))?;
            let w = Wire::Alive { group: gid.clone(), epoch: r.epoch, from: me.clone(), at, seq, key, sig: hex::encode(sig) };
            let mut c = match Conn::open(&self.endpoint) {
                Ok(c) => c,
                Err(e) => {
                    last_err = Some(e);
                    continue;
                }
            };
            for m in r.members.keys().filter(|m| **m != me) {
                match self.put_to(&mut c, r, m, &w) {
                    Ok(()) => sent += 1,
                    Err(e) => last_err = Some(e),
                }
            }
            let _ = c.cover();
        }
        match last_err {
            Some(e) if sent == 0 => Err(e),
            _ => Ok(()),
        }
    }

    /// Send every kill order this member signed that has not reached the
    /// server yet. Called by `sync`, so an order made offline goes out later.
    pub fn flush_kills(&mut self, v: &mut Vault) -> Result<usize> {
        if v.state.pending_kills.is_empty() {
            return Ok(0);
        }
        let me = v.state.member.clone();
        let mut left = Vec::new();
        let mut sent = 0;
        for (order, roster) in std::mem::take(&mut v.state.pending_kills) {
            match self.broadcast_kill(&order, &roster, &me) {
                Ok(()) => sent += 1,
                Err(_) => left.push((order, roster)),
            }
        }
        v.state.pending_kills = left;
        v.save()?;
        Ok(sent)
    }

    pub fn send(&mut self, v: &Vault, group: &str, to: &str, text: &str) -> Result<String> {
        if text.len() > MAX_TEXT {
            return Err(Error::Send(format!("messages are limited to {MAX_TEXT} bytes for now")));
        }
        let me = v.state.member.clone();
        let g = v.group(group)?;
        g.state.check_can_send(&me)?;
        let r = &sealing(g)?;
        let tok = g.token();
        let out = message::send(&tok, &me, r, to, &self.online(v, group), text.as_bytes())?;
        let mut c = Conn::open(&self.endpoint)?;
        for s in &out.shares {
            let w = Wire::Share { relay: s.relay.clone(), header: hex::encode(&s.header), sig: hex::encode(&s.sig), blob: hex::encode(&s.blob) };
            self.put_to(&mut c, r, &s.relay, &w)?;
        }
        for ch in &out.chunks {
            let w = Wire::Chunk { id: ch.id.clone(), to: ch.to.clone(), index: ch.index, data: hex::encode(&ch.data) };
            self.put_to(&mut c, r, &ch.relay, &w)?;
        }
        self.put_to(&mut c, r, to, &Wire::Pad)?;
        Ok(out.id)
    }

    /// Send a kill order to every member of the roster the group had.
    pub fn broadcast_kill(&mut self, order: &KillOrder, r: &Roster, me: &str) -> Result<()> {
        let mut c = Conn::open(&self.endpoint)?;
        for m in r.members.keys().filter(|m| *m != me) {
            self.put_to(&mut c, r, m, &Wire::Kill(order.clone()))?;
        }
        Ok(())
    }

    /// Fetch and handle everything waiting in this member's mailboxes.
    pub fn sync(&mut self, v: &mut Vault) -> Result<Vec<Event>> {
        let mut events = Vec::new();
        let _ = self.flush_kills(v);
        self.collectors.retain(|_, (born, _)| born.elapsed() < PENDING_FOR);
        let me = v.state.member.clone();
        let gids: Vec<String> = v.state.groups.keys().cloned().collect();
        let mut dirty = false;
        for gid in gids {
            let Some(g) = v.state.groups.get(&gid) else { continue };
            let Some(r) = g.state.roster.clone() else { continue };
            let Some(m) = r.members.get(&me) else { continue };
            let mb = wire::mailbox(&gid, r.epoch, &m.sign_pub);
            let tok = g.token();
            // One connection per group, as in heartbeat.
            let mut c = Conn::open(&self.endpoint)?;
            for _ in 0..500 {
                let Some(p) = c.get(&mb)? else { break };
                let w = match wire::unpack(&tok, &p) {
                    Ok(w) => w,
                    Err(e) => {
                        events.push(Event::Rejected(e.to_string()));
                        continue;
                    }
                };
                match self.handle(v, &mut c, &gid, &r, &tok, w) {
                    Ok(Some(e)) => {
                        dirty = true;
                        let killed = matches!(e, Event::Killed { .. });
                        events.push(e);
                        if killed {
                            break;
                        }
                    }
                    // A heartbeat may have brought a newer key to remember.
                    Ok(None) => dirty = true,
                    Err(e) => events.push(Event::Rejected(e.to_string())),
                }
            }
            let _ = c.cover();
            // After the mailbox is read, so packets sealed to the old key that
            // were waiting in it have been opened first.
            let (every, grace) = (self.rotate_every, self.key_grace);
            if let Some(g) = v.state.groups.get_mut(&gid) {
                if g.state.roster.as_ref().is_some_and(|r| r.members.contains_key(&me)) && g.rotate_keys(now(), every, grace) {
                    dirty = true;
                }
            }
            // The quorum rule: too few members heard from, after warming up, freezes the epoch.
            if self.started.elapsed() >= WARMUP {
                let online = self.online(v, &gid);
                if let Some(g) = v.state.groups.get_mut(&gid) {
                    if g.state.observe(&online) {
                        dirty = true;
                        events.push(Event::Frozen { group: gid.clone(), online: online.len() });
                    }
                }
            }
        }
        if dirty {
            v.save()?;
        }
        Ok(events)
    }

    fn handle(&mut self, v: &mut Vault, c: &mut Conn, gid: &str, r: &Roster, tok: &SoftToken, w: Wire) -> Result<Option<Event>> {
        let me = v.state.member.clone();
        let frozen = v.group(gid)?.state.frozen;
        let unhex = |s: &str| hex::decode(s).map_err(|_| Error::Rejected("bad hex".into()));
        match w {
            Wire::Alive { group, epoch, from, at, seq, key, sig } => {
                let m = r.members.get(&from).ok_or_else(|| Error::Rejected("heartbeat from a non-member".into()))?;
                if from == me
                    || group != gid
                    || epoch != r.epoch
                    || !verify(&m.sign_pub, &unhex(&sig)?, &alive_body(&group, epoch, &from, at, seq, &key))
                {
                    return Err(Error::Rejected(format!("bad heartbeat from {from}")));
                }
                let t = now();
                if at > t + CLOCK_SKEW {
                    return Err(Error::Rejected(format!("heartbeat from {from} dated in the future")));
                }
                // A newer rotating key counts even from an old heartbeat: the
                // number only goes up, so a replay cannot bring back an old key.
                let ring = &mut v.group_mut(gid)?.ring;
                if seq > ring.peers.get(&from).map_or(0, |p| p.0) {
                    ring.peers.insert(from.clone(), (seq, key));
                }
                if t - at > ALIVE_FOR.as_secs() {
                    return Err(Error::Rejected(format!("stale heartbeat from {from}")));
                }
                let e = self.seen.entry((group, from)).or_insert(0);
                *e = (*e).max(at);
                Ok(None)
            }
            Wire::Share { relay, header, sig, blob } => {
                let s = ShareOut { relay, header: unhex(&header)?, sig: unhex(&sig)?, blob: unhex(&blob)? };
                let sr = sealing(v.group(gid)?)?;
                let r = &sr;
                let f = message::relay(tok, &me, r, frozen, &s)?;
                let h = message::check_header(r, frozen, &f.header, &f.sig)?;
                let w = Wire::Fwd {
                    relay: f.relay,
                    header: hex::encode(&f.header),
                    sig: hex::encode(&f.sig),
                    blob: hex::encode(&f.blob),
                    relay_sig: hex::encode(&f.relay_sig),
                };
                self.put_to(c, r, &h.to, &w)?;
                Ok(Some(Event::Relayed { group: gid.into(), for_member: h.to }))
            }
            Wire::Chunk { id, to, index, data } => {
                if !r.members.contains_key(&to) {
                    return Err(Error::Rejected("chunk for a non-member".into()));
                }
                let r = &sealing(v.group(gid)?)?;
                self.put_to(c, r, &to, &Wire::ChunkFwd { id, index, data })?;
                Ok(None)
            }
            Wire::Fwd { relay, header, sig, blob, relay_sig } => {
                let f = Forwarded { relay, header: unhex(&header)?, sig: unhex(&sig)?, blob: unhex(&blob)?, relay_sig: unhex(&relay_sig)? };
                let h = message::check_header(r, frozen, &f.header, &f.sig)?;
                if v.group(gid)?.delivered.contains(&h.id) {
                    return Ok(None); // a replay
                }
                self.collector(&h.id)?.add_share(tok, &me, r, frozen, &f)?;
                self.try_open(v, gid, tok, &h.id, r.epoch)
            }
            Wire::ChunkFwd { id, index, data } => {
                if v.group(gid)?.delivered.contains(&id) {
                    return Ok(None);
                }
                let data = unhex(&data)?;
                self.collector(&id)?.add_chunk(index, data);
                self.try_open(v, gid, tok, &id, r.epoch)
            }
            Wire::Pad => Ok(None),
            Wire::Kill(order) => {
                let by = order.from.clone();
                if v.apply_kill(&order, self.factor.as_deref().map(|f| f as &dyn crate::factor::SecondFactor))? {
                    self.collectors.clear();
                    Ok(Some(Event::Killed { group: order.group, by }))
                } else {
                    Ok(None)
                }
            }
        }
    }

    fn collector(&mut self, id: &str) -> Result<&mut Collector> {
        if self.collectors.len() >= MAX_PENDING && !self.collectors.contains_key(id) {
            return Err(Error::Rejected("too many half-delivered messages".into()));
        }
        Ok(&mut self.collectors.entry(id.to_string()).or_insert_with(|| (Instant::now(), Collector::default())).1)
    }

    fn try_open(&mut self, v: &mut Vault, gid: &str, tok: &SoftToken, id: &str, epoch: u64) -> Result<Option<Event>> {
        let Some((_, col)) = self.collectors.get_mut(id) else { return Ok(None) };
        let Some(text) = col.try_open(tok)? else { return Ok(None) };
        let Some(sender) = col.sender().map(str::to_string) else { return Ok(None) };
        self.collectors.remove(id);
        let text = String::from_utf8_lossy(&text).into_owned();
        let g = v.group_mut(gid)?;
        g.delivered.push(id.to_string());
        if g.delivered.len() > MAX_DELIVERED {
            g.delivered.remove(0);
        }
        g.inbox.push(Received { from: sender.clone(), epoch, text: text.clone() });
        Ok(Some(Event::Message { group: gid.into(), from: sender, text }))
    }
}

fn sealing(g: &GroupEntry) -> Result<Roster> {
    g.sealing_roster().ok_or_else(|| Error::Send("the group has no roster yet".into()))
}

/// Members of each group this stick knows, for display.
pub fn summary(v: &Vault) -> BTreeMap<String, usize> {
    v.state.groups.iter().filter_map(|(g, e)| e.state.roster.as_ref().map(|r| (g.clone(), r.members.len()))).collect()
}
