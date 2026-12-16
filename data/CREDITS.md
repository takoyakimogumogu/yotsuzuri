# 辞書データの出典とライセンス

本リポジトリに含まれる辞書データ（`data/dict-core.tsv`, `data/dict-ext.tsv`）は、以下のオープンデータをもとに `scripts/build_dict.py` で生成しています。

- **SudachiDict** (`small_lex`, 20241021)
  - 提供元: Works Applications Co., Ltd.
  - ライセンス: [Apache License, Version 2.0](https://www.apache.org/licenses/LICENSE-2.0)
  - リポジトリ: https://github.com/WorksApplications/SudachiDict
- **wordfreq** (`large_ja`, 日本語出現頻度データ)
  - 提供元: Robyn Speer / Luminoso Technologies, Inc.
  - ライセンス: [MIT License](https://opensource.org/licenses/MIT)（コード） / [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/)（データ）
  - リポジトリ: https://github.com/rspeer/wordfreq
- **厳選語彙** (`data/curated-dict.tsv`)
  - 本プロジェクト固有の短歌・歌詞向け基本語彙
