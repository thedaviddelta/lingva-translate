"""Compare an original EPUB with its Lingva export. Uses only Python's standard library."""
import argparse
from pathlib import Path
import re
from zipfile import ZipFile
from xml.etree import ElementTree as ET
from urllib.parse import unquote
from posixpath import normpath, dirname, join

TAGS = re.compile(r"""<!--[\s\S]*?-->|<!\[CDATA\[[\s\S]*?\]\]>|<\?[\s\S]*?\?>|<(?:[^<>"']|"[^"]*"|'[^']*')*>""")
TYPES = {"application/xhtml+xml", "application/x-dtbncx+xml"}


def xml_bytes(data):
    encoding = "utf-16" if data.startswith((b"\xff\xfe", b"\xfe\xff")) else "utf-8-sig"
    return data.decode(encoding)


def editable_files(archive):
    container = ET.fromstring(archive.read("META-INF/container.xml"))
    for root in container.findall(".//{*}rootfile"):
        package = root.attrib["full-path"]
        yield package
        for item in ET.fromstring(archive.read(package)).findall(".//{*}item"):
            if item.get("media-type") in TYPES:
                href = unquote(item.attrib["href"].split("#")[0].split("?")[0])
                yield normpath(join(dirname(package), href))


def compare(source, target):
    with ZipFile(source) as before, ZipFile(target) as after:
        names = after.namelist()
        if len(set(names)) != len(names) or sorted(names) != sorted(before.namelist()):
            raise ValueError("EPUB entry list changed")
        if not names or names[0] != "mimetype":
            raise ValueError("Missing or misplaced mimetype")
        first = after.getinfo("mimetype")
        if first.compress_type or first.extra or after.read(first) != b"application/epub+zip":
            raise ValueError("Invalid mimetype")
        editable = set(editable_files(before))
        changed = tags = 0
        for name in names:
            src, dst = before.read(name), after.read(name)
            if src == dst:
                continue
            if name not in editable:
                raise ValueError("Resource changed: " + name)
            left, right = TAGS.findall(xml_bytes(src)), TAGS.findall(xml_bytes(dst))
            if left != right:
                raise ValueError("Markup changed: " + name)
            changed += 1
            tags += len(left)
        print(f"{target.name}: {changed} edited files, {len(names)-changed} identical files, {tags} identical markup tokens in edited files")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("original", type=Path)
    parser.add_argument("translated", type=Path)
    args = parser.parse_args()
    compare(args.original, args.translated)
