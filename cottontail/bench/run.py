#!/usr/bin/env python3
"""Peak memory and CPU time of the programs in bench/programs, for several JavaScript programs.

usage: run.py [-n RUNS] [-p PROGRAM,..] [--json FILE] NAME=COMMAND ...
  COMMAND is a program and its options; the script file is added at the end.
  run.py cottontail=out/cottontail zig=/path/to/zig-out/bin/cottontail

Every run is one process, and the candidates take turns, starting with another one each round, so
that other work on the machine hits all of them. CPU is user and system time of the child from its
rusage, in microseconds: the least and the median are shown. `peak` is the median of the largest
physical footprint (what `/usr/bin/time -l` calls "peak memory footprint"). `Minstr` is the median of
the instructions retired, in millions, which other work hardly changes. macOS only.
"""
import argparse, ctypes, json, os, shlex, statistics as st, sys, tempfile

HERE = os.path.dirname(os.path.abspath(__file__))
PROGRAMS = ["empty", "loop", "fib", "objects", "json", "ipc"]


class Rusage4(ctypes.Structure):
    """rusage_info_v4 of <sys/resource.h>."""
    _fields_ = [("uuid", ctypes.c_uint8 * 16)] + [(n, ctypes.c_uint64) for n in (
        "user system idle_wkups intr_wkups pageins wired resident footprint start exit c_user c_system "
        "c_idle_wkups c_intr_wkups c_pageins c_elapsed read written qos_default qos_maint qos_bg qos_util "
        "qos_legacy qos_init qos_inter billed serviced logical_writes max_footprint instructions cycles "
        "billed_energy serviced_energy interval_max_footprint runnable").split()]


libproc = ctypes.CDLL("/usr/lib/libproc.dylib", use_errno=True)


def once(cmd, out):
    out.seek(0)
    out.truncate()
    pid = os.posix_spawn(cmd[0], cmd, {"PATH": "/usr/bin:/bin"}, file_actions=[
        (os.POSIX_SPAWN_OPEN, 0, "/dev/null", os.O_RDONLY, 0), (os.POSIX_SPAWN_DUP2, out.fileno(), 1), (os.POSIX_SPAWN_DUP2, out.fileno(), 2)])
    # Leaves the child a zombie, so that its numbers can still be read.
    os.waitid(os.P_PID, pid, os.WEXITED | os.WNOWAIT)
    ri = Rusage4()
    if libproc.proc_pid_rusage(pid, 4, ctypes.byref(ri)) != 0:
        sys.exit("proc_pid_rusage: " + os.strerror(ctypes.get_errno()))
    _, status, ru = os.wait4(pid, 0)
    out.seek(0)
    return {"cpu": (ru.ru_utime + ru.ru_stime) * 1e3, "peak": ri.max_footprint / 1048576,
            "minstr": ri.instructions / 1e6, "status": os.waitstatus_to_exitcode(status), "out": out.read().decode(errors="replace").strip()}


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("-n", type=int, default=9)
    ap.add_argument("-p", default=",".join(PROGRAMS))
    ap.add_argument("--json")
    ap.add_argument("candidate", nargs="+")
    a = ap.parse_args()
    names, cmds = [], []
    for c in a.candidate:
        name, cmd = c.split("=", 1)
        cmd = shlex.split(cmd)
        cmd[0] = os.path.abspath(cmd[0])
        names.append(name)
        cmds.append(cmd)
    print(f"load {os.getloadavg()[0]:.0f}, {a.n} runs each")
    print(f"{'program':9}{'candidate':14}{'cpu min':>9}{'median':>9} ms{'Minstr':>9}{'peak':>9} MB")
    rows, bad = [], False
    with tempfile.TemporaryFile() as out:
        for p in a.p.split(","):
            script = os.path.join(HERE, "programs", p + ".js")
            runs = [[] for _ in cmds]
            for i in range(a.n):
                for k in range(len(cmds)):
                    j = (i + k) % len(cmds)
                    runs[j].append(once(cmds[j] + [script], out))
            for name, r in zip(names, runs):
                row = {"program": p, "candidate": name, "cpu_min": min(x["cpu"] for x in r)}
                for f in ("cpu", "minstr", "peak"):
                    row[f] = st.median(x[f] for x in r)
                same = all(x["status"] == 0 and x["out"] == runs[0][0]["out"] for x in r)
                bad |= not same
                note = "" if same else f"  WRONG: {r[0]['status']} {r[0]['out'][:80]!r}"
                rows.append(row)
                print(f"{p:9}{name:14}{row['cpu_min']:9.2f}{row['cpu']:9.2f}   {row['minstr']:9.1f}{row['peak']:9.2f}   {note}", flush=True)
    if a.json:
        with open(a.json, "w") as f:
            json.dump(rows, f, indent=1)
    sys.exit(bad)


main()
