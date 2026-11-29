# HRTF データ

## 同梱: `SADIE_II_D1_KU100_48k_subset.sofa`

- 出典: SADIE II Database（University of York）, D1 = Neumann KU100 ダミーヘッド, 48 kHz / 256 タップ
  - https://www.york.ac.uk/sadie-project/database.html
  - https://zenodo.org/records/12092466
- ライセンス: **Apache License 2.0**（`LICENSE-SADIE-II-Apache-2.0.txt`）
  - 元データの表示: "Copyright 2018, University of York. Licensed under the Apache License, Version 2.0"
- **改変の内容**（Apache-2.0 第 4 条 b による明示）
  - 8802 方向 → 2467 方向に間引いた（球面上のほぼ等間隔の点に最も近い測定点を採用）
  - IR を float64 → float32 にし、gzip 圧縮した
  - netCDF の次元スケールは省略した（HDF5 として読める SOFA 準拠ファイル。他ツールでの互換性は未確認）
  - 作成: `tools/make-hrtf-subset.mjs`（2026-11-28）。改変履歴はファイルの `History` 属性にも記録
- 元データの性質（`Comment` 属性より）: 拡散音場等化済み、ほぼ線形位相の HRIR。
  - 本アプリは読み込み時に最小位相化し、ITD を分数遅延で別途与える。

## 任意: 完全版（`tools/fetch-hrtf.ps1` で取得、git 管理外）

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File tools\fetch-hrtf.ps1 -Sets D1,D2
```

| ファイル | 内容 |
|---|---|
| `SADIE_II_D1_KU100_48k.sofa` | KU100、8802 方向（約 36 MB） |
| `SADIE_II_D2_KEMAR_48k.sofa` | KEMAR、8802 方向（約 36 MB） |
| `SADIE_II_H3_48k.sofa` など | 実在の被験者（H3〜H20）。画面の「SOFA を開く」から読み込む |

## ほかのデータセットを使う

画面の「SOFA を開く」で、SimpleFreeFieldHRIR 形式の SOFA を読み込めます（サンプルレートは 48 kHz へ自動変換）。

- **HUTUBS**（TU Berlin, 96 名, CC BY 4.0）。選択テストの候補に向いています。
- **RIEC**（東北大, 105 名・日本人中心）。研究利用は無償ですが、**商用は事前許可が必要で、改変データの再配布は不可**です。リポジトリに同梱しないでください。

ライセンスを確認するまで、ほかのデータはリポジトリに入れないでください。`.gitignore` は完全版の SADIE だけを除外しています。
