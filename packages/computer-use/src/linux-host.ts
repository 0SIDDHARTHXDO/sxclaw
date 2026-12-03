/**
 * Linux desktop host (Phase 16) — AT-SPI in place of UIA.
 *
 * The Linux accessibility surface is AT-SPI2, reached over D-Bus. The Python
 * `pyatspi` binding is the standard client, so this host runs a small Python
 * program speaking the same JSON-line protocol as the Windows and macOS hosts.
 *
 * Input injection deliberately does NOT use AT-SPI. AT-SPI's action interface
 * can only "activate" elements it exposes, which covers a minority of real
 * applications and silently does nothing on the rest. The reliable primitive is
 * XTest, through `xdotool`, which injects at the X server level the way the
 * Windows host uses SendInput. Touch typing and clicks go through xdotool;
 * everything observational goes through AT-SPI.
 *
 * Two honest limitations, stated rather than papered over:
 *
 *   - XTest is X11. A Wayland session has no equivalent that a normal client
 *     may call, so on Wayland input injection is unavailable and the host says
 *     so instead of silently failing to move the pointer.
 *   - AT-SPI only sees applications that have enabled accessibility. Many GTK
 *     and Qt apps need `GTK_MODULES=gail:atk-bridge` or the Qt equivalent,
 *     which this host sets on the child environment. Apps that still expose
 *     nothing produce an empty tree, and the orchestrator is expected to fall
 *     back to coordinates for those, exactly as on Windows.
 *
 * Not verified on real hardware from this environment. The structure, protocol,
 * and refusal behaviour are typechecked; the Python body is UNVERIFIED until it
 * runs on a Linux desktop.
 */

import { LineProcessDesktopHost, type HostLaunch } from './host-process'

/**
 * Python AT-SPI host.
 *
 * Imports are wrapped individually so a machine with AT-SPI but without an
 * optional module still starts and reports precisely which capability is
 * missing, rather than dying with a bare ImportError.
 */
const ATSPI_HOST_SCRIPT = String.raw`
import json
import os
import subprocess
import sys

try:
    import pyatspi
    HAVE_ATSPI = True
    ATSPI_ERROR = None
except Exception as exc:  # noqa: BLE001 - reported honestly, not swallowed
    HAVE_ATSPI = False
    ATSPI_ERROR = str(exc)


def emit(req_id, ok, data=None, error=None):
    sys.stdout.write(json.dumps({"id": req_id, "ok": ok, "data": data, "error": error}) + "\n")
    sys.stdout.flush()


def have_xdotool():
    try:
        subprocess.run(["xdotool", "--version"], capture_output=True, timeout=5)
        return True
    except Exception:
        return False


def is_wayland():
    return os.environ.get("XDG_SESSION_TYPE", "").lower() == "wayland" or bool(os.environ.get("WAYLAND_DISPLAY"))


HAVE_XDOTOOL = have_xdotool()


def rect_of(component):
    try:
        ext = component.get_extents(pyatspi.DESKTOP_COORDS)
        return {"x": int(ext.x), "y": int(ext.y), "width": int(ext.width), "height": int(ext.height)}
    except Exception:
        return {"x": 0, "y": 0, "width": 0, "height": 0}


ELEMENTS = {}
NEXT_ID = [1]


def convert_element(node, owner_name, owner_pid):
    el_id = str(NEXT_ID[0])
    NEXT_ID[0] += 1
    ELEMENTS[el_id] = node
    try:
        role = node.getRoleName() or ""
    except Exception:
        role = ""
    try:
        name = node.name or ""
    except Exception:
        name = ""
    is_password = role in ("password text", "password")
    value = ""
    if not is_password:
        try:
            text = node.queryText()
            value = text.getText(0, min(text.characterCount, 500))
        except Exception:
            value = ""
    try:
        enabled = node.getState().contains(pyatspi.STATE_ENABLED)
    except Exception:
        enabled = True
    try:
        offscreen = node.getState().contains(pyatspi.STATE_SHOWING) is False
    except Exception:
        offscreen = False
    return {
        "id": el_id,
        "name": name,
        "role": role,
        "automationId": "",
        "className": role,
        "hwnd": 0,
        "pid": owner_pid,
        "exe": owner_name,
        "rect": rect_of(node),
        "enabled": bool(enabled),
        "offscreen": bool(offscreen),
        "isPassword": bool(is_password),
        "value": value,
    }


def desktop_applications():
    if not HAVE_ATSPI:
        return []
    try:
        desktop = pyatspi.Registry.getDesktop(0)
    except Exception:
        return []
    apps = []
    for app in desktop:
        if app is None:
            continue
        try:
            apps.append(app)
        except Exception:
            continue
    return apps


def find_elements(query):
    results = []
    q = (query or "").lower()
    for app in desktop_applications():
        if len(results) >= 40:
            break
        try:
            app_name = app.name or ""
        except Exception:
            app_name = ""
        try:
            app_pid = int(app.getApplication().id) if hasattr(app, "getApplication") else 0
        except Exception:
            app_pid = 0
        stack = [app]
        while stack and len(results) < 40:
            node = stack.pop()
            try:
                row = convert_element(node, app_name, app_pid)
            except Exception:
                continue
            if q:
                blob = (row["name"] + " " + row["role"] + " " + row["value"]).lower()
                if q not in blob:
                    stack.extend(_children(node))
                    continue
            results.append(row)
            stack.extend(_children(node))
    return results


def _children(node):
    try:
        return [child for child in node if child is not None]
    except Exception:
        return []


def xdotool(args):
    return subprocess.run(["xdotool"] + args, capture_output=True, timeout=15)


def require_input():
    """Refuse input injection when the session cannot support it."""
    if is_wayland():
        raise RuntimeError(
            "Input injection is unavailable on a Wayland session: XTest does not exist and "
            "no unprivileged equivalent is permitted. Log in to an X11 session to drive the desktop."
        )
    if not HAVE_XDOTOOL:
        raise RuntimeError("Input injection requires xdotool, which is not installed.")


def run():
    if not HAVE_ATSPI:
        emit("ready", False, None, "The AT-SPI Python binding (pyatspi) is not available: " + str(ATSPI_ERROR))
        return
    emit("ready", True, "ready", None)
    for line in sys.stdin:
        line = line.strip()
        if not line:
            continue
        try:
            req = json.loads(line)
        except Exception:
            continue
        rid = req.get("id")
        try:
            op = req.get("op")
            if op == "ping":
                emit(rid, True, {"pong": True})
            elif op == "emergencyStop":
                # Release anything we may be holding, so an abort never leaves
                # a modifier stuck down.
                for key in ("alt", "ctrl", "shift", "super"):
                    try:
                        xdotool(["keyup", key])
                    except Exception:
                        pass
                emit(rid, True, {"stopped": True})
            elif op == "listWindows":
                windows = []
                for index, app in enumerate(desktop_applications()):
                    try:
                        name = app.name or ""
                    except Exception:
                        name = ""
                    try:
                        pid = int(app.getApplication().id) if hasattr(app, "getApplication") else 0
                    except Exception:
                        pid = 0
                    try:
                        children = _children(app)
                    except Exception:
                        children = []
                    if not children:
                        continue
                    first = children[0]
                    ext = rect_of(first)
                    windows.append({
                        "hwnd": index + 1,
                        "title": name,
                        "className": "AT-SPI",
                        "pid": pid,
                        "exe": name,
                        # Linux has no UIPI equivalent and no reliable way to
                        # read another process's privilege level; reporting
                        # false beats an unverified claim. The ACL still gates
                        # every action independently.
                        "elevated": False,
                        "rect": ext,
                        "visible": True,
                        "cloaked": False,
                    })
                emit(rid, True, windows)
            elif op == "findElements":
                emit(rid, True, find_elements(req.get("query")))
            elif op == "focusedElement":
                # AT-SPI exposes focus only through the event registry, which
                # requires a running main loop. Rather than block the host on a
                # listener it cannot service while idling on stdin, report null
                # and let the safety gate fall back to its text checks. Null is
                # an honest "cannot say", never an assertion of safety.
                emit(rid, True, None)
            elif op == "isLocked":
                # A locked session stops the X server answering; xdotool fails.
                locked = False
                try:
                    probe = xdotool(["getactivewindow"])
                    locked = probe.returncode != 0
                except Exception:
                    locked = True
                emit(rid, True, {"locked": bool(locked)})
            elif op in ("move", "leftClick", "rightClick", "middleClick", "scroll"):
                require_input()
                x = int(req.get("x", 0))
                y = int(req.get("y", 0))
                xdotool(["mousemove", str(x), str(y)])
                if op == "leftClick":
                    xdotool(["click", "--repeat", "2" if req.get("double") else "1", "1"])
                elif op == "rightClick":
                    xdotool(["click", "3"])
                elif op == "middleClick":
                    xdotool(["click", "2"])
                elif op == "scroll":
                    amount = int(req.get("amount", 0))
                    button = "4" if amount > 0 else "5"
                    for _ in range(min(abs(amount) // 120, 20)):
                        xdotool(["click", button])
                elif op == "move":
                    pass
                emit(rid, True, {"ok": True})
            elif op == "typeText":
                require_input()
                xdotool(["type", "--delay", "12", req.get("text", "")])
                emit(rid, True, {"ok": True})
            elif op == "key":
                require_input()
                xdotool(["key", req.get("combo", "")])
                emit(rid, True, {"ok": True})
            elif op == "releaseHeld":
                for key in ("alt", "ctrl", "shift", "super"):
                    try:
                        xdotool(["keyup", key])
                    except Exception:
                        pass
                emit(rid, True, {"ok": True})
            elif op == "clipboardRead":
                text = ""
                for tool in (["xclip", "-selection", "clipboard", "-o"], ["xsel", "--clipboard", "--output"]):
                    try:
                        done = subprocess.run(tool, capture_output=True, timeout=10)
                        if done.returncode == 0:
                            text = done.stdout.decode("utf-8", "replace")
                            break
                    except Exception:
                        continue
                emit(rid, True, {"text": text})
            elif op == "clipboardWrite":
                payload = req.get("text", "").encode("utf-8")
                wrote = False
                for tool in (["xclip", "-selection", "clipboard"], ["xsel", "--clipboard", "--input"]):
                    try:
                        done = subprocess.run(tool, input=payload, capture_output=True, timeout=10)
                        if done.returncode == 0:
                            wrote = True
                            break
                    except Exception:
                        continue
                if not wrote:
                    raise RuntimeError("Clipboard write needs xclip or xsel, and neither is installed.")
                emit(rid, True, {"ok": True})
            elif op == "fileExists":
                emit(rid, True, {"exists": os.path.isfile(req.get("path", ""))})
            elif op == "readFileHead":
                path = req.get("path", "")
                limit = int(req.get("maxBytes", 4096))
                with open(path, "rb") as handle:
                    emit(rid, True, {"text": handle.read(limit).decode("utf-8", "replace")})
            elif op == "readText":
                names = []
                for app in desktop_applications():
                    try:
                        names.append(app.name or "")
                    except Exception:
                        continue
                    if len(names) >= 40:
                        break
                emit(rid, True, {"text": " | ".join(n for n in names if n)})
            else:
                raise RuntimeError("Op " + str(op) + " is not implemented on the Linux host yet.")
        except Exception as exc:  # noqa: BLE001 - surfaced to the caller as a structured error
            emit(rid, False, None, str(exc))


run()
`

/**
 * Linux host.
 *
 * `python3 -c` keeps the script off disk for the same reason the macOS host
 * does. The environment turns on the AT-SPI bridge for GTK and Qt children,
 * because an app that never registered with the bus is invisible rather than
 * merely uncooperative.
 */
export class LinuxDesktopHost extends LineProcessDesktopHost {
  readonly platformName = 'Linux'

  constructor() {
    super(process.platform === 'linux' ? LINUX_LAUNCH : null, unsupportedReasonForLinux())
  }
}

const LINUX_LAUNCH: HostLaunch = {
  command: 'python3',
  args: ['-c', ATSPI_HOST_SCRIPT],
  env: {
    // Without these, GTK and Qt applications never expose an accessibility
    // tree, and the host would report an empty desktop rather than a missing
    // bridge — a misleading silence instead of a diagnosable problem.
    GTK_MODULES: 'gail:atk-bridge',
    QT_ACCESSIBILITY: '1',
    // Keep Python's own output line-buffered so responses are not held back.
    PYTHONUNBUFFERED: '1'
  },
  // AT-SPI's first enumeration walks every registered application and is
  // slower than UIA's, so the request ceiling is higher than the default.
  requestTimeoutMs: 45_000
}

function unsupportedReasonForLinux(): string | null {
  if (process.platform === 'linux') return null
  return `The Linux AT-SPI adapter requires linux; this process is running on ${process.platform}.`
}
