"""Command line: python -m quorum <demo | token init | token show>."""

import argparse
import getpass
import json
import sys

from . import __version__
from .token import FileToken, TokenError


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(prog="quorum", description="Threshold-encrypted messaging, 5 of 10 tokens.")
    ap.add_argument("--version", action="version", version=__version__)
    sub = ap.add_subparsers(dest="cmd", required=True)
    d = sub.add_parser("demo", help="run the ten-computer scenario")
    d.add_argument("--no-color", action="store_true")
    t = sub.add_parser("token", help="manage a USB token")
    tsub = t.add_subparsers(dest="action", required=True)
    ti = tsub.add_parser("init", help="write a new token to a mounted USB stick")
    ti.add_argument("mount", help="where the stick is mounted, e.g. /media/usb or E:\\")
    ti.add_argument("--serial")
    ts = tsub.add_parser("show", help="print a token's public keys")
    ts.add_argument("mount")
    a = ap.parse_args(argv)

    if a.cmd == "demo":
        from .demo import run
        return run(color=False if a.no_color else None)
    try:
        if a.action == "init":
            pin = getpass.getpass("New PIN (6+ characters): ")
            if pin != getpass.getpass("Again: "):
                print("PINs differ", file=sys.stderr)
                return 1
            tok = FileToken.init(a.mount, pin, a.serial)
            print(f"token {tok.serial} written to {tok.path}")
        else:
            meta = json.loads(FileToken(a.mount).path.read_text())
            print(json.dumps({k: meta[k] for k in ("serial", "sign_pub", "enc_pub")}, indent=1))
    except (TokenError, FileNotFoundError) as e:
        print(e, file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
