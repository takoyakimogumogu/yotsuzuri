# 夜綴り（よつづり）

言葉の響き（母音）と音数から日本語の韻を探し、短歌や歌詞を組み立てるための個人用ブラウザ完結型 Web アプリです。

## 主な機能

- **大規模オープン辞書（標準 5万語 ＋ 拡張 5万語 ＝ 計 10万語）**：
  - SudachiDict（Apache License 2.0）と厳選語彙をもとに事前生成した 2 層 TSV 辞書を搭載
  - 標準辞書（日常・文芸コア 5万語）を初回読み込み＋IndexedDB キャッシュ、必要に応じて「拡張辞書を含める（+5万語）」をトグル切替可能
- **ことば・響き（母音）からの韻検索**：かな・登録漢字からの自動変換、母音パターン直接指定（`*` 任意1音、`N` ん、`Q` っ）、母音入力パッド
- **日本語の音韻オプションと直感的な表示**：
  - 脚韻／頭韻／部分一致／完全一致、`おう≒おお` の同一視、`ん・っ` 無視、一致する音数指定
  - 響き（母音）だけでなく、**読みの一致している音（モーラ）自体もハイライト**
  - 結果内の文字絞り込み、音数クイックジャンプ、「さらに表示」による段階展開
- **絞り込み**：音数（2音〜8音以上、五・七音プリセット）、品詞、語種（和語／漢語／外来語）、並び順
- **同時表示メモ**：PC・タブレット幅（768px〜）は常時2ペイン、スマホ幅は横スクロール不要の2段候補表示＋ボトムスライドメモ
- **カスタム辞書追加**：TSV / CSV の貼り付けまたはファイル読み込みによる語彙追加（ブラウザ内に永続保存、`data/sample-custom-dict.tsv` 参照）
- **サーバーレス・ブラウザ完結**：メモ・控えた語・テーマ設定・自作語彙はブラウザの `localStorage` / `IndexedDB` に保存

## ローカルでの確認方法

辞書 TSV を `fetch` で読み込むため、ローカルサーバー経由で開いてください。

```bash
python3 -m http.server 8000
```

ブラウザで `http://localhost:8000` を開くと動作します。

## 辞書の再生成方法

Python 3 標準ライブラリのみで SudachiDict から辞書を再生成できます。

```bash
python3 scripts/build_dict.py
```

## フォルダ構成

```text
yotsuzuri/
├── index.html                        # アプリ本体マークアップ
├── styles/
│   └── main.css                      # DESIGN.md 準拠のスタイル（PC/スマホ対応）
├── src/
│   ├── main.js                       # アプリ状態管理・イベント制御・初期化
│   ├── dictionary.js                 # 2層辞書読み込み（fetch + IndexedDBキャッシュ）・高速読み推定
│   ├── phonetics.js                  # モーラ分割・母音解析・韻マッチング
│   ├── search.js                     # 高速検索・スコアリング・音数グルーピング
│   └── ui.js                         # 結果描画・読みハイライト・メモ/控えUI
├── data/
│   ├── curated-dict.tsv              # 厳選語彙（短歌・歌詞向けコア）
│   ├── dict-core.tsv                 # 標準辞書（50,000語）
│   ├── dict-ext.tsv                  # 拡張辞書（50,000語）
│   ├── sample-custom-dict.tsv        # カスタム辞書インポート用サンプル
│   └── CREDITS.md                    # 辞書データの出典・ライセンス表記
├── scripts/
│   └── build_dict.py                 # SudachiDict からの辞書生成スクリプト
├── .github/
│   └── workflows/
│       └── pages.yml                 # GitHub Pages 自動デプロイ設定
├── DESIGN.md                         # 世界観・配色トークン・UI設計ルール
└── README.md                         # プロジェクト概要
```

## GitHub Pages 公開

`.github/workflows/pages.yml` を配置しています。リポジトリの **Settings → Pages → Build and deployment → Source** を **GitHub Actions** に設定すると、`main` ブランチへのプッシュごとに自動で公開されます。
