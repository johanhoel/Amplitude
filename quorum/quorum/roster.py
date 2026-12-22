"""The roster: who is in the group, at which epoch, and their public keys.

A roster is valid when every member in it has signed it. A roster that
follows another (epoch N+1 after N) must also carry signatures from at
least `threshold` members of epoch N, with the same identity keys they had
there. Without that, nobody can slip in a roster of their own.
"""

from dataclasses import dataclass, field

from . import MAX_MEMBERS
from .crypto import canonical, sha256, verify


class RosterError(Exception):
    pass


@dataclass(frozen=True)
class Member:
    node_id: str
    sign_pub: bytes
    enc_pub: bytes


@dataclass
class Roster:
    group: str
    epoch: int
    threshold: int
    members: dict[str, Member]
    signatures: dict[str, bytes] = field(default_factory=dict)

    def body(self) -> bytes:
        return canonical({
            "group": self.group,
            "epoch": self.epoch,
            "threshold": self.threshold,
            "members": {m.node_id: [m.sign_pub.hex(), m.enc_pub.hex()] for m in self.members.values()},
        })

    def fingerprint(self) -> str:
        return sha256(self.body())[:16]

    def verify(self, previous: "Roster | None" = None) -> None:
        if not 1 < self.threshold <= len(self.members) <= MAX_MEMBERS:
            raise RosterError(
                f"epoch {self.epoch}: {len(self.members)} members, threshold {self.threshold}, "
                f"max {MAX_MEMBERS}: need threshold <= members <= max")
        body = self.body()
        for node_id, m in self.members.items():
            sig = self.signatures.get(node_id)
            if sig is None or not verify(m.sign_pub, sig, body):
                raise RosterError(f"epoch {self.epoch}: {node_id} has not signed")
        if previous is None:
            return
        if self.group != previous.group or self.epoch != previous.epoch + 1:
            raise RosterError(f"epoch {self.epoch} does not follow {previous.group}/{previous.epoch}")
        carried = [i for i, m in self.members.items()
                   if i in previous.members and previous.members[i].sign_pub == m.sign_pub]
        if len(carried) < previous.threshold:
            raise RosterError(
                f"epoch {self.epoch} is signed by {len(carried)} members of epoch {previous.epoch}, "
                f"needs {previous.threshold}")
