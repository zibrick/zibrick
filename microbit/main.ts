// ZiBrick car: a micro:bit robot car driven by the ZiBrick app over Bluetooth (UART, no pairing).
// Build: ../scripts/build-microbit.sh (makecode CLI) → public/microbit/zibrick-car.hex
// Chassis facts from the makers' MakeCode extensions and microsoft/microbit-robot (all MIT);
// their extensions can't be used here: they pull in radio / neopixel, which switch Bluetooth off.
//
// Protocol: one command per line ("\n"), each write up to 20 bytes:
//   C <id>         chassis: 1 Elecfreaks Cutebot, 2 DFRobot Maqueen (Lite), 3 DFRobot Maqueen Plus V2, 4 Yahboom Tiny:bit
//   M <l> <r>      motors −100..100 (stop when no M comes for 1 s while moving: a lost phone stops the car)
//   S              stop
//   L <r> <g> <b>  lights
//   T <hz> <ms>    a tone
//   D              → "D <cm>"   ultrasonic distance (300 = nothing)
//   N              → "N <l> <r>" line sensors, 1 = sees the dark line
//   I <text>       show text on the screen
//   V              → "V 1"      program version
// It sends "B <buttons>" (1 = A, 2 = B) when a button changes.
let chassis = 0
let strip: Buffer = null
let stripPin = DigitalPin.P15
let moving = false
let lastDrive = 0

function i2c(addr: number, bytes: number[]) {
    pins.i2cWriteBuffer(addr, Buffer.fromArray(bytes))
}
function drive(l: number, r: number) {
    l = Math.clamp(-100, 100, l); r = Math.clamp(-100, 100, r)
    moving = l != 0 || r != 0
    lastDrive = control.millis()
    if (chassis == 1) {
        i2c(0x10, [0x01, l >= 0 ? 0x02 : 0x01, Math.abs(l), 0])
        i2c(0x10, [0x02, r >= 0 ? 0x02 : 0x01, Math.abs(r), 0])
    } else if (chassis == 2 || chassis == 3) {
        i2c(0x10, [0x00, l >= 0 ? 0 : 1, Math.round(Math.abs(l) * 255 / 100)])
        i2c(0x10, [0x02, r >= 0 ? 0 : 1, Math.round(Math.abs(r) * 255 / 100)])
    } else if (chassis == 4) {
        const L = Math.round(Math.abs(l) * 255 / 100), R = Math.round(Math.abs(r) * 255 / 100)
        i2c(0x01, [0x02, l > 0 ? L : 0, l < 0 ? L : 0, r > 0 ? R : 0, r < 0 ? R : 0])
    }
}
function sonar(trig: DigitalPin, echo: DigitalPin): number {
    pins.setPull(trig, PinPullMode.PullNone)
    pins.digitalWritePin(trig, 0); control.waitMicros(4)
    pins.digitalWritePin(trig, 1); control.waitMicros(10)
    pins.digitalWritePin(trig, 0)
    const d = pins.pulseIn(echo, PulseValue.High, 300 * 58)
    return d <= 0 ? 300 : Math.idiv(d, 58)
}
function distance(): number {
    if (chassis == 1) return sonar(DigitalPin.P8, DigitalPin.P12)
    if (chassis == 2) return sonar(DigitalPin.P1, DigitalPin.P2)
    if (chassis == 3) return sonar(DigitalPin.P13, DigitalPin.P14)
    if (chassis == 4) return sonar(DigitalPin.P16, DigitalPin.P15)
    return 300
}
// 1 = the sensor sees the dark line. Cutebot and Maqueen pins read 0 on it, Tiny:bit 1,
// Maqueen Plus V2 sets bits 3 (L1) and 1 (R1) of register 0x1D.
function pinLine(pin: DigitalPin, high: boolean): number {
    pins.setPull(pin, PinPullMode.PullNone)
    return (pins.digitalReadPin(pin) == 1) == high ? 1 : 0
}
function line(): string {
    if (chassis == 3) {
        pins.i2cWriteNumber(0x10, 0x1d, NumberFormat.UInt8BE)
        const s = pins.i2cReadNumber(0x10, NumberFormat.UInt8BE, false)
        return ((s >> 3) & 1) + " " + ((s >> 1) & 1)
    }
    if (chassis == 0) return "0 0"
    const high = chassis == 4
    return pinLine(DigitalPin.P13, high) + " " + pinLine(DigitalPin.P14, high)
}
function leds(r: number, g: number, b: number) {
    if (chassis == 1) { i2c(0x10, [0x04, r, g, b]); i2c(0x10, [0x08, r, g, b]) }
    else if (chassis == 3) i2c(0x10, [0x0b, r + g + b > 0 ? 1 : 0, r + g + b > 0 ? 1 : 0])
    else if (chassis == 4) i2c(0x01, [0x01, r, g, b])
    if (strip) {
        for (let i = 0; i + 2 < strip.length; i += 3) { strip[i] = g; strip[i + 1] = r; strip[i + 2] = b }
        light.sendWS2812Buffer(strip, stripPin)
    }
}
function setChassis(id: number) {
    chassis = id
    strip = null
    if (id == 1) { strip = Buffer.create(2 * 3); stripPin = DigitalPin.P15 }
    if (id == 2 || id == 3) { strip = Buffer.create(4 * 3); stripPin = DigitalPin.P15 }
    if (id == 4) { strip = Buffer.create(2 * 3); stripPin = DigitalPin.P12 }
    drive(0, 0)
}
function num(parts: string[], i: number) { return i < parts.length ? parseInt(parts[i]) : 0 }

bluetooth.onBluetoothConnected(() => basic.showIcon(IconNames.Yes))
bluetooth.onBluetoothDisconnected(() => { drive(0, 0); basic.showIcon(IconNames.Asleep) })
bluetooth.startUartService()
basic.showIcon(IconNames.Asleep)

bluetooth.onUartDataReceived(serial.delimiters(Delimiters.NewLine), function () {
    const text = bluetooth.uartReadUntil(serial.delimiters(Delimiters.NewLine))
    const p = text.split(" ")
    const c = p[0]
    if (c == "M") drive(num(p, 1), num(p, 2))
    else if (c == "S") drive(0, 0)
    else if (c == "C") setChassis(num(p, 1))
    else if (c == "L") leds(num(p, 1), num(p, 2), num(p, 3))
    else if (c == "T") music.playTone(num(p, 1), num(p, 2))
    else if (c == "D") bluetooth.uartWriteLine("D " + distance())
    else if (c == "N") bluetooth.uartWriteLine("N " + line())
    else if (c == "I") basic.showString(text.substr(2))
    else if (c == "V") bluetooth.uartWriteLine("V 1")
})
let lastButtons = -1
basic.forever(function () {
    const b = (input.buttonIsPressed(Button.A) ? 1 : 0) + (input.buttonIsPressed(Button.B) ? 2 : 0)
    if (b != lastButtons) { lastButtons = b; bluetooth.uartWriteLine("B " + b) }
    if (moving && control.millis() - lastDrive > 1000) drive(0, 0)
    basic.pause(50)
})
