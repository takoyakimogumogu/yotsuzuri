#!/usr/bin/env python3
"""
夜綴り（よつづり）用 辞書ビルドスクリプト

SudachiDict (small_lex.zip, Apache License 2.0)、wordfreq 日本語頻度データ
(large_ja.msgpack.gz, MIT / CC-BY-SA 4.0)、厳選語彙 (data/curated-dict.tsv) から、
日常頻出度付き・誤読/連濁除去済みの 2 層 TSV 辞書を生成します。
  - data/dict-core.tsv : 標準辞書（日常・文芸コア、頻出語中心 約40,000語）
  - data/dict-ext.tsv  : 拡張辞書（追加語彙・専門語・固有名詞 約50,000語）

形式: 表記\t読み(ひらがな)\t品詞(n/v/a/adv)\t語種(w/k/g)\t頻出度(0-99)

使い方:
  python3 scripts/build_dict.py
"""

import argparse
import csv
import gzip
import io
import os
import re
import struct
import sys
import urllib.request
import zipfile
from pathlib import Path

DEFAULT_SUDACHI_URL = (
    "https://d2ej7fkh96fzlu.cloudfront.net/sudachidict-raw/20241021/small_lex.zip"
)
DEFAULT_WORDFREQ_URL = (
    "https://raw.githubusercontent.com/rspeer/wordfreq/master/wordfreq/data/large_ja.msgpack.gz"
)

ROOT_DIR = Path(__file__).resolve().parent.parent
DATA_DIR = ROOT_DIR / "data"
CURATED_PATH = DATA_DIR / "curated-dict.tsv"
CORE_OUT = DATA_DIR / "dict-core.tsv"
EXT_OUT = DATA_DIR / "dict-ext.tsv"

VALID_SURFACE_RE = re.compile(r"^[ぁ-ゖァ-ヺー々〆〇一-龥]+$")
VALID_READING_RE = re.compile(r"^[ぁ-ゖー]+$")
KATAKANA_ONLY_RE = re.compile(r"^[ァ-ヺー]+$")
HIRAGANA_ONLY_RE = re.compile(r"^[ぁ-ゖー]+$")
KANJI_ONLY_RE = re.compile(r"^[々〆〇一-龥]+$")
HAS_HIRAGANA_RE = re.compile(r"[ぁ-ゖ]")
HAS_KATAKANA_RE = re.compile(r"[ァ-ヺ]")
HAS_KANJI_RE = re.compile(r"[一-龥]")
TRAILING_HIRA_RE = re.compile(r"([ぁ-ゖ]+)$")

SMALL_YOON = set("ゃゅょぁぃぅぇぉゎ")

# 連濁・半濁音化マッピング（清音 -> 濁音/半濁音）
RENDAKU_MAP = {
    "か": ("が",), "き": ("ぎ",), "く": ("ぐ",), "け": ("げ",), "こ": ("ご",),
    "さ": ("ざ",), "し": ("じ",), "す": ("ず",), "せ": ("ぜ",), "そ": ("ぞ",),
    "た": ("だ",), "ち": ("ぢ", "じ"), "つ": ("づ", "ず"), "て": ("で",), "と": ("ど",),
    "は": ("ば", "ぱ"), "ひ": ("び", "ぴ"), "ふ": ("ぶ", "ぷ"), "へ": ("べ", "ぺ"), "ほ": ("ぼ", "ぽ"),
}
DAKUON_TO_SEION: dict[str, list[str]] = {}
for seion, dakuons in RENDAKU_MAP.items():
    for d in dakuons:
        DAKUON_TO_SEION.setdefault(d, []).append(seion)


def kata_to_hira(text: str) -> str:
    out = []
    for ch in text:
        code = ord(ch)
        if 0x30A1 <= code <= 0x30F6:
            out.append(chr(code - 0x60))
        elif ch == "ヴ":
            out.append("ゔ")
        else:
            out.append(ch)
    return "".join(out)


def count_morae(hira: str) -> int:
    count = 0
    prev = ""
    for ch in hira:
        if ch in SMALL_YOON and count > 0 and prev not in ("ー", "ん", "っ"):
            pass
        else:
            count += 1
        prev = ch
    return count


def unpack_msgpack(buf: bytes):
    """wordfreq の cB msgpack を Python 標準ライブラリのみで展開する。"""
    pos = 0

    def read():
        nonlocal pos
        b = buf[pos]
        pos += 1
        if b <= 0x7F:
            return b
        if b >= 0xE0:
            return b - 256
        if 0x80 <= b <= 0x8F:
            n = b & 0x0F
            return {read(): read() for _ in range(n)}
        if 0x90 <= b <= 0x9F:
            n = b & 0x0F
            return [read() for _ in range(n)]
        if 0xA0 <= b <= 0xBF:
            n = b & 0x1F
            s = buf[pos : pos + n].decode("utf-8")
            pos += n
            return s
        if b == 0xD9:
            n = buf[pos]
            pos += 1
            s = buf[pos : pos + n].decode("utf-8")
            pos += n
            return s
        if b == 0xDA:
            n = struct.unpack(">H", buf[pos : pos + 2])[0]
            pos += 2
            s = buf[pos : pos + n].decode("utf-8")
            pos += n
            return s
        if b == 0xDC:
            n = struct.unpack(">H", buf[pos : pos + 2])[0]
            pos += 2
            return [read() for _ in range(n)]
        if b == 0xDD:
            n = struct.unpack(">I", buf[pos : pos + 4])[0]
            pos += 4
            return [read() for _ in range(n)]
        raise ValueError(f"Unsupported msgpack byte: {hex(b)} at {pos - 1}")

    return read()


def load_wordfreq(path: Path, url: str) -> dict[str, float]:
    if not path.exists():
        path.parent.mkdir(parents=True, exist_ok=True)
        print(f"Downloading wordfreq Japanese data from {url} ...", file=sys.stderr)
        urllib.request.urlretrieve(url, path)
    raw = gzip.decompress(path.read_bytes())
    cblist = unpack_msgpack(raw)
    freq: dict[str, float] = {}
    for idx, words in enumerate(cblist[1:]):
        zipf = round(9.0 - idx / 100.0, 2)
        for w in words:
            if w not in freq:
                freq[w] = zipf
    return freq


def zipf_to_score(zipf: float) -> int:
    """Zipf (0.0 ~ 8.0) を 0 ~ 99 の整数頻出度スコアに変換。"""
    if zipf <= 0:
        return 0
    return max(1, min(99, int(round(zipf * 10))))


def guess_origin(surface: str, reading: str, pos: str) -> str:
    if KATAKANA_ONLY_RE.match(surface):
        return "g"
    if HAS_KATAKANA_RE.search(surface) and not HAS_KANJI_RE.search(surface):
        return "g"
    if pos in ("v", "a", "adv") and HAS_HIRAGANA_RE.search(surface):
        return "w"
    if HIRAGANA_ONLY_RE.match(surface):
        return "w"
    if KANJI_ONLY_RE.match(surface):
        return "k" if len(surface) >= 2 else "w"
    return "w"


def map_pos(pos1: str, pos2: str, conj_form: str) -> str | None:
    if pos1 == "名詞":
        if pos2 == "普通名詞":
            return "n"
        if pos2 == "固有名詞":
            return "n_proper"
        return None
    if pos1 == "動詞" and pos2 == "一般":
        return "v" if conj_form == "終止形-一般" else None
    if pos1 == "形容詞" and pos2 == "一般":
        return "a" if conj_form == "終止形-一般" else None
    if pos1 == "形状詞" and pos2 == "一般":
        return "a"
    if pos1 == "副詞":
        return "adv"
    return None


def is_reading_plausible(surface: str, reading: str) -> bool:
    """表記と読みの整合性をチェックし、怪しい読み・異表記を弾く。"""
    # 末尾が促音「っ」で終わる不完全な語（例: 「だっ」）を除外
    if reading.endswith("っ") or surface.endswith("っ"):
        return False
    if HIRAGANA_ONLY_RE.match(surface):
        return surface == reading
    if KATAKANA_ONLY_RE.match(surface):
        return kata_to_hira(surface) == reading
    # 送り仮名（表記末尾のひらがな）が読みの末尾と一致すること
    m = TRAILING_HIRA_RE.search(surface)
    if m and not reading.endswith(m.group(1)):
        return False
    # 漢字1文字に対して読みが長すぎる（6音以上）熟字訓・当て字を除外
    if KANJI_ONLY_RE.match(surface) and len(surface) == 1 and count_morae(reading) >= 6:
        return False
    return True


def filter_readings_per_surface(
    records: list[tuple[int, str, str, str, str, bool]],
    wordfreq: dict[str, float],
    curated_readings_by_surface: dict[str, set[str]],
) -> list[tuple[int, str, str, str, str, bool, float]]:
    """
    同一表記の複数読みから、複合語後部用の連濁読み（そら->ぞら, ほし->ぼし 等）や
    方言・訛り（さむい->さみい, ゆるい->ゆりい 等）を除去し、自然な標準読みだけを残す。
    """
    by_surface: dict[str, list[tuple[int, str, str, str, str, bool]]] = {}
    for rec in records:
        by_surface.setdefault(rec[1], []).append(rec)

    cleaned: list[tuple[int, str, str, str, str, bool, float]] = []
    for surface, group in by_surface.items():
        # 読み単体の wordfreq 頻度と Sudachi コストを組み合わせて自然な標準読みを先頭へ
        group.sort(key=lambda x: (-round(wordfreq.get(x[2], 0.0), 1), x[0]))
        readings_set = {r[2] for r in group} | curated_readings_by_surface.get(surface, set())
        best_cost = min(r[0] for r in group)
        best_reading_zipf = max(wordfreq.get(r[2], 0.0) for r in group)
        surface_zipf = wordfreq.get(surface, 0.0)

        kept = []
        for rec in group:
            cost, surf, reading, pos, origin, is_proper = rec

            # 1. 連濁読みの除外: 語頭1文字を清音に戻した読みが同じ表記（厳選辞書含む）に存在するなら連濁形
            if len(reading) >= 2 and reading[0] in DAKUON_TO_SEION:
                is_rendaku = any(
                    (seion + reading[1:]) in readings_set
                    for seion in DAKUON_TO_SEION[reading[0]]
                )
                if is_rendaku:
                    continue

            reading_zipf = wordfreq.get(reading, 0.0)

            # 2. 2つ目以降の読み（異読・訛り・難読）は厳格に絞る
            if len(kept) >= 1 or surface in curated_readings_by_surface:
                if best_reading_zipf >= 2.2 and (best_reading_zipf - reading_zipf) >= 0.8:
                    continue
                if cost - best_cost > 900:
                    continue
                if reading_zipf < 2.8:
                    continue
                if len(kept) >= 2:
                    continue

            # このエントリの頻出度（2つ目の異読は読み単体の頻度を上限にする）
            if len(kept) == 0 and surface not in curated_readings_by_surface:
                eff_zipf = surface_zipf if surface_zipf > 0 else round(reading_zipf * 0.75, 2)
            else:
                eff_zipf = round(min(surface_zipf, reading_zipf), 2)

            kept.append((cost, surf, reading, pos, origin, is_proper, eff_zipf))

        cleaned.extend(kept)
    return cleaned


def load_curated(path: Path, wordfreq: dict[str, float]) -> list[tuple[str, str, str, str, int]]:
    entries = []
    if not path.exists():
        return entries
    with path.open("r", encoding="utf-8") as f:
        for raw_line in f:
            line = raw_line.strip()
            if not line or line.startswith("#"):
                continue
            parts = line.split("\t") if "\t" in line else line.split("|")
            if len(parts) < 2:
                continue
            surface = parts[0].strip()
            reading = kata_to_hira(parts[1].strip())
            pos = parts[2].strip() if len(parts) >= 3 and parts[2].strip() else "n"
            origin = (
                parts[3].strip()
                if len(parts) >= 4 and parts[3].strip()
                else guess_origin(surface, reading, pos)
            )
            if surface and reading:
                z = max(wordfreq.get(surface, 0.0), wordfreq.get(reading, 0.0) * 0.85, 3.0)
                entries.append((surface, reading, pos, origin, zipf_to_score(z)))
    return entries


def ensure_zip(zip_path: Path, url: str) -> Path:
    if zip_path.exists():
        return zip_path
    zip_path.parent.mkdir(parents=True, exist_ok=True)
    print(f"Downloading SudachiDict from {url} ...", file=sys.stderr)
    urllib.request.urlretrieve(url, zip_path)
    return zip_path


def write_tsv(
    path: Path,
    header_comment: str,
    entries: list[tuple[str, str, str, str, int]],
) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open("w", encoding="utf-8", newline="\n") as f:
        f.write(f"# {header_comment}\n")
        f.write("# 表記\t読み\t品詞(n/v/a/adv)\t語種(w/k/g)\t頻出度(0-99)\n")
        for surface, reading, pos, origin, freq_score in entries:
            f.write(f"{surface}\t{reading}\t{pos}\t{origin}\t{freq_score}\n")


def main() -> None:
    parser = argparse.ArgumentParser(
        description="Build yotsuzuri dictionaries with wordfreq Zipf scores and clean readings."
    )
    parser.add_argument(
        "--zip",
        type=Path,
        default=Path("/tmp/sudachi/small_lex.zip"),
        help="Path to SudachiDict small_lex.zip",
    )
    parser.add_argument(
        "--wordfreq",
        type=Path,
        default=Path("/tmp/dict_src/large_ja.msgpack.gz"),
        help="Path to wordfreq large_ja.msgpack.gz",
    )
    parser.add_argument("--url", default=DEFAULT_SUDACHI_URL)
    parser.add_argument("--wordfreq-url", default=DEFAULT_WORDFREQ_URL)
    parser.add_argument("--core-limit", type=int, default=40000)
    parser.add_argument("--ext-limit", type=int, default=50000)
    args = parser.parse_args()

    zip_path = ensure_zip(args.zip, args.url)
    wordfreq = load_wordfreq(args.wordfreq, args.wordfreq_url)
    print(f"Loaded {len(wordfreq):,} wordfreq Japanese entries.", file=sys.stderr)

    curated = load_curated(CURATED_PATH, wordfreq)
    curated_keys = {(s, r) for s, r, _, _, _ in curated}
    curated_readings_by_surface: dict[str, set[str]] = {}
    for s, r, _, _, _ in curated:
        curated_readings_by_surface.setdefault(s, set()).add(r)
    print(f"Loaded {len(curated):,} curated entries.", file=sys.stderr)

    best_by_key: dict[tuple[str, str], tuple[int, str, str, bool]] = {}

    with zipfile.ZipFile(zip_path) as zf:
        csv_name = zf.namelist()[0]
        with zf.open(csv_name) as f:
            reader = csv.reader(io.TextIOWrapper(f, encoding="utf-8"))
            for row in reader:
                if len(row) < 13:
                    continue
                if row[1] == "-1" or row[2] == "-1":
                    continue

                surface = row[0].strip()
                norm_surface = row[12].strip()
                # 正規化表記と異なる当て字・表記ゆれは除外（ただし正規化表記が '*' の場合は許可）
                if norm_surface != "*" and norm_surface != surface:
                    continue

                pos_mapped = map_pos(row[5], row[6], row[10])
                if not pos_mapped:
                    continue
                is_proper = pos_mapped == "n_proper"
                pos = "n" if is_proper else pos_mapped

                if not (1 <= len(surface) <= 10):
                    continue
                if not VALID_SURFACE_RE.match(surface):
                    continue

                raw_reading = row[11].strip()
                if not raw_reading or raw_reading == "*":
                    continue
                reading = kata_to_hira(raw_reading)
                if not VALID_READING_RE.match(reading):
                    continue

                morae = count_morae(reading)
                if not (2 <= morae <= 10):
                    continue

                if not is_reading_plausible(surface, reading):
                    continue

                key = (surface, reading)
                if key in curated_keys:
                    continue

                try:
                    cost = int(row[3])
                except ValueError:
                    cost = 10000

                origin = guess_origin(surface, reading, pos)
                prev = best_by_key.get(key)
                if prev is None or cost < prev[0]:
                    best_by_key[key] = (cost, pos, origin, is_proper)

    raw_records = [
        (cost, surface, reading, pos, origin, is_proper)
        for (surface, reading), (cost, pos, origin, is_proper) in best_by_key.items()
    ]
    cleaned = filter_readings_per_surface(raw_records, wordfreq, curated_readings_by_surface)
    print(
        f"Filtered readings: {len(raw_records):,} -> {len(cleaned):,} clean entries.",
        file=sys.stderr,
    )

    # 一般語と固有名詞を分け、日常頻出度 (eff_zipf) 降順 → コスト昇順でソート
    common_list = [r for r in cleaned if not r[5]]
    proper_list = [r for r in cleaned if r[5]]

    # 頻出度が高い語を最優先（同頻出度ならSudachiコストが低い＝自然な語を優先）
    common_list.sort(key=lambda x: (-x[6], x[0], len(x[2]), x[2]))
    proper_list.sort(key=lambda x: (-x[6], x[0], len(x[2]), x[2]))

    # 標準辞書は日常使用が確認された語（eff_zipf >= 1.8）を優先して最大 core_limit 語
    core_slots = max(0, args.core_limit - len(curated))
    daily_common = [r for r in common_list if r[6] >= 1.8]
    rare_common = [r for r in common_list if r[6] < 1.8]

    core_selected = daily_common[:core_slots]
    rem_daily = daily_common[core_slots:]

    # 拡張辞書には残りの一般語＋頻出固有名詞を入れる
    ext_pool = rem_daily + [r for r in proper_list if r[6] >= 2.0] + rare_common + [r for r in proper_list if r[6] < 2.0]
    ext_selected = ext_pool[: args.ext_limit]

    # 最終的に標準辞書内も頻出度降順で並べておく
    core_entries = list(curated) + [
        (s, r, p, o, zipf_to_score(z)) for _, s, r, p, o, _, z in core_selected
    ]
    core_entries.sort(key=lambda x: (-x[4], len(x[1]), x[1], x[0]))

    ext_entries = [
        (s, r, p, o, zipf_to_score(z)) for _, s, r, p, o, _, z in ext_selected
    ]

    write_tsv(
        CORE_OUT,
        f"夜綴り 標準辞書（日常・文芸コア {len(core_entries)}語） / Source: SudachiDict (Apache-2.0) + wordfreq + curated",
        core_entries,
    )
    write_tsv(
        EXT_OUT,
        f"夜綴り 拡張辞書（{len(ext_entries)}語） / Source: SudachiDict (Apache-2.0) + wordfreq",
        ext_entries,
    )

    core_kb = os.path.getsize(CORE_OUT) / 1024
    ext_kb = os.path.getsize(EXT_OUT) / 1024
    print(f"Wrote {CORE_OUT} ({len(core_entries):,} entries, {core_kb:.1f} KB)", file=sys.stderr)
    print(f"Wrote {EXT_OUT} ({len(ext_entries):,} entries, {ext_kb:.1f} KB)", file=sys.stderr)


if __name__ == "__main__":
    main()
