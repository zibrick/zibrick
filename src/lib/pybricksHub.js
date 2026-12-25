// The Python that runs on a hub with Pybricks (docs.pybricks.com). Kept apart from pybricks.js
// so that scripts/build-pybricks.mjs can compile it without the app around it.
//
// HELPER: the functions. MicroPython on the hub has no __name__ on classes: the hub's class name
// comes from str(type(H)) = "<class 'PrimeHub'>". R(id, f, args…) runs f and prints "@id value"
// (or "@id !error") on its own line. Ports by index: 0 = A … The devices are found on first use
// and remembered. _G[0]: a motor was set going (the watchdog below stops it).
export const HELPER = `from pybricks.hubs import ThisHub
from pybricks.parameters import Port, Stop, Color
from pybricks.pupdevices import Motor, DCMotor, ColorSensor, UltrasonicSensor, ForceSensor, ColorDistanceSensor
H = ThisHub()
_N = str(type(H))
_N = _N[_N.find("'") + 1:_N.rfind("'")] if "'" in _N else _N
_N = _N.split('.')[-1]
_P = [getattr(Port, n) for n in {'PrimeHub': 'ABCDEF', 'InventorHub': 'ABCDEF', 'TechnicHub': 'ABCD', 'MoveHub': 'ABCD'}.get(_N, 'AB') if hasattr(Port, n)]
_D = {}
_G = [False]
_KS = ((Motor, 'motor'), (ColorSensor, 'color'), (UltrasonicSensor, 'distance'), (ForceSensor, 'force'), (ColorDistanceSensor, 'cds'), (DCMotor, 'dc'))
_C = ((Color.BLACK, 1), (Color.BLUE, 2), (Color.GREEN, 3), (Color.YELLOW, 4), (Color.RED, 5), (Color.WHITE, 6))
def _dev(i, fresh=False):
    if not fresh and i in _D:
        return _D[i]
    _D[i] = (None, 'none')
    for c, k in _KS:
        try:
            d = c(_P[i])
            if k == 'color':
                d.detectable_colors([Color.BLACK, Color.BLUE, Color.GREEN, Color.YELLOW, Color.RED, Color.WHITE, Color.NONE])
            _D[i] = (d, k)
            break
        except Exception:
            pass
    return _D[i]
def R(i, f, *a):
    try:
        v = f(*a)
    except Exception as e:
        v = '!' + repr(e)
    print('@' + str(i), v)
def I():
    return '%s %d %d' % (_N, len(_P), 1 if hasattr(H, 'speaker') else 0)
def K(i):
    return _dev(i, True)[1]
def _m(i):
    d, k = _dev(i)
    if k not in ('motor', 'dc'):
        d, k = _dev(i, True)
    return d, k
def M(i, p):
    d, k = _m(i)
    if d is None:
        return 'none'
    if p:
        d.dc(p)
        _G[0] = True
    else:
        d.brake()
def G(i, p, deg):
    d, k = _m(i)
    if k != 'motor':
        return 'none'
    d.run_angle(p * d.control.limits()[0] // 100, deg, Stop.BRAKE, False)
    _G[0] = True
def S(i):
    d, k = _dev(i)
    if k != 'motor':
        return '0 0 0 0'
    try:
        st, ld = (1 if d.stalled() else 0), d.load()
    except Exception:
        st, ld = 0, 0
    return '%d %d %d %d' % (0 if d.done() else 1, d.angle(), st, ld)
def Z(i):
    d, k = _dev(i)
    if k == 'motor':
        d.reset_angle(0)
def X():
    _G[0] = False
    for d, k in _D.values():
        if k in ('motor', 'dc'):
            d.brake()
def V(i, w):
    d, k = _dev(i)
    if d is None or k in ('motor', 'dc'):
        d, k = _dev(i, True)
    if w == 'c' and k in ('color', 'cds'):
        c = d.color()
        for a, b in _C:
            if c == a:
                return b
        return 0
    if w == 'r' and k in ('color', 'cds'):
        return d.reflection()
    if w == 'd' and k == 'distance':
        return d.distance()
    if w == 't' and k == 'force':
        return 1 if d.pressed() else 0
    return 'none'
def B():
    return H.battery.voltage()
def T(f, ms):
    H.speaker.beep(f, ms)
def D(b):
    from pybricks.tools import Matrix
    H.display.icon(Matrix([[100 if b >> (r * 5 + c) & 1 else 0 for c in range(5)] for r in range(5)]))
`;

// LOOP: with HELPER it makes the program ZiBrick downloads to the hub (protocol 1.2+): it says
// hello ("@0 <hub> <ports> <speaker>"), then reads lines "<id> <F> <args…>" from stdin and answers
// as R does. An empty line only says "still here": when the app goes quiet for a second with a
// motor going (the tab closed, Bluetooth gone, the phone asleep) the hub stops its motors itself.
export const LOOP = `from usys import stdin
from uselect import poll
from pybricks.tools import StopWatch
_F = {'I': I, 'K': K, 'M': M, 'G': G, 'S': S, 'Z': Z, 'X': X, 'V': V, 'B': B, 'T': T, 'D': D}
def _arg(x):
    try:
        return int(x)
    except ValueError:
        return x
_q = poll()
_q.register(stdin)
_w = StopWatch()
_t = 0
_b = ''
R(0, I)
while True:
    if _q.poll(10):
        c = stdin.read(1)
        if c == '\\n':
            _t = _w.time()
            p = _b.split()
            _b = ''
            if len(p) >= 2 and p[1] in _F:
                R(int(p[0]), _F[p[1]], *[_arg(x) for x in p[2:]])
        elif c != '\\r':
            _b += c
    elif _G[0] and _w.time() - _t > 1000:
        X()
`;

/** The source of the downloaded program. */
export const PROGRAM_SOURCE = HELPER + LOOP;
