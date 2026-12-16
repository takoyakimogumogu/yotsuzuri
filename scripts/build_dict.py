#!/usr/bin/env python3
"""
夜綴り（よつづり）用 辞書ビルドスクリプト

SudachiDict (small_lex.zip, Apache License 2.0) と厳選語彙 (data/curated-dict.tsv) から、
以下の 2 層 TSV 辞書を生成します。
  - data/dict-core.tsv : 標準辞書（日常・文芸コア 約50,000語）
  - data/dict-ext.tsv  : 拡張辞書（さらに約70,000語、合計約120,000語）

形式: 表記\t読み(ひらがな)\t品詞(n/v/a/adv)\t語種(w/k/g)

使い方:
  python3 scripts/build_dict.py
  python3 scripts/build_dict.py --zip /tmp/sudachi/small_lex.zip
"""

import argparse
import csv
import io
import os
import re
import sys
import urllib.request
import zipfile
from pathlib import Path

DEFAULT_SUDACHI_URL = (
    "https://d2ej7fkh96fzlu.cloudfront.net/sudachidict-raw/20241021/small_lex.zip"
)

ROOT_DIR = Path(__file__).resolve().parent.parent
DATA_DIR = ROOT_DIR / "data"
CURATED_PATH = DATA_DIR / "curated-dict.tsv"
CORE_OUT = DATA_DIR / "dict-core.tsv"
EXT_OUT = DATA_DIR / "dict-ext.tsv"

# 日本語の語彙として自然な文字種のみ許可（記号・英数字・空白を除外）
VALID_SURFACE_RE = re.compile(r"^[ぁ-ゖァ-ヺー々〆〇一-龥]+$")
VALID_READING_RE = re.compile(r"^[ぁ-ゖー]+$")
KATAKANA_ONLY_RE = re.compile(r"^[ァ-ヺー]+$")
HIRAGANA_ONLY_RE = re.compile(r"^[ぁ-ゖー]+$")
KANJI_ONLY_RE = re.compile(r"^[々〆〇一-龥]+$")
HAS_HIRAGANA_RE = re.compile(r"[ぁ-ゖ]")
HAS_KATAKANA_RE = re.compile(r"[ァ-ヺ]")
HAS_KANJI_RE = re.compile(r"[一-龥]")

SMALL_YOON = set("ゃゅょぁぃぅぇぉゎ")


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


def guess_origin(surface: str, reading: str, pos: str) -> str:
    """表記と品詞から語種 (w: 和語 / k: 漢語 / g: 外来語) を推定する。"""
    if KATAKANA_ONLY_RE.match(surface):
        # 2音以上のカタカナ語は基本外来語（ただし動植物の和名等もあるが概ね外来語）
        return "g"
    if HAS_KATAKANA_RE.search(surface) and not HAS_KANJI_RE.search(surface):
        return "g"
    if pos in ("v", "a", "adv") and HAS_HIRAGANA_RE.search(surface):
        # 動詞・形容詞・副詞でひらがなを含むものは和語が多い
        if KANJI_ONLY_RE.match(surface):
            return "k"
        return "w"
    if HIRAGANA_ONLY_RE.match(surface):
        return "w"
    if KANJI_ONLY_RE.match(surface):
        if len(surface) >= 2:
            # 2文字以上の漢字熟語は漢語が多い
            return "k"
        # 1文字漢字は訓読み（和語）が多いが、音読み的特徴があれば漢語
        if len(reading) == 2 and (reading.endswith(("ん", "う", "い", "く", "き", "つ", "ち"))):
            return "w"
        return "w"
    # 漢字＋ひらがな（送り仮名あり）は和語
    return "w"


def map_pos(pos1: str, pos2: str, conj_form: str) -> str | None:
    """SudachiDict の品詞を n / v / a / adv にマッピング。対象外は None。"""
    if pos1 == "名詞":
        if pos2 == "普通名詞":
            return "n"
        if pos2 == "固有名詞":
            return "n_proper"
        return None
    if pos1 == "動詞" and pos2 == "一般":
        if conj_form == "終止形-一般":
            return "v"
        return None
    if pos1 == "形容詞" and pos2 == "一般":
        if conj_form == "終止形-一般":
            return "a"
        return None
    if pos1 == "形状詞" and pos2 == "一般":
        return "a"
    if pos1 == "副詞":
        return "adv"
    return None


def load_curated(path: Path) -> list[tuple[str, str, str, str]]:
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
                entries.append((surface, reading, pos, origin))
    return entries


def ensure_zip(zip_path: Path, url: str) -> Path:
    if zip_path.exists():
        return zip_path
    zip_path.parent.mkdir(parents=True, exist_ok=True)
    print(f"Downloading SudachiDict from {url} ...", file=sys.stderr)
    urllib.request.urlretrieve(url, zip_path)
    return zip_path


def write_tsv(path: Path, header_comment: str, entries: list[tuple[str, str, str, str]]) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open("w", encoding="utf-8", newline="\n") as f:
        f.write(f"# {header_comment}\n")
        f.write("# 表記\t読み\t品詞(n/v/a/adv)\t語種(w/k/g)\n")
        for surface, reading, pos, origin in entries:
            f.write(f"{surface}\t{reading}\t{pos}\t{origin}\n")


def main() -> None:
    parser = argparse.ArgumentParser(description="Build yotsuzuri dictionaries from SudachiDict.")
    parser.add_argument(
        "--zip",
        type=Path,
        default=Path("/tmp/sudachi/small_lex.zip"),
        help="Path to SudachiDict small_lex.zip",
    )
    parser.add_argument("--url", default=DEFAULT_SUDACHI_URL, help="Download URL if zip missing")
    parser.add_argument("--core-limit", type=int, default=50000, help="Target entries for dict-core.tsv")
    parser.add_argument("--ext-limit", type=int, default=50000, help="Target entries for dict-ext.tsv")
    args = parser.parse_args()

    zip_path = ensure_zip(args.zip, args.url)
    curated = load_curated(CURATED_PATH)
    print(f"Loaded {len(curated)} curated entries.", file=sys.stderr)

    # (surface, reading) -> best (cost, pos, origin, is_proper)
    best_by_key: dict[tuple[str, str], tuple[int, str, str, bool]] = {}
    curated_keys: set[tuple[str, str]] = set()
    for s, r, p, o in curated:
        curated_keys.add((s, r))

    with zipfile.ZipFile(zip_path) as zf:
        csv_name = zf.namelist()[0]
        with zf.open(csv_name) as f:
            reader = csv.reader(io.TextIOWrapper(f, encoding="utf-8"))
            for row in reader:
                if len(row) < 12:
                    continue
                if row[1] == "-1" or row[2] == "-1":
                    continue
                surface = row[0].strip()
                pos_mapped = map_pos(row[5], row[6], row[10])
                if not pos_mapped:
                    continue
                is_proper = pos_mapped == "n_proper"
                pos = "n" if is_proper else pos_mapped

                # 見出し長・文字種フィルタ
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

                key = (surface, reading)
                if key in curated_keys:
                    continue

                try:
                    cost = int(row[3])
                except ValueError:
                    cost = 10000

                # 正規化表記と一致する標準表記を優先（表記ゆれは後ろへ）
                norm_surface = row[12].strip() if len(row) > 12 else ""
                is_canonical = (norm_surface == surface) or (norm_surface == "*")
                effective_cost = cost + (0 if is_canonical else 2500)
                origin = guess_origin(surface, reading, pos)

                prev = best_by_key.get(key)
                if prev is None or effective_cost < prev[0]:
                    best_by_key[key] = (effective_cost, pos, origin, is_proper)

    # カテゴリ別にコスト昇順ソートして、標準辞書をバランス良く構成する
    buckets: dict[str, list[tuple[int, str, str, str, str]]] = {
        "n_wk": [],   # 和語・漢語の普通名詞
        "v": [],      # 動詞
        "a": [],      # 形容詞・形状詞
        "adv": [],    # 副詞
        "n_g": [],    # 外来語名詞
        "proper": [], # 固有名詞
    }
    for (surface, reading), (cost, pos, origin, is_proper) in best_by_key.items():
        rec = (cost, surface, reading, pos, origin)
        if is_proper:
            buckets["proper"].append(rec)
        elif pos == "v":
            buckets["v"].append(rec)
        elif pos == "a":
            buckets["a"].append(rec)
        elif pos == "adv":
            buckets["adv"].append(rec)
        elif origin == "g":
            buckets["n_g"].append(rec)
        else:
            buckets["n_wk"].append(rec)

    for b in buckets.values():
        b.sort(key=lambda x: (x[0], len(x[2]), x[2], x[1]))

    # 標準辞書（core_limit）の配分比率（和語・漢語・用言を手厚く）
    core_slots = max(0, args.core_limit - len(curated))
    quotas = {
        "n_wk": int(core_slots * 0.56),
        "v": int(core_slots * 0.18),
        "a": int(core_slots * 0.10),
        "adv": int(core_slots * 0.06),
        "n_g": int(core_slots * 0.10),
    }

    core_from_sudachi: list[tuple[int, str, str, str, str]] = []
    rem_common: list[tuple[int, str, str, str, str]] = []
    for k, q in quotas.items():
        core_from_sudachi.extend(buckets[k][:q])
        rem_common.extend(buckets[k][q:])

    # 枠が余っていれば残りの一般語から補充
    if len(core_from_sudachi) < core_slots:
        rem_common.sort(key=lambda x: (x[0], len(x[2]), x[2], x[1]))
        shortfall = core_slots - len(core_from_sudachi)
        core_from_sudachi.extend(rem_common[:shortfall])
        rem_common = rem_common[shortfall:]
    else:
        rem_common.sort(key=lambda x: (x[0], len(x[2]), x[2], x[1]))

    # 拡張辞書は残りの一般語を優先し、枠が余れば頻出の固有名詞を追加
    ext_combined = rem_common + buckets["proper"]
    ext_selected = ext_combined[: args.ext_limit]

    core_entries = list(curated) + [(s, r, p, o) for _, s, r, p, o in core_from_sudachi]
    ext_entries = [(s, r, p, o) for _, s, r, p, o in ext_selected]

    write_tsv(
        CORE_OUT,
        f"夜綴り 標準辞書（日常・文芸コア {len(core_entries)}語） / Source: SudachiDict (Apache-2.0) + curated",
        core_entries,
    )
    write_tsv(
        EXT_OUT,
        f"夜綴り 拡張辞書（{len(ext_entries)}語） / Source: SudachiDict (Apache-2.0)",
        ext_entries,
    )

    core_kb = os.path.getsize(CORE_OUT) / 1024
    ext_kb = os.path.getsize(EXT_OUT) / 1024
    print(f"Wrote {CORE_OUT} ({len(core_entries):,} entries, {core_kb:.1f} KB)", file=sys.stderr)
    print(f"Wrote {EXT_OUT} ({len(ext_entries):,} entries, {ext_kb:.1f} KB)", file=sys.stderr)


if __name__ == "__main__":
    main()
