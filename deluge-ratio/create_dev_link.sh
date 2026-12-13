#! /usr/bin/env bash
# Must be called from project root directory.
# Use the same Python 3 version that Deluge 2 runs with.
set -e
PYTHON=${PYTHON:-python3}
mkdir -p temp
export PYTHONPATH=./temp
"$PYTHON" setup.py build develop --install-dir ./temp
mkdir -p "$HOME/.config/deluge/plugins"
cp ./temp/Ratio.egg-link "$HOME/.config/deluge/plugins"
rm -fr ./temp
