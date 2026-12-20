"""The small plaintext header in front of every page update and snapshot.

The relay never decodes diary content. It only reads this header, so it can refuse data
locked with an old page key (after a friend was removed and the key changed).

    0xE0 <yjs update>                                   not encrypted (pages from before Milestone 4)
    0xE1 <key_version: u32 big-endian> <iv: 12 bytes> <AES-GCM ciphertext of the yjs update>

Snapshots saved before Milestone 4 are raw Yjs bytes with no header at all; those are
accepted only for pages that were never encrypted (key_version 0).
"""

PLAIN = 0xE0
SEALED = 0xE1
_HEADER = 1 + 4 + 12


class BadEnvelope(ValueError):
    pass


def key_version_of(data: bytes) -> int:
    """0 for plaintext, else the page-key version the data was encrypted with."""
    if not data:
        raise BadEnvelope("empty")
    if data[0] == PLAIN:
        return 0
    if data[0] == SEALED:
        if len(data) <= _HEADER:
            raise BadEnvelope("too short")
        return int.from_bytes(data[1:5], "big")
    raise BadEnvelope("unknown format")


def check(data: bytes, page_key_version: int, *, allow_legacy: bool = False) -> None:
    """Raise BadEnvelope unless ``data`` is locked with the page's current key."""
    if allow_legacy and page_key_version == 0 and data and data[0] not in (PLAIN, SEALED):
        return
    if key_version_of(data) != page_key_version:
        raise BadEnvelope("stale key")
