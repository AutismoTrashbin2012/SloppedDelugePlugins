#! /usr/bin/env bash
# Create Python egg for distributing plugin.
# The egg must be built with the same Python 3 minor version that Deluge 2
# runs with (e.g. Ratio-0.2-py3.11.egg for a Deluge using Python 3.11).
PYTHON=${PYTHON:-python3}
"$PYTHON" setup.py bdist_egg
