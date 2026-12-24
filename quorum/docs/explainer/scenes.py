"""The picture book: 13 scenes, each a drawing (SVG) and one or two sentences.

make.py turns these into the PDF (one scene per page, final frame) and the
video (the same scenes animated, with the text read aloud).

Animation classes on an element: pop, fly, drop, fade (in), dim (out), shiver, pulse, float.
Every animation runs *from* something *to* the drawn state, so a page with
the animations switched off shows the finished picture.
"""

INK = "#2d3047"
COLORS = {
    "A": "#ff7a6b", "B": "#4fb3ff", "C": "#ffc145", "D": "#7bd389", "E": "#b388eb",
    "F": "#ff9fcb", "G": "#5ad1c8", "H": "#f5a65b", "I": "#9fb4ff", "J": "#c9e265",
}
IDS = list("ABCDEFGHIJ")


def anim(cls: str, delay: float = 0, extra: str = "") -> str:
    return f'class="a {cls}" style="animation-delay:{delay:.2f}s;{extra}"'


def at(x, y, s=1.0, inner="", cls="", delay=0.0, extra=""):
    a = anim(cls, delay, extra) if cls else ""
    return f'<g transform="translate({x},{y}) scale({s})"><g {a}>{inner}</g></g>'


# ---- the characters and props ----------------------------------------------

def usb(glow=False, color="#ffd23f", old=False):
    body = "#b9b9c3" if old else color
    g = '<circle r="34" fill="#fff6b0" opacity=".85" class="a pulse"/>' if glow else ""
    return (f'{g}<g transform="translate(-20,-12)">'
            f'<rect x="-10" y="5" width="14" height="14" rx="2" fill="#c8ccd6" stroke="{INK}" stroke-width="3"/>'
            f'<rect x="2" y="0" width="38" height="24" rx="6" fill="{body}" stroke="{INK}" stroke-width="4"/>'
            f'<circle cx="16" cy="12" r="4.5" fill="none" stroke="{INK}" stroke-width="3"/>'
            f'<path d="M20 12 H32 M28 12 V17" stroke="{INK}" stroke-width="3" fill="none"/></g>')


def face(kind):
    if kind == "sleep":
        return (f'<path d="M-30 -18 q8 6 16 0 M14 -18 q8 6 16 0" stroke="{INK}" stroke-width="5" fill="none" stroke-linecap="round"/>'
                f'<path d="M-10 12 q10 4 20 0" stroke="{INK}" stroke-width="5" fill="none" stroke-linecap="round"/>')
    if kind == "cold":
        return (f'<circle cx="-22" cy="-16" r="7" fill="{INK}"/><circle cx="22" cy="-16" r="7" fill="{INK}"/>'
                f'<path d="M-22 14 l7 -6 l7 6 l7 -6 l7 6 l7 -6" stroke="{INK}" stroke-width="4" fill="none" stroke-linejoin="round"/>')
    if kind == "sneaky":
        return (f'<path d="M-32 -22 h20 M12 -22 h20" stroke="{INK}" stroke-width="5" stroke-linecap="round"/>'
                f'<circle cx="-18" cy="-15" r="5" fill="{INK}"/><circle cx="26" cy="-15" r="5" fill="{INK}"/>'
                f'<path d="M-16 10 q18 10 30 -6" stroke="{INK}" stroke-width="5" fill="none" stroke-linecap="round"/>')
    if kind == "wow":
        return (f'<circle cx="-22" cy="-16" r="8" fill="{INK}"/><circle cx="22" cy="-16" r="8" fill="{INK}"/>'
                f'<ellipse cx="0" cy="12" rx="9" ry="11" fill="{INK}"/>')
    if kind == "sad":
        return (f'<circle cx="-22" cy="-16" r="7" fill="{INK}"/><circle cx="22" cy="-16" r="7" fill="{INK}"/>'
                f'<path d="M-18 16 q18 -14 36 0" stroke="{INK}" stroke-width="5" fill="none" stroke-linecap="round"/>')
    return (f'<circle cx="-22" cy="-16" r="8" fill="{INK}"/><circle cx="22" cy="-16" r="8" fill="{INK}"/>'
            f'<circle cx="-19" cy="-19" r="2.5" fill="#fff"/><circle cx="25" cy="-19" r="2.5" fill="#fff"/>'
            f'<circle cx="-38" cy="4" r="7" fill="#ffb3b3" opacity=".7"/><circle cx="38" cy="4" r="7" fill="#ffb3b3" opacity=".7"/>'
            f'<path d="M-18 4 q18 20 36 0" stroke="{INK}" stroke-width="5" fill="none" stroke-linecap="round"/>')


def computer(cid, kind="happy", key=True, glow=False, screen="#fff8e7"):
    c = COLORS[cid]
    k = f'<g transform="translate(104,0)">{usb(glow)}</g>' if key else ""
    zz = (f'<text x="70" y="-80" font-size="34" font-weight="700" fill="{INK}" opacity=".7">z</text>'
          f'<text x="94" y="-104" font-size="44" font-weight="700" fill="{INK}" opacity=".7">Z</text>') if kind == "sleep" else ""
    return (f'<rect x="-46" y="78" width="92" height="16" rx="8" fill="{INK}"/>'
            f'<rect x="-14" y="52" width="28" height="30" fill="{INK}"/>'
            f'<rect x="-84" y="-74" width="168" height="130" rx="24" fill="{c}" stroke="{INK}" stroke-width="6"/>'
            f'<rect x="-66" y="-58" width="132" height="94" rx="16" fill="{screen}" stroke="{INK}" stroke-width="3"/>'
            f'{face(kind)}{k}'
            f'<circle cx="-70" cy="-70" r="26" fill="#fff" stroke="{INK}" stroke-width="5"/>'
            f'<text x="-70" y="-59" text-anchor="middle" font-size="32" font-weight="700" fill="{INK}">{cid}</text>{zz}')


def piece(color="#ffc145", label=""):
    d = ("M-35 -35 H-9 a9 9 0 1 1 18 0 H35 V-9 a9 9 0 1 1 0 18 V35 H9 a9 9 0 1 0 -18 0 H-35 V9 "
         "a9 9 0 1 0 0 -18 Z")
    t = (f'<text y="11" text-anchor="middle" font-size="30" font-weight="700" fill="{INK}">{label}</text>'
         if label else "")
    return f'<path d="{d}" fill="{color}" stroke="{INK}" stroke-width="5" stroke-linejoin="round"/>{t}'


def envelope(to, with_piece=False, open_=False):
    c = COLORS[to]
    p = f'<g transform="translate(0,-44) scale(.6)">{piece()}</g>' if with_piece else ""
    flap = (f'<path d="M-58 -34 L0 -78 L58 -34" fill="#fff" stroke="{INK}" stroke-width="5" stroke-linejoin="round"/>'
            if open_ else
            f'<path d="M-58 -34 L0 8 L58 -34" fill="none" stroke="{INK}" stroke-width="5" stroke-linejoin="round"/>')
    return (f'{p if open_ else ""}<rect x="-58" y="-34" width="116" height="76" rx="8" fill="#fff" stroke="{INK}" stroke-width="5"/>'
            f'{flap}{"" if open_ else p}'
            f'<circle cx="38" cy="22" r="17" fill="{c}" stroke="{INK}" stroke-width="4"/>'
            f'<text x="38" y="31" text-anchor="middle" font-size="22" font-weight="700" fill="{INK}">{to}</text>')


def letter():
    return (f'<rect x="-44" y="-56" width="88" height="112" rx="8" fill="#fff" stroke="{INK}" stroke-width="5"/>'
            f'<path d="M0 6 c-30 -22 -14 -44 0 -26 c14 -18 30 4 0 26z" fill="#ff5e7e" stroke="{INK}" stroke-width="4"/>'
            f'<path d="M-26 28 h52 M-26 42 h36" stroke="#c7cad6" stroke-width="5" stroke-linecap="round"/>')


def lock(two_halves=True, opened=False):
    shackle = ("M-30 -20 V-50 a30 30 0 0 1 60 0 V-38" if opened else "M-30 -20 V-50 a30 30 0 0 1 60 0 V-20")
    halves = (f'<path d="M-46 -20 H0 V44 H-46 a10 10 0 0 1 -10 -10 V-10 a10 10 0 0 1 10 -10Z" fill="#ffc145" stroke="{INK}" stroke-width="5"/>'
              f'<path d="M0 -20 H46 a10 10 0 0 1 10 10 V34 a10 10 0 0 1 -10 10 H0Z" fill="{COLORS["B"]}" stroke="{INK}" stroke-width="5"/>'
              f'<g transform="translate(-23,12) scale(.38)">{piece("#fff")}</g>'
              f'<circle cx="25" cy="6" r="8" fill="{INK}"/><path d="M25 8 l-5 18 h10z" fill="{INK}"/>'
              if two_halves else
              f'<rect x="-56" y="-20" width="112" height="64" rx="10" fill="#ffd23f" stroke="{INK}" stroke-width="5"/>'
              f'<circle cy="6" r="9" fill="{INK}"/><path d="M0 8 l-6 20 h12z" fill="{INK}"/>')
    return f'<path d="{shackle}" fill="none" stroke="{INK}" stroke-width="12" stroke-linecap="round"/>{halves}'


def chest(opened=False, with_lock=True, glow=False):
    g = '<circle cy="-60" r="170" fill="#fff6b0" opacity=".8" class="a pulse"/>' if glow else ""
    body = (f'<rect x="-130" y="-40" width="260" height="140" rx="14" fill="#e0904f" stroke="{INK}" stroke-width="6"/>'
            f'<path d="M-130 20 H130" stroke="{INK}" stroke-width="5" opacity=".4"/>')
    if opened:
        # lid tipped back behind the box, the letter rising out of it
        lid = (f'<path d="M-130 -40 L-150 -150 a150 40 0 0 1 300 0 L130 -40 Z" fill="#b8652e" stroke="{INK}" '
               f'stroke-width="6" stroke-linejoin="round"/>'
               f'<path d="M-122 -40 H122" stroke="{INK}" stroke-width="6"/>')
        inside = f'<g transform="translate(0,-90)"><g class="a float">{letter()}</g></g>'
        return f'{g}{lid}{inside}{body}'
    lid = f'<path d="M-130 -40 V-80 a130 60 0 0 1 260 0 V-40 Z" fill="#c9773b" stroke="{INK}" stroke-width="6"/>'
    lk = f'<g transform="translate(0,-10) scale(.9)">{lock()}</g>' if with_lock else ""
    return f'{g}{body}{lid}{lk}'


def bigkey(color="#ffd23f"):
    return (f'<circle cx="-40" r="30" fill="{color}" stroke="{INK}" stroke-width="6"/><circle cx="-40" r="11" fill="#fff" stroke="{INK}" stroke-width="4"/>'
            f'<path d="M-10 -9 H62 V9 H50 V28 H38 V9 H26 V22 H14 V9 H-10 Z" fill="{color}" stroke="{INK}" stroke-width="6" stroke-linejoin="round"/>')


def sparkle(x, y, s=1.0, delay=0.0, color="#ffd23f"):
    star = f'<path d="M0 -30 L8 -8 L30 0 L8 8 L0 30 L-8 8 L-30 0 L-8 -8Z" fill="{color}" stroke="{INK}" stroke-width="3"/>'
    return at(x, y, s, star, "pop", delay)


def text(x, y, s, size=56, color=INK, anchor="middle", weight=700, cls="", delay=0.0):
    a = f' {anim(cls, delay)}' if cls else ""
    return (f'<text x="{x}" y="{y}" text-anchor="{anchor}" font-size="{size}" font-weight="{weight}" '
            f'fill="{color}"{a}>{s}</text>')


def arrow(x1, y1, x2, y2, cls="", delay=0.0, color=INK):
    a = anim(cls, delay) if cls else ""
    return (f'<g {a}><path d="M{x1} {y1} L{x2} {y2}" stroke="{color}" stroke-width="10" stroke-linecap="round" '
            f'stroke-dasharray="4 22"/><circle cx="{x2}" cy="{y2}" r="12" fill="{color}"/></g>')


def bubble(x, y, w, h, s, size=40, delay=0.0):
    return at(x, y, 1, f'<rect x="{-w/2}" y="{-h/2}" width="{w}" height="{h}" rx="30" fill="#fff" stroke="{INK}" stroke-width="5"/>'
                       f'<path d="M{-w/2+50} {h/2-3} l-30 40 l60 -40" fill="#fff" stroke="{INK}" stroke-width="5" stroke-linejoin="round"/>'
                       f'<rect x="{-w/2+20}" y="{h/2-8}" width="80" height="10" fill="#fff"/>'
                       + text(0, size*0.35, s, size), "pop", delay)


def fly(x, y, s, inner, dx, dy, delay):
    """Flies in from (x+dx, y+dy) to (x, y)."""
    # the animation runs inside the scale, so the offset is divided by it
    return at(x, y, s, inner, "fly", delay, f"--fx:{dx / s:.0f}px;--fy:{dy / s:.0f}px")


# ---- the scenes ------------------------------------------------------------

def s_title():
    art = [text(960, 150, "The Secret Club", 120, cls="pop"),
           text(960, 230, "of Ten Computers", 76, "#5b5f7a", cls="pop", delay=.3)]
    for i, cid in enumerate(IDS):
        row, col = divmod(i, 5)
        art.append(at(400 + col * 280, 420 + row * 240, .95, computer(cid), "drop", .6 + i * .15))
    return ("#fff3d6", art,
            "This is the Secret Club. Ten computer friends who send each other secret messages.")


def s_keys():
    art = [at(640, 430, 2.0, computer("A", glow=True), "pop"),
           at(1380, 380, 1, '<circle r="190" fill="#fff6b0" class="a pulse"/>', "pop", .8),
           at(1380, 380, 5.2, usb(), "pop", .9),
           text(1380, 660, "a magic key", 72, cls="pop", delay=1.4),
           text(1380, 720, "(a little USB stick)", 44, "#5b5f7a", cls="pop", delay=1.6),
           arrow(900, 430, 1150, 400, "fade", 1.2),
           sparkle(1180, 210, 1.0, 1.8), sparkle(1600, 240, .8, 2.0), sparkle(1570, 560, .7, 2.2)]
    return ("#e8f6ff", art,
            "Every friend wears a magic key. It is a little USB stick. "
            "Without its magic key, a computer cannot open any secrets.")


def s_wants():
    art = [at(340, 470, 1.7, computer("A"), "pop"),
           at(600, 330, 1.0, letter(), "float", .6),
           bubble(420, 150, 520, 110, "Psst! A secret for B!", 40, .4),
           at(1580, 470, 1.7, computer("B", "wow"), "pop", .3),
           '<path d="M720 470 C900 300 1100 640 1300 470" stroke="#c7cad6" stroke-width="10" '
           'stroke-dasharray="4 24" stroke-linecap="round" fill="none"/>',
           text(1010, 470, "?", 180, "#ff7a6b", cls="pop", delay=1.2)]
    return ("#fff0f3", art,
            "Computer A wants to tell Computer B a secret. "
            "But the message has to travel past all the other friends. How can it stay secret?")


def s_box():
    art = [at(260, 520, 1.1, computer("A"), "pop"),
           fly(960, 470, 2.0, chest(), 0, 0, .3),
           fly(960, 250, .9, letter(), -640, 120, .1),
           text(760, 720, "puzzle half", 46, "#b07d00", cls="pop", delay=1.4),
           text(1180, 720, "B's key half", 46, "#1f7bc0", cls="pop", delay=1.6),
           arrow(820, 680, 900, 560, "fade", 1.5, "#b07d00"),
           arrow(1110, 680, 1020, 560, "fade", 1.7, "#1f7bc0"),
           at(1650, 430, 1.1, computer("B"), "pop", 2.0)]
    return ("#f3ffe8", art,
            "A puts the secret in a box and locks it. "
            "This lock needs two things to open: a puzzle, and B's own magic key.")


def s_split():
    helpers = list("CDEFGHIJ")
    art = [at(260, 400, 1.4, computer("A"), "pop")]
    for i, h in enumerate(helpers):
        x = 620 + i * 168
        art.append(at(x, 650, .72, computer(h), "pop", .2 + i * .08))
        art.append(fly(x, 455, .95, envelope(h, with_piece=True), 260 - x, -55, 1.0 + i * .3))
    return ("#f4efff", art,
            "A breaks the puzzle into pieces. Each helper gets one piece, "
            "in an envelope that only that helper's magic key can open.")


def s_roads():
    art = [at(220, 420, 1.2, computer("A"), "pop"), at(1700, 420, 1.2, computer("B"), "pop"),
           '<path d="M340 380 C600 120 1300 120 1580 380" stroke="#c7cad6" stroke-width="14" fill="none" stroke-linecap="round"/>',
           '<path d="M340 430 H1580" stroke="#c7cad6" stroke-width="14" fill="none" stroke-linecap="round"/>',
           '<path d="M340 480 C600 740 1300 740 1580 480" stroke="#c7cad6" stroke-width="14" fill="none" stroke-linecap="round"/>',
           at(960, 185, .7, computer("C"), "pop", .2), at(960, 430, .7, computer("E"), "pop", .3),
           at(960, 675, .7, computer("G"), "pop", .4)]
    bit = (f'<rect x="-34" y="-28" width="68" height="56" rx="8" fill="#e0904f" stroke="{INK}" stroke-width="5"/>'
           f'<g transform="translate(0,2) scale(.32)">{lock(False)}</g>')
    for i, (x, y) in enumerate([(640, 240), (1290, 240), (660, 430), (1270, 430), (640, 620), (1290, 620)]):
        art.append(fly(x, y, 1.0, bit, 220 - x, 420 - y, .8 + i * .35))
    return ("#eafaf7", art,
            "The locked box is cut into little bits. The bits travel to B along different roads. "
            "They are still locked, so nobody on the way can read them.")


def s_helper():
    art = [at(320, 460, 1.8, computer("C", glow=True), "pop"),
           at(800, 440, 1.3, envelope("C", with_piece=True, open_=True), "pop", .8),
           arrow(910, 440, 1000, 440, "fade", 1.4),
           at(1110, 430, 1.5, piece("#ffc145"), "pop", 1.6),
           bubble(1110, 230, 400, 100, "Just one piece!", 40, 2.0),
           arrow(1210, 440, 1300, 440, "fade", 2.6),
           at(1420, 440, 1.3, envelope("B", with_piece=True), "pop", 2.8),
           arrow(1530, 440, 1620, 440, "fade", 3.2),
           at(1760, 450, .9, computer("B"), "pop", 3.4)]
    return ("#fff8e8", art,
            "Each helper opens its own envelope with its magic key. Inside is just one puzzle piece, "
            "and one piece alone tells you nothing! The helper puts it in a new envelope that only B can open.")


def s_open():
    art = [at(250, 460, 1.4, computer("B", "wow", glow=True), "pop")]
    for i in range(5):
        art.append(fly(560 + i * 78, 440, 1.05, piece(["#ffc145", "#7bd389", "#b388eb", "#ff9fcb", "#5ad1c8"][i], str(i + 1)),
                       -300 + i * 40, -260 + (i % 2) * 520, .4 + i * .45))
    art += [text(1000, 460, "+", 110, cls="pop", delay=2.8),
            at(1150, 450, 1.3, bigkey(COLORS["B"]), "pop", 3.1),
            text(1300, 460, "=", 110, cls="pop", delay=3.6),
            at(1580, 520, 1.25, chest(opened=True, glow=True), "pop", 4.0),
            sparkle(1420, 220, 1, 4.4), sparkle(1760, 260, .8, 4.6), sparkle(1780, 640, .7, 4.8),
            text(1580, 160, "Click!", 80, "#ff7a6b", cls="pop", delay=4.2)]
    return ("#e8f6ff", art,
            "B collects the pieces. With five pieces the puzzle is done! B adds its own magic key, "
            "and click! The box opens, and B reads the secret.")


def s_home():
    art = []
    for i, cid in enumerate(IDS):
        away = cid in "HIJ"
        x = 140 + i * 182
        art.append(at(x, 440, .78, computer(cid, "sleep" if away else "happy", key=not away),
                      "dim" if away else "pop", 1.0 if away else i * .08,
                      "opacity:.45" if away else ""))
    art += [text(960, 200, "7 of 10 friends are here", 64, cls="pop", delay=1.8),
            at(960, 650, 1, f'<circle r="70" fill="#7bd389" stroke="{INK}" stroke-width="6"/>'
                           f'<path d="M-32 2 L-8 26 L34 -22" stroke="#fff" stroke-width="16" fill="none" '
                           f'stroke-linecap="round" stroke-linejoin="round"/>', "pop", 2.3),
            text(960, 780, "Secrets still work!", 50, "#2f8f46", cls="pop", delay=2.6)]
    return ("#f3ffe8", art,
            "Some friends go home and take their magic keys with them. That is okay! "
            "As long as enough friends are still here, secrets still work.")


def s_freeze():
    art = ['<rect width="1920" height="800" fill="#bfe6ff" class="a fade" style="opacity:.55;animation-delay:.6s"/>']
    for i, cid in enumerate(IDS):
        here = cid in "ABCD"
        x = 140 + i * 182
        art.append(at(x, 470, .78, computer(cid, "cold" if here else "sleep", key=here, screen="#e4f6ff" if here else "#fff8e7"),
                      "shiver" if here else "dim", .3, "" if here else "opacity:.3"))
    flake = (f'<g stroke="#fff" stroke-width="14" stroke-linecap="round">'
             + "".join(f'<path d="M0 0 L0 -90 M0 -60 L-20 -80 M0 -60 L20 -80" transform="rotate({a})"/>' for a in range(0, 360, 60))
             + "</g>")
    art += [at(960, 200, 1, f'<g stroke="{INK}" stroke-width="24" stroke-linecap="round" opacity=".25">'
                            + "".join(f'<path d="M0 0 L0 -90" transform="rotate({a})"/>' for a in range(0, 360, 60))
                            + f'</g>{flake}', "pop", 1.0),
            text(960, 690, "FREEZE!", 110, "#1f7bc0", cls="pop", delay=1.5),
            text(960, 760, "Only 4 friends are here. That is not enough.", 44, cls="pop", delay=2.0)]
    return ("#e4f6ff", art,
            "But if fewer than five friends have their magic keys plugged in: freeze! "
            "Everything stops, and the old locks may never be used again.")


def s_newkeys():
    art = []
    for i, cid in enumerate("ABCDEFG"):
        x = 160 + i * 190
        art.append(at(x, 520, .82, computer(cid, key=False), "pop", i * .06))
        art.append(fly(x, 520, .82, f'<g transform="translate(104,0)">{usb(True, "#ffe066")}</g>',
                       0, -420, 1.2 + i * .2))
        art.append(sparkle(x + 110, 380, .5, 2.6 + i * .1))
    can = (f'<path d="M-70 -60 H70 L56 110 H-56 Z" fill="#9aa1b5" stroke="{INK}" stroke-width="6" stroke-linejoin="round"/>'
           f'<rect x="-84" y="-84" width="168" height="26" rx="10" fill="#9aa1b5" stroke="{INK}" stroke-width="6"/>'
           f'<path d="M-30 -30 V80 M0 -30 V80 M30 -30 V80" stroke="{INK}" stroke-width="5" opacity=".4"/>')
    art += [at(1660, 560, 1.1, can, "pop", .3)]
    for i in range(3):
        art.append(fly(1630 + i * 34, 470 - i * 8, 1.4, usb(old=True), -500 + i * 80, -200, .4 + i * .25))
    art += [text(1660, 300, "old keys", 50, "#5b5f7a", cls="pop", delay=1.0),
            text(760, 180, "Brand new magic keys for everyone!", 64, cls="pop", delay=2.2)]
    return ("#fff3d6", art,
            "When friends come back, nobody uses the old keys. Everyone gets a brand new magic key, "
            "and the old keys go in the bin. Friends who were away get theirs next time.")


def s_sneaky():
    art = []
    for i, cid in enumerate("CDEFG"):
        x = 260 + i * 210
        art.append(at(x, 600, .85, computer(cid, "sneaky", key=True), "pop", i * .1))
    for i, c in enumerate(["#ffc145", "#7bd389", "#b388eb", "#ff9fcb", "#5ad1c8"]):
        art.append(fly(520 + i * 78, 280, 1.0, piece(c), -250 + i * 90, 300, .7 + i * .2))
    art += [arrow(940, 280, 1150, 330, "fade", 1.9),
            at(1440, 430, 1.35, chest(), "shiver", 2.2),
            at(1440, 430, 1, f'<g stroke="#e8364f" stroke-width="30" stroke-linecap="round">'
                             f'<path d="M-180 -180 L180 180 M180 -180 L-180 180"/></g>', "pop", 2.6),
            text(1440, 750, "Still locked! B's key is missing.", 48, "#c0233a", cls="pop", delay=3.0)]
    return ("#fff0f3", art,
            "What if some sneaky helpers put their pieces together? The puzzle is done, "
            "but the box stays shut, because the other half of the lock is B's magic key.")


def s_end():
    art = [text(960, 140, "Remember!", 96, cls="pop")]
    for i, c in enumerate(["#ffc145", "#7bd389", "#b388eb", "#ff9fcb", "#5ad1c8"]):
        art.append(at(330 + i * 78, 420, 1.05, piece(c, str(i + 1)), "pop", .4 + i * .15))
    art += [text(330 + 2 * 78, 560, "5 friends", 50, cls="pop", delay=1.2),
            text(820, 440, "+", 110, cls="pop", delay=1.4),
            at(1010, 420, 1.3, bigkey(COLORS["B"]), "pop", 1.6),
            text(1010, 560, "B's key", 50, cls="pop", delay=1.8),
            text(1200, 440, "=", 110, cls="pop", delay=2.0),
            at(1520, 470, 1.15, chest(opened=True, glow=True), "pop", 2.2),
            text(960, 740, "The End", 80, "#ff7a6b", cls="pop", delay=3.0)]
    return ("#f4efff", art,
            "Five friends' puzzle pieces, plus B's magic key, open the secret. Nobody else can. The end!")


SCENES = [s_title, s_keys, s_wants, s_box, s_split, s_roads, s_helper, s_open, s_home,
          s_freeze, s_newkeys, s_sneaky, s_end]
