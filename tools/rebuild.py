"""Rebuild and validate the Fujian playback application entirely offline."""
import argparse
from pathlib import Path
import subprocess
import sys

root = Path(__file__).resolve().parents[1]
parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("--check",action="store_true",help="Compare archived outputs without changing files")
args = parser.parse_args()
if sys.version_info < (3,10):
    raise SystemExit("Python 3.10+ required")
for step in ("build_schedule", "transit", "platform_model", "yard_layouts", "build_replay"):
    print(">>",step,flush=True)
    command = [sys.executable, "-B", "-X", "utf8", str(root/"tools"/(step+".py"))]
    if args.check:
        command.append("--check")
    subprocess.run(command, cwd=root, check=True)
print("Verified" if args.check else "Rebuilt", "all three editions")

