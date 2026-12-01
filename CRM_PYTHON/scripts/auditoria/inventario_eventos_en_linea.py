import sys; sys.stdout.reconfigure(encoding="utf-8")
import re, sys, pathlib
base = pathlib.Path(sys.argv[1])
archivos = sys.argv[2:]
pat = re.compile(r"""\bon[a-z]+=(\\?'|\\?"|")""")
for a in archivos:
    t = (base / a).read_text(encoding="utf-8")
    lines = t.split("\n")
    print(f"===== {a}")
    for i, l in enumerate(lines, 1):
        for m in pat.finditer(l):
            print(f"{i}:{m.start()}: {l[max(0, m.start()-40):m.start()+230].strip()}")
