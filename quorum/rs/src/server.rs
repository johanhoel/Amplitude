//! The mailbox server ("drop"): stores 16 KiB frames by mailbox id until the
//! owner fetches them. It never holds a key and cannot read anything.
//!
//! Run it behind a Tor onion service (torrc: `HiddenServiceDir` and
//! `HiddenServicePort 7000 127.0.0.1:7000`) and bind it to 127.0.0.1 only, so
//! it never sees a member's IP address and nobody finds it without the
//! .onion name. Frames live in memory and expire after 14 days.

use std::collections::{HashMap, VecDeque};
use std::io::{Read, Write};
use std::net::{TcpListener, TcpStream};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use crate::wire::{read_len, response, Mailbox, FRAME, MAX_PAYLOAD, OP_COVER, OP_GET, OP_PUT, REQ_HEAD, ST_BAD, ST_EMPTY, ST_FULL, ST_OK};

const TTL: Duration = Duration::from_secs(14 * 24 * 3600);
const PER_MAILBOX: usize = 4096;
const TOTAL: usize = 65536; // 1 GiB of frames

#[derive(Default)]
pub struct Store {
    boxes: HashMap<Mailbox, VecDeque<(Instant, Vec<u8>)>>,
    total: usize,
    pub frames_in: usize,
}

impl Store {
    /// For tests: a copy of every waiting frame, as a server keeping copies would have.
    pub fn copy_all(&self) -> Vec<(Mailbox, Vec<u8>)> {
        self.boxes.iter().flat_map(|(m, q)| q.iter().map(move |(_, f)| (*m, f.clone()))).collect()
    }

    /// For tests: serve old frames again, as a malicious server could.
    pub fn replay(&mut self, frames: Vec<(Mailbox, Vec<u8>)>) {
        for (m, f) in frames {
            self.total += 1;
            self.boxes.entry(m).or_default().push_back((Instant::now(), f));
        }
    }

    /// For tests: every waiting frame has the same length.
    pub fn all_same_size(&self) -> bool {
        self.boxes.values().flatten().all(|(_, p)| p.len() == MAX_PAYLOAD)
    }

    fn expire(&mut self) {
        let now = Instant::now();
        let mut removed = 0;
        self.boxes.retain(|_, q| {
            while q.front().is_some_and(|(t, _)| now.duration_since(*t) > TTL) {
                q.pop_front();
                removed += 1;
            }
            !q.is_empty()
        });
        self.total -= removed;
    }

    pub fn handle(&mut self, req: &[u8]) -> Vec<u8> {
        if req.len() != FRAME {
            return response(ST_BAD, b"");
        }
        let mb: Mailbox = req[1..33].try_into().unwrap();
        let n = read_len(req, 33);
        if n > MAX_PAYLOAD {
            return response(ST_BAD, b"");
        }
        match req[0] {
            OP_PUT => {
                self.expire();
                let q = self.boxes.entry(mb).or_default();
                if q.len() >= PER_MAILBOX || self.total >= TOTAL {
                    return response(ST_FULL, b"");
                }
                q.push_back((Instant::now(), req[REQ_HEAD..REQ_HEAD + n].to_vec()));
                self.total += 1;
                self.frames_in += 1;
                response(ST_OK, b"")
            }
            OP_GET => match self.boxes.get_mut(&mb).and_then(|q| q.pop_front()) {
                Some((_, p)) => {
                    self.total -= 1;
                    response(ST_OK, &p)
                }
                None => response(ST_EMPTY, b""),
            },
            OP_COVER => response(ST_EMPTY, b""),
            _ => response(ST_BAD, b""),
        }
    }
}

fn serve_conn(mut s: TcpStream, store: Arc<Mutex<Store>>) {
    let _ = s.set_read_timeout(Some(Duration::from_secs(120)));
    let mut req = vec![0u8; FRAME];
    while s.read_exact(&mut req).is_ok() {
        let resp = store.lock().unwrap().handle(&req);
        if s.write_all(&resp).is_err() {
            break;
        }
    }
}

/// Serve forever. `store` is shared so tests can look inside.
pub fn serve(listener: TcpListener, store: Arc<Mutex<Store>>) {
    for conn in listener.incoming().flatten() {
        let st = store.clone();
        std::thread::spawn(move || serve_conn(conn, st));
    }
}
