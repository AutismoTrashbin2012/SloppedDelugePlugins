import re

# Schemes libtorrent can announce to.
_TRACKER_RE = re.compile(r'^(udp|https?)://[^\s/?#]+', re.IGNORECASE)


def parse_tracker_list(text):
    """Extract tracker URLs from a tracker list.

    Handles the uTorrent / ngosang format (one per line, blank lines between
    tiers) as well as comma- or space-separated lists. Comment lines starting
    with ``#`` or ``;`` are skipped. Order is kept and duplicates removed.
    """
    text = text.lstrip('﻿')
    trackers = []
    seen = set()
    for line in text.splitlines():
        line = line.strip()
        if not line or line[0] in '#;':
            continue
        for token in re.split(r'[\s,]+', line):
            if _TRACKER_RE.match(token) and token not in seen:
                seen.add(token)
                trackers.append(token)
    return trackers
