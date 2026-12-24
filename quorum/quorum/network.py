"""The wire and the ceremonies.

Network is an in-process message bus: deliver() queues a packet, run()
hands them out. A packet for a computer whose token is unplugged is
dropped, as it would be for a computer that is switched off.

form_group() and rekey() are the two ceremonies that write a roster.
"""

from collections import deque

from .roster import Member, Roster
from .node import QuorumLost


class Network:
    def __init__(self, log=None):
        self.nodes = {}
        self.queue = deque()
        self.history: list[Roster] = []
        self.dropped = 0
        self._log = log

    def log(self, kind: str, text: str) -> None:
        if self._log:
            self._log(kind, text)

    def add(self, node) -> None:
        self.nodes[node.id] = node

    def online_ids(self) -> set[str]:
        return {i for i, n in self.nodes.items() if n.online}

    def deliver(self, src: str, dst: str, packet: dict) -> None:
        self.queue.append((src, dst, packet))

    def run(self) -> None:
        while self.queue:
            src, dst, p = self.queue.popleft()
            node = self.nodes.get(dst)
            if node is None or not node.online:
                self.dropped += 1
                self.log("drop", f"{p['type']} {src} -> {dst} dropped: {dst} has no token connected")
                continue
            node.handle(src, p)

    def heartbeat(self) -> None:
        online = self.online_ids()
        for i in sorted(online):
            self.nodes[i].observe(online, self.history)

    def current(self) -> Roster | None:
        return self.history[-1] if self.history else None


def form_group(net: Network, ids: list[str], group: str, threshold: int) -> Roster:
    """Epoch 1. Every device signs; the fingerprint is compared out of band, once."""
    nodes = [net.nodes[i] for i in ids]
    roster = Roster(group, 1, threshold,
                    {n.id: Member(n.id, n.token.sign_public(), n.token.enc_public()) for n in nodes})
    for n in nodes:
        roster.signatures[n.id] = n.token.sign(roster.body())
    for n in nodes:
        n.install([roster])
    net.history.append(roster)
    net.log("roster", f"epoch 1 formed: {len(nodes)} members, threshold {threshold}, "
                      f"fingerprint {roster.fingerprint()}")
    return roster


def rekey(net: Network) -> Roster:
    """Every connected token gets a new encryption key; the old ones are overwritten.

    Members whose token is not connected are left out of the new epoch and
    rejoin at the next rekey. Needs `threshold` members of the current epoch.
    """
    old = net.current()
    online = net.online_ids()
    present = [net.nodes[i] for i in sorted(online)]
    carried = [n for n in present if n.id in old.members]
    if len(carried) < old.threshold:
        raise QuorumLost(f"rekey needs {old.threshold} tokens from epoch {old.epoch}, "
                         f"{len(carried)} connected")
    # A device that was away catches up on the epochs it missed before it takes part.
    for n in present:
        if n.roster is not None and n.roster.epoch < old.epoch:
            n.install([r for r in net.history if r.epoch > n.roster.epoch])
    members = {n.id: Member(n.id, n.token.sign_public(), n.token.rotate()) for n in present}
    roster = Roster(old.group, old.epoch + 1, old.threshold, members)
    for n in present:
        roster.signatures[n.id] = n.token.sign(roster.body())
    roster.verify(old)
    for n in present:
        n.install([roster])
    net.history.append(roster)
    left_out = sorted(set(old.members) - set(members))
    net.log("roster", f"epoch {roster.epoch}: {len(members)} new keys, fingerprint {roster.fingerprint()}"
                      + (f", left out: {' '.join(left_out)}" if left_out else ""))
    return roster
