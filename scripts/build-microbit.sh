#!/bin/sh
# Builds the micro:bit car program (microbit/) into public/microbit/zibrick-car.hex.
# Needs the makecode CLI (microsoft/pxt-mkc, MIT: npm i -g makecode) and the network: the C++ part
# comes ready-made from the MakeCode cloud.
set -e
cd "$(dirname "$0")/../microbit"
${MAKECODE:-makecode} -f size
mkdir -p ../public/microbit
cp built/binary.hex ../public/microbit/zibrick-car.hex
ls -l ../public/microbit/zibrick-car.hex
